import type { NextRequest } from 'next/server';

export const GOOGLE_OAUTH_STATE_COOKIE = 'google_oauth_state';

/**
 * Resolves the public origin for OAuth callbacks, respecting reverse proxies
 * (Vercel/Render) and falling back to NEXT_PUBLIC_APP_URL or req.nextUrl.origin.
 */
export function getAppOrigin(req: NextRequest): string {
  const forwardedHost = req.headers.get('x-forwarded-host');
  if (forwardedHost && !forwardedHost.startsWith('0.0.0.0')) {
    const proto = req.headers.get('x-forwarded-proto') || 'https';
    return `${proto}://${forwardedHost}`;
  }

  const origin = req.nextUrl.origin;
  if (origin && !origin.includes('0.0.0.0')) {
    return origin.replace(/\/$/, '');
  }

  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }

  return 'http://localhost:3000';
}

export function getGoogleRedirectUri(req: NextRequest): string {
  return `${getAppOrigin(req)}/api/auth/google/callback`;
}

export function getGoogleOAuthConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}
