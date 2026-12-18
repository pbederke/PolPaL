# PolPaL — Testing

This document describes the test infrastructure, conventions, and coverage areas in the PolPaL project. Use Vitest's output for live test and case counts.

## Quick Reference

```bash
npm run test          # Run all tests once (CI mode)
npm run test:watch    # Run tests in watch mode (reruns on file changes)
npm run test:coverage # Run tests with V8 code coverage

# Run a single test file
npx vitest run src/modules/about/__tests__/about.service.test.ts
```

## Test Infrastructure

### Framework

| Component | Technology |
|---|---|
| Test runner | Vitest 5.1.2 |
| Coverage | @vitest/coverage-v8 5.1.2 |
| Environment | Node.js (not jsdom) |
| Globals | Enabled (`describe`, `it`, `expect`, `vi`, `beforeEach` without imports) |

### Configuration — `vitest.config.ts`

```ts
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'server-only': path.resolve(__dirname, '__mocks__/server-only.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/app/api/**/*.ts', 'src/modules/**/*.ts'],
    },
  },
});
```

| Setting | Purpose |
|---|---|
| `alias '@'` | Maps `@/...` imports to `src/...`, matching the `tsconfig.json` path alias |
| `alias 'server-only'` | Redirects the Next.js `server-only` package to an empty mock module, preventing crashes when server modules are loaded in Vitest |
| `globals: true` | Makes `describe`, `it`, `expect`, `vi`, etc. available without explicit imports |
| `environment: 'node'` | Tests run in Node.js (server-side code, not browser) |
| `include` | Only `*.test.ts` files under `src/` are discovered |
| `coverage.include` | Coverage scoped to API routes and domain modules |

### Shared Mock Utilities — `src/__test-utils__/mocks.ts`

Tests that need reusable database, logger, or auth mocks can import them from this module. It provides:

#### `mockPrisma()`

Returns a fake Prisma client with `vi.fn()` delegates for common models and methods. It is intentionally partial: add a model or method when a test needs it.

Plus two client-level methods:
- `$transaction` — Executes the callback directly with the same mock client (no real DB transaction)
- `$queryRaw` — Stub for raw SQL queries

#### `mockLogger()`

Returns a fake Pino logger with spy methods for all log levels (`error`, `warn`, `info`, `debug`, `trace`, `fatal`) plus `child()` which returns `this`.

#### Auth Constants

| Export | Value |
|---|---|
| `ADMIN_AUTH` | `{ userId: 1, username: 'admin', role: 'ADMIN', approvedByAdmin: true }` |
| `USER_AUTH` | `{ userId: 2, username: 'testuser', role: 'USER', approvedByAdmin: true }` |

### `__mocks__/server-only.ts`

An empty module (`export {}`). The Vitest config aliases the `server-only` package to this file, allowing server modules that `import 'server-only'` to be imported in tests without errors.

### CI Pipeline — `.github/workflows/docker-image.yml`

```
Job 1: test (ubuntu-latest)
  1. npm ci
  2. npx prisma generate
  3. npm run lint
  4. npm run test

Job 2: build (needs: test)
  1. docker build
```

Tests must pass before the Docker image builds. CI does not start a database; Prisma calls are mocked in tests that use the database. Tests that call external services should mock those requests too. The `/api/wikidata-color` success test is skipped because it depends on an external Wikidata request.

## Conventions & Patterns

### Dependency Mocks

Service and route tests should mock these modules when the code under test uses them (hoisted by `vi.mock`). Schema-only tests do not need these mocks:

```ts
vi.mock('@/lib/server/prisma.server', () => ({ prisma: mockPrisma() }));
vi.mock('@/lib/server/logger.server', () => ({ default: mockLogger() }));
```

### `as never` Cast Pattern

Partial mock data may not match full Prisma model types; existing tests commonly use `as never` for this:

```ts
vi.mocked(prisma.countries.findMany).mockResolvedValue([
  { countrycodePolpal: 'DE', countryname: 'Germany' }
] as never);
```

### Route Handler Auth Mocking

Route handlers check `auth instanceof NextResponse`. Auth failure mocks must use `NextResponse.json(...)`:

```ts
vi.mocked(enforceRouteAuth).mockResolvedValue(
  NextResponse.json({ error: 'Forbidden' }, { status: 403 })
);
```

### Catch-Log-Rethrow Pattern

