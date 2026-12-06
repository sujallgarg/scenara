import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { getIdeaEntitlement, getSimulationLimits } from '@/lib/billing';
import { decryptLlmConfig } from '@/lib/user-llm';

export async function GET(req: NextRequest) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const [user, entitlement] = await Promise.all([
    prisma.user.findUnique({
      where: { id: auth.userId },
      select: { id: true, email: true, name: true, apiKey: true, plan: true, llmConfig: true, createdAt: true },
    }),
    getIdeaEntitlement(auth.userId),
  ]);

  if (!user) return apiError('User not found', 404);
  const userLlm = decryptLlmConfig(user.llmConfig);
  const hasCustomLlm = Boolean(userLlm?.enabled && userLlm?.verified);
  const limits = getSimulationLimits(hasCustomLlm);
  const { llmConfig: _omitLlm, ...safeUser } = user;

  return apiSuccess({
    user: {
      ...safeUser,
      freeIdeasRemaining: entitlement.freeRemaining,
      paidPassesAvailable: entitlement.paidPassesAvailable,
      totalSpentUsd: entitlement.totalSpentUsd,
      usedIdeasCount: entitlement.usedIdeasCount,
      canSimulate: entitlement.canSimulate,
      hasCustomLlm,
      maxAgents: limits.maxAgents,
      maxRounds: limits.maxRounds,
    },
  });
}
