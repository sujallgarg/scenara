import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { createPendingPassPayment, failPassPayment } from '@/lib/billing';
import { createDodoCheckoutSession, isDodoPaymentsConfigured } from '@/lib/dodopayments';

const DodoCheckoutSchema = z.object({
  quantity: z.number().int().min(1).max(20).default(1),
});

export async function POST(req: NextRequest) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  if (!isDodoPaymentsConfigured()) {
    return apiError('Dodo Payments is not configured on the server.', 503);
  }

  try {
    const rawBody = await req.json().catch(() => ({}));
    const parsed = DodoCheckoutSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(parsed.error.errors[0].message, 400);
    }

    const { quantity } = parsed.data;
    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { id: true, email: true, name: true },
    });
    if (!user) return apiError('User not found', 404);

    // 1. Create a PENDING PassTransaction first so we have a durable txId for webhook reconciliation
    const pending = await createPendingPassPayment({
      userId: user.id,
      quantity,
    });

    const origin =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '') ||
      req.nextUrl.origin ||
      'http://localhost:3000';
    const returnUrl = `${origin}/billing?txId=${encodeURIComponent(pending.transaction.id)}`;

    try {
      const session = await createDodoCheckoutSession({
        userId: user.id,
        userEmail: user.email,
        userName: user.name,
        quantity,
        txId: pending.transaction.id,
        returnUrl,
      });

      return apiSuccess({
        provider: 'dodopayments',
        checkoutUrl: session.checkoutUrl,
        sessionId: session.sessionId,
        txId: pending.transaction.id,
        quantity: pending.quantity,
        totalUsd: pending.totalUsd,
      });
    } catch (checkoutErr) {
      await failPassPayment({
        userId: user.id,
        txId: pending.transaction.id,
        quantity,
        reason: 'Dodo Payments checkout session creation failed',
      });
      console.error('[dodo checkout]', checkoutErr);
      return apiError(
        checkoutErr instanceof Error ? checkoutErr.message : 'Failed to initialize Dodo Payments checkout',
        502
      );
    }
  } catch (err) {
    console.error('[dodo checkout POST]', err);
    return apiError('Internal server error', 500);
  }
}
