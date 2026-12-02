import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPassword, generateToken, COOKIE_OPTIONS } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { LoginSchema } from '@/lib/validation';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getIdeaEntitlement } from '@/lib/billing';

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit({ key: `login:${ip}`, limit: 20, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many login attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(parsed.error.errors[0].message, 400);
    }
    const { email, password } = parsed.data;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return apiError('Invalid credentials', 401);

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) return apiError('Invalid credentials', 401);

    const [token, entitlement] = await Promise.all([
      Promise.resolve(generateToken({ userId: user.id, email: user.email })),
      getIdeaEntitlement(user.id),
    ]);
    const response = apiSuccess({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        plan: user.plan,
        freeIdeasRemaining: entitlement.freeRemaining,
        paidPassesAvailable: entitlement.paidPassesAvailable,
        usedIdeasCount: entitlement.usedIdeasCount,
        canSimulate: entitlement.canSimulate,
      },
    });

    response.cookies.set('token', token, COOKIE_OPTIONS);

    return response;
  } catch (err) {
    console.error('[login]', err);
    return apiError('Internal server error', 500);
  }
}
