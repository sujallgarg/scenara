import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hashPassword, generateToken, generateApiKey, COOKIE_OPTIONS } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { RegisterSchema } from '@/lib/validation';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit({ key: `register:${ip}`, limit: 15, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(parsed.error.errors[0].message, 400);
    }
    const { email, password, name } = parsed.data;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return apiError('Email already registered', 409);

    const passwordHash = await hashPassword(password);
    const apiKey = generateApiKey();
    const user = await prisma.user.create({
      data: { email, name, passwordHash, apiKey },
    });

    const token = generateToken({ userId: user.id, email: user.email });

    const response = apiSuccess({
      token,
      user: { id: user.id, email: user.email, name: user.name, apiKey: user.apiKey },
    }, 201);

    response.cookies.set('token', token, COOKIE_OPTIONS);

    return response;
  } catch (err) {
    console.error('[register]', err);
    return apiError('Internal server error', 500);
  }
}
