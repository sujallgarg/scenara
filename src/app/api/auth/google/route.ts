import { NextRequest, NextResponse } from 'next/server';
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  getAppOrigin,
  getGoogleOAuthConfig,
  getGoogleRedirectUri,
} from '@/lib/google-oauth';

export async function GET(req: NextRequest) {
  const origin = getAppOrigin(req);
  const config = getGoogleOAuthConfig();

  if (!config) {
    return NextResponse.redirect(`${origin}/login?error=google_not_configured`);
  }

  const state = crypto.randomUUID();
  const redirectUri = getGoogleRedirectUri(req);

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  const response = NextResponse.redirect(authUrl);

  response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 10 * 60, // 10 minutes
  });

  return response;
}
