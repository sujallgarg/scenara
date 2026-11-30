import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { PLAN_LIMITS } from '@/lib/billing';

export async function GET(req: NextRequest) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: {
      id: true,
      email: true,
      name: true,
      credits: true,
      plan: true,
      createdAt: true,
    },
  });

  if (!user) return apiError('User not found', 404);

  const transactions = await prisma.creditTransaction.findMany({
    where: { userId: auth.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  const limits = PLAN_LIMITS[user.plan.toUpperCase()] || PLAN_LIMITS.PRO;

  return apiSuccess({
    billing: {
      credits: user.credits,
      plan: user.plan,
      planLimits: limits,
      transactions,
    },
  });
}

