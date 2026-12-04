import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import {
  PLAN_LIMITS,
  getIdeaEntitlement,
  purchaseIdeaPasses,
  createPendingPassPayment,
  settlePassPayment,
  failPassPayment,
  IDEA_PRICE_USD,
} from '@/lib/billing';
import { isDodoPaymentsConfigured } from '@/lib/dodopayments';

const BillingPostSchema = z.object({
  action: z
    .enum(['purchase', 'create_pending', 'confirm_payment', 'fail_payment'])
    .default('purchase'),
  quantity: z.number().int().min(1).max(20).optional(),
  txId: z.string().uuid().optional(),
  reason: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const [user, entitlement, transactions] = await Promise.all([
    prisma.user.findUnique({
      where: { id: auth.userId },
      select: {
        id: true,
        email: true,
        name: true,
        plan: true,
        createdAt: true,
      },
    }),
    getIdeaEntitlement(auth.userId),
    prisma.passTransaction.findMany({
      where: { userId: auth.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);

  if (!user) return apiError('User not found', 404);

  const limits = PLAN_LIMITS[user.plan.toUpperCase()] || PLAN_LIMITS.PRO;

  return apiSuccess({
    billing: {
      plan: user.plan,
      planLimits: limits,
      freeTotal: entitlement.freeTotal,
      freeRemaining: entitlement.freeRemaining,
      usedIdeasCount: entitlement.usedIdeasCount,
      paidPassesAvailable: entitlement.paidPassesAvailable,
      totalSpentUsd: entitlement.totalSpentUsd,
      pricePerIdeaUsd: IDEA_PRICE_USD,
      canSimulate: entitlement.canSimulate,
      dodoEnabled: isDodoPaymentsConfigured(),
      transactions,
    },
  });
}

export async function POST(req: NextRequest) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  try {
    const rawBody = await req.json().catch(() => ({}));
    const parsed = BillingPostSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(parsed.error.errors[0].message, 400);
    }

    const { action, quantity = 1, txId, reason } = parsed.data;
    const dodoConfigured = isDodoPaymentsConfigured();

    // When Dodo Payments is configured, direct client-side settlement/purchase is disabled
    // so passes can only be credited via verified Dodo webhook settlement.
    if (dodoConfigured && (action === 'purchase' || action === 'confirm_payment')) {
      return apiError(
        'Direct payment confirmation is disabled when Dodo Payments is active. Complete checkout via Dodo Payments.',
        403
      );
    }

    if (action === 'create_pending') {
      const pending = await createPendingPassPayment({
        userId: auth.userId,
        quantity,
      });
      return apiSuccess({
        status: 'PENDING',
        txId: pending.transaction.id,
        quantity: pending.quantity,
        totalUsd: pending.totalUsd,
      });
    }

    if (action === 'confirm_payment') {
      if (!txId) return apiError('txId is required to confirm payment', 400);
      const settled = await settlePassPayment({ userId: auth.userId, txId });
      if (!settled.settled) {
        return apiError(settled.error || 'Failed to settle payment', 400);
      }
      return apiSuccess({
        status: 'SETTLED',
        purchased: true,
        txId,
        totalUsd: settled.totalUsd,
        paidPassesAvailable: settled.paidPassesAvailable,
        totalSpentUsd: settled.totalSpentUsd,
        alreadySettled: settled.alreadySettled ?? false,
      });
    }

    if (action === 'fail_payment') {
      const failed = await failPassPayment({
        userId: auth.userId,
        txId,
        quantity,
        reason,
      });
      return apiSuccess({
        status: 'FAILED',
        purchased: false,
        txId: failed.transaction.id,
        paidPassesAvailable: failed.paidPassesAvailable,
        totalSpentUsd: failed.totalSpentUsd,
      });
    }

    // Default direct purchase (atomic settle)
    const result = await purchaseIdeaPasses({
      userId: auth.userId,
      quantity,
    });
    return apiSuccess({
      status: 'SETTLED',
      purchased: true,
      quantity,
      totalUsd: result.totalUsd,
      paidPassesAvailable: result.paidPassesAvailable,
      totalSpentUsd: result.totalSpentUsd,
    });
  } catch (err) {
    console.error('[billing POST]', err);
    return apiError('Failed to process idea pass payment', 500);
  }
}
