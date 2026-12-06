import { NextRequest, NextResponse } from 'next/server';
import { getSiteUrl } from '@/lib/seo';

export async function GET(req: NextRequest) {
  const baseUrl = req.nextUrl.origin || getSiteUrl();

  const body = [
    '# Scenara Robots & AI Content Signals',
    'Content-Signal: ai-train=no, search=yes, ai-input=yes',
    '',
    'User-agent: *',
    'Allow: /',
    'Allow: /llms.txt',
    'Allow: /.well-known/api-catalog',
    'Allow: /login',
    'Allow: /register',
    'Allow: /privacy',
    'Allow: /terms',
    'Disallow: /api/',
    'Disallow: /dashboard',
    'Disallow: /simulations/',
    'Disallow: /create',
    'Disallow: /agents',
    'Disallow: /reports',
    'Disallow: /templates',
    'Disallow: /billing',
    'Disallow: /settings',
    '',
    'User-agent: GPTBot',
    'User-agent: OAI-SearchBot',
    'User-agent: ChatGPT-User',
    'User-agent: ClaudeBot',
    'User-agent: PerplexityBot',
    'User-agent: Google-Extended',
    'Content-Signal: ai-train=no, search=yes, ai-input=yes',
    'Allow: /',
    'Allow: /llms.txt',
    'Allow: /.well-known/api-catalog',
    'Disallow: /api/',
    'Disallow: /dashboard',
    'Disallow: /simulations/',
    '',
    `Sitemap: ${baseUrl}/sitemap.xml`,
    `Host: ${baseUrl}`,
    '',
  ].join('\n');

  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
