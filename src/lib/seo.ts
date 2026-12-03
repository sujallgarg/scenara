/**
 * Canonical site URL used for sitemap.xml, robots.txt, OpenGraph, and JSON-LD.
 */
export function getSiteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '') ||
    'https://scenara.vercel.app';

  return raw.replace(/\/+$/, '');
}