Service functions that catch, log, and rethrow errors are tested by mocking the Prisma model to reject, then asserting the error propagates and `logger.error` was called:

```ts
it('rethrows database errors after logging', async () => {
  vi.mocked(prisma.model.method).mockRejectedValue(new Error('DB error'));
  await expect(serviceFunction(args)).rejects.toThrow('DB error');
  expect(logger.error).toHaveBeenCalled();
});
```

### Module-Level Cache Caveat

Some services have module-level caches (`internal.service.ts`, `security-events.server.ts`). Their tests use fake timers to exercise cache expiry and time-window behavior.

---

## Test File Summary

| Category | Files |
|---|---:|
| Service tests | 23 |
| Route handler tests | 145 |
| Server library tests | 4 |
| Module schema tests | 22 |
| **Total** | **194** |

---

## Service Tests — `src/modules/*/__tests__/`

**23 files.** Service tests cover CRUD, validation, imports and synchronization, authentication, downloads, admin workflows, caching, and error propagation for selected catch-log-rethrow functions.

---

## Route Handler Tests — `src/app/api/**/__tests__/`

**145 files.** Route tests cover route-specific authentication, successful responses, errors, and validation as applicable; not every route has the same cases.

### Authentication Routes (8 files)

| Route | What's Tested |
|---|---|---|
| `POST /api/authentication/forgot-password` | Auth, rate limiting, invalid email, success, service error |
| `POST /api/authentication/login` | Rate limiting, invalid credentials, email not verified, success |
| `POST /api/authentication/logout` | Auth, cookie clearing |
| `POST /api/authentication/register` | Rate limiting, invalid input, duplicate username, success |
| `POST /api/authentication/resend-verification` | Rate limiting, invalid email, already verified, success |
| `POST /api/authentication/reset-password` | Rate limiting, invalid token, success |
| `GET /api/authentication/status` | Auth, unauthenticated/authenticated responses, service error |
| `GET /api/authentication/verify-email` | Verification, redirects, expired/invalid tokens |

### Admin Routes (39 files)

Coverage includes `about`, `analytics`, `approveUsers`, `approveUsersCount`, `changelog/*`, `countries`, `datasets`, `entities`, `entities-in-countries`, `entity-changes`, `entity-names`, `entries`, `grouping-members`, `link-entries-entities`, `news`, `projects`, `references`, `report-tickets`, `user-activities`, `users`, `validation`, and `versions`. Auth, pagination, validation, and response cases vary by route.

### Downloads Routes (11 files)

| Route | What's Tested |
|---|---|---|
| `GET /api/downloads/countries/stream` | Auth, rate limit, streaming CSV |
| `GET /api/downloads/entities/filters` | Auth, success, error |
| `GET /api/downloads/entities/stream` | Auth, rate limit, filters, streaming |
| `GET /api/downloads/entity-names/filters` | Auth, success, error |
| `GET /api/downloads/entity-names/stream` | Auth, rate limit, filters, streaming |
| `GET /api/downloads/entries/[key]/filters` | Auth, success, error, missing key |
| `GET /api/downloads/entries/[key]/stream` | Auth, rate limit, filters, missing key, stream error |
| `GET /api/downloads/groupings/filters` | Auth, success, error |
| `GET /api/downloads/groupings/stream` | Auth, rate limit, filters, streaming |
| `POST /api/downloads/scripts/log` | Auth, rate limit, invalid JSON/body, success |
| `GET /api/downloads/versions-overview/stream` | Rate limit, success with/without auth, streaming |

### Other API Routes (87 files)

| Route Group | Coverage |
|---|---|
| `about`, `countries`, `datasets` | CRUD, counts, homepage, versions, input validation |
| `entities`, `entities-in-countries` | CRUD, sub-routes, country/entity information, groupings, color/logo endpoints |
| `entity-changes`, `entity-names`, `entries` | CRUD, import/sync, lookups, validation |
| `groupings`, `links`, `news` | Member/link CRUD, auto-import, validation |
| `projects`, `references`, `report-tickets`, `users` | CRUD and domain-specific sub-routes |
| `validate-links`, `versions`, `variables` | Validation, entries, dataset lookup, version variables |
| `health`, `internal` | Status and statistics |
| `wikidata-color` | Entity color lookup; success test is skipped because it calls Wikidata directly |
| `wikidata-logo` | Disabled route: returns 404; original test suite is skipped |

---

## Schema Tests

### Module Schemas — `src/modules/*/__tests__/*.schema.test.ts`

