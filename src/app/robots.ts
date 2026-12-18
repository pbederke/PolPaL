import type { MetadataRoute } from 'next';

/**
 * Generates the /robots.txt file served by Next.js at build/request time.
 *
 * Rules:
 * - All crawlers are allowed to index public-facing routes (`/`).
 * - The following paths are explicitly disallowed:
 *   - /admin/       — admin-only management UI, never public
 *   - /manage/      — authenticated data-management pages
 *   - /user/        — user profile and account pages
 *   - /api/         — API route handlers, except public APIs used on the homepage
 *   - /data/linking/ — internal linking-overview tool, not intended for public indexing
 *
 * The production sitemap URL is included so crawlers can discover all public pages.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: [
        '/',
        '/api/authentication/status',
        '/api/datasets/homepage',
        '/api/entities/random-colors',
        '/api/internal/entities-by-year',
        '/api/internal/statistics',
        '/api/news',
      ],
      disallow: ['/admin/', '/manage/', '/user/', '/api/', '/data/linking/'],
    },
    sitemap: 'https://polpal.org/sitemap.xml',
  };
}
