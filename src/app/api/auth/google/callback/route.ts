import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { COOKIE_OPTIONS, generateApiKey, generateToken } from '@/lib/auth';
import {
  GOOGLE_OAUTH_STATE_COOKIE,
  getAppOrigin,
  getGoogleOAuthConfig,
  getGoogleRedirectUri,
} from '@/lib/google-oauth';

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
}

interface GoogleUserInfo {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

function redirectWithError(origin: string, errorCode: string): NextResponse {
  const res = NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(errorCode)}`);
  res.cookies.delete(GOOGLE_OAUTH_STATE_COOKIE);
  return res;
}

export async function GET(req: NextRequest) {
  const origin = getAppOrigin(req);
  const config = getGoogleOAuthConfig();
  if (!config) {
    return redirectWithError(origin, 'google_not_configured');
  }

  const { searchParams } = req.nextUrl;
  const oauthError = searchParams.get('error');
  if (oauthError) {
    return redirectWithError(origin, 'google_cancelled');
  }

  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const expectedState = req.cookies.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;

  if (!code || !state || !expectedState || state !== expectedState) {
    return redirectWithError(origin, 'google_state_mismatch');
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: getGoogleRedirectUri(req),
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      console.error('[google-callback] token exchange failed:', tokenRes.status);
      return redirectWithError(origin, 'google_auth_failed');
    }

    const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
    if (!tokenData.access_token) {
      return redirectWithError(origin, 'google_auth_failed');
    }

    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userInfoRes.ok) {
      console.error('[google-callback] userinfo fetch failed:', userInfoRes.status);
      return redirectWithError(origin, 'google_auth_failed');
    }

    const profile = (await userInfoRes.json()) as GoogleUserInfo;
    const email = profile.email?.trim().toLowerCase();

    if (!email || !profile.email_verified) {
      return redirectWithError(origin, 'google_email_unverified');
    }

    let user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      const displayName = profile.name?.trim() || email.split('@')[0];
      user = await prisma.user.create({
        data: {
          email,
          name: displayName,
          // Non-bcrypt sentinel prevents password login unless a password is explicitly set
          passwordHash: `!google-oauth:${crypto.randomUUID()}`,
          apiKey: generateApiKey(),
        },
      });
    }

    const jwtToken = generateToken({ userId: user.id, email: user.email });
    const response = NextResponse.redirect(`${origin}/dashboard`);
    response.cookies.delete(GOOGLE_OAUTH_STATE_COOKIE);
    response.cookies.set('token', jwtToken, COOKIE_OPTIONS);

    return response;
  } catch (err) {
    console.error('[google-callback]', err);
    return redirectWithError(origin, 'google_auth_failed');
  }
}
