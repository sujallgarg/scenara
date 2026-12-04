import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getSiteUrl();

  const publicPaths = ['/', '/llms.txt', '/login', '/register', '/privacy', '/terms'];
  const privatePaths = [
    '/api/',
    '/dashboard',
    '/simulations/',
    '/create',
    '/agents',
    '/reports',
    '/templates',
    '/billing',
    '/settings',
  ];

  return {
    rules: [
      {
        userAgent: '*',
        allow: publicPaths,
        disallow: privatePaths,
      },
      {
        userAgent: ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'PerplexityBot', 'Google-Extended'],
        allow: publicPaths,
        disallow: privatePaths,
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