**22 files.** These tests cover schemas defined in the modules, including `about`, `admin`, `authentication`, `countries`, `datasets`, `downloads`, `entities`, `entities-in-countries`, `entity-changes`, `entity-names`, `entries`, `groupings`, `internal`, `links`, `news`, `projects`, `references`, `report-tickets`, `users`, `validation`, `variables`, and `versions`. There are currently no dedicated tests under `src/lib/schemas/`.

---

## Server Library Tests — `src/lib/server/__tests__/`

**4 files.**

| File | What's Tested |
|---|---|---|
| `auth.server.test.ts` | JWT verification, getAuthPayload, requireAuth (401/403/role checks) |
| `route-auth.server.test.ts` | Per-route auth enforcement, public vs protected routes |
| `changelogLogger.test.ts` | Creates entries, handles recordId types, does not throw on failure |
| `security-events.server.test.ts` | Structured logging, sliding-window alerting, per-IP/event-type isolation |

---

## Writing New Tests

### New Service Test

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockPrisma, mockLogger } from '@/__test-utils__/mocks';

vi.mock('@/lib/server/prisma.server', () => ({ prisma: mockPrisma() }));
vi.mock('@/lib/server/logger.server', () => ({ default: mockLogger() }));
vi.mock('@/lib/server/changelogLogger', () => ({ logChangelog: vi.fn() }));

import { prisma } from '@/lib/server/prisma.server';
import logger from '@/lib/server/logger.server';
import { logChangelog } from '@/lib/server/changelogLogger';
import { myFunction } from '../my.service';

describe('my.service', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('myFunction', () => {
    it('does something', async () => {
      vi.mocked(prisma.myModel.findMany).mockResolvedValue([{ id: 1 }] as never);
      const result = await myFunction();
      expect(result).toBeDefined();
    });

    it('throws when not found', async () => {
      vi.mocked(prisma.myModel.findUnique).mockResolvedValue(null);
      await expect(myFunction(999)).rejects.toThrow('Not found');
    });

    it('rethrows DB errors after logging', async () => {
      vi.mocked(prisma.myModel.findMany).mockRejectedValue(new Error('DB error'));
      await expect(myFunction()).rejects.toThrow('DB error');
      expect(logger.error).toHaveBeenCalled();
    });
  });
});
```

### New Route Handler Test

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/server/route-auth.server', () => ({
  enforceRouteAuth: vi.fn(),
}));
vi.mock('@/lib/server/logger.server', () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { enforceRouteAuth } from '@/lib/server/route-auth.server';
import { GET } from '../route';

describe('/api/my-route route', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 403 when forbidden', async () => {
    const { NextResponse } = await import('next/server');
    vi.mocked(enforceRouteAuth).mockResolvedValue(
      NextResponse.json({ message: 'Forbidden' }, { status: 403 }) as never
    );
    const response = await GET();
    expect(response.status).toBe(403);
  });

  it('returns 200 on success', async () => {
    vi.mocked(enforceRouteAuth).mockResolvedValue({
      userId: 1, username: 'admin', role: 'ADMIN', approvedByAdmin: true,
    } as never);
    const response = await GET();
    expect(response.status).toBe(200);
  });

  it('returns 500 on service error', async () => {
    vi.mocked(enforceRouteAuth).mockResolvedValue({
      userId: 1, username: 'admin', role: 'ADMIN', approvedByAdmin: true,
    } as never);
    vi.mocked(someService).mockRejectedValue(new Error('DB error'));
    const response = await GET();
    expect(response.status).toBe(500);
  });
});
```

### Checklist for New Test Files

- [ ] Import `describe, it, expect, vi, beforeEach` from `vitest`
- [ ] Use `mockPrisma` and/or `mockLogger` when the test exercises those dependencies
- [ ] Mock `prisma.server` and/or `logger.server` only when the code under test uses them
- [ ] Add any additional module mocks (e.g., `changelogLogger`, `bcrypt`, `email.server`)
- [ ] `beforeEach(() => vi.clearAllMocks())` at describe root
- [ ] Use a type-safe mock or `as never` for partial Prisma mock data when needed
- [ ] For route tests: mock `enforceRouteAuth` with `NextResponse.json(...)` for auth failures
- [ ] For route tests: include service error (500) test
- [ ] For service tests: include catch-log-rethrow test where applicable
- [ ] Register new API routes in `src/app/api/routes.config.ts`
