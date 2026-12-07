import { NextRequest, NextResponse } from 'next/server';
import { getSiteUrl } from '@/lib/seo';

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin || getSiteUrl();

  const catalog = {
    linkset: [
      {
        anchor: `${origin}/`,
        'service-doc': [
          {
            href: `${origin}/llms.txt`,
            type: 'text/markdown',
            title: 'Scenara LLM & Agent Documentation',
          },
        ],
        'service-desc': [
          {
            href: `${origin}/.well-known/api-catalog`,
            type: 'application/linkset+json',
            title: 'Scenara API Catalog (RFC 9727)',
          },
        ],
        status: [
          {
            href: `${origin}/api/health`,
            type: 'application/json',
            title: 'Health Check Endpoint',
          },
        ],
      },
      {
        anchor: `${origin}/api/simulations`,
        'service-doc': [
          {
            href: `${origin}/llms.txt`,
            type: 'text/markdown',
            title: 'Simulations API Overview',
          },
        ],
      },
    ],
  };

  return new NextResponse(JSON.stringify(catalog, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/linkset+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
