import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyTokenEdge } from '@/lib/jwt-edge';

const PROTECTED_PREFIXES = ['/api/simulations', '/api/agents', '/api/billing'];
const MARKDOWN_PUBLIC_PATHS = new Set(['/', '/login', '/register', '/privacy', '/terms']);

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Markdown for Agents content negotiation (Accept: text/markdown)
  if (request.method === 'GET' && MARKDOWN_PUBLIC_PATHS.has(pathname)) {
    const accept = (request.headers.get('accept') || '').toLowerCase();
    if (accept.includes('text/markdown')) {
      const url = new URL(`/api/markdown?path=${encodeURIComponent(pathname)}`, request.url);
      return NextResponse.rewrite(url);
    }
  }

  // Allow worker route to authenticate via x-worker-secret header
  if (pathname.startsWith('/api/worker')) {
    const workerSecret = request.headers.get('x-worker-secret');
    const expectedSecret = process.env.WORKER_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-worker-secret');
    if (expectedSecret && workerSecret === expectedSecret) {
      return NextResponse.next();
    }
  }

  // Check if the route needs protection
  const needsAuth = PROTECTED_PREFIXES.some(prefix => pathname.startsWith(prefix)) || pathname.startsWith('/api/worker');
  if (!needsAuth) return NextResponse.next();

  // 1. Try Authorization header (Bearer token)
  const authHeader = request.headers.get('Authorization');
  let token: string | null = null;
  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }

  // 2. Try HttpOnly session cookie
  if (!token) {
    token = request.cookies.get('token')?.value ?? null;
  }

  // Note: URL query parameter authentication is explicitly rejected for security
  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const payload = await verifyTokenEdge(token);
  if (!payload) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/',
    '/login',
    '/register',
    '/privacy',
    '/terms',
    '/api/simulations/:path*',
    '/api/agents/:path*',
    '/api/billing/:path*',
    '/api/worker/:path*',
  ],
};
