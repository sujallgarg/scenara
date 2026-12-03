import { prisma } from './prisma';

export const IDEA_PRICE_USD = 5;
export const FREE_IDEA_ALLOWANCE = 1;

export const BETA_LIMITS = { maxAgents: 15, maxRounds: 2 } as const;
export const CUSTOM_LLM_LIMITS = { maxAgents: 100, maxRounds: 3 } as const;

export const PLAN_LIMITS: Record<string, { maxAgents: number; maxRounds: number }> = {
  FREE: BETA_LIMITS,
  STARTER: BETA_LIMITS,
  PRO: BETA_LIMITS,
  ENTERPRISE: BETA_LIMITS,
};

export function getSimulationLimits(hasCustomLlm: boolean): { maxAgents: number; maxRounds: number } {
  return hasCustomLlm ? CUSTOM_LLM_LIMITS : BETA_LIMITS;
}

export interface IdeaEntitlement {
  freeTotal: number;
  freeRemaining: number;
  usedIdeasCount: number;
  paidPassesAvailable: number;
  totalSpentUsd: number;
  pricePerIdeaUsd: number;
  canSimulate: boolean;
  nextSimulationPriceUsd: number;
}

/**
 * Validates that requested agentCount and rounds are within tier bounds.
 */
export function validatePlanLimits(
  plan: string,
  agentCount: number,
  rounds: number,
  hasCustomLlm: boolean = false
): { valid: boolean; error?: string } {
  const normalizedPlan = (plan || 'PRO').toUpperCase();
  const limits = hasCustomLlm
    ? CUSTOM_LLM_LIMITS
    : PLAN_LIMITS[normalizedPlan] || BETA_LIMITS;

  if (agentCount > limits.maxAgents) {
    return {
      valid: false,
      error: hasCustomLlm
        ? `Maximum ${limits.maxAgents} agents per simulation.`
        : `Beta limit: maximum ${limits.maxAgents} agents per simulation. Connect your own LLM in Settings to unlock up to ${CUSTOM_LLM_LIMITS.maxAgents} agents.`,
    };
  }
  if (rounds > limits.maxRounds) {
    return {
      valid: false,
      error: hasCustomLlm
        ? `Maximum ${limits.maxRounds} rounds per simulation.`
        : `Beta limit: maximum ${limits.maxRounds} rounds per simulation. Connect your own LLM in Settings to unlock up to ${CUSTOM_LLM_LIMITS.maxRounds} rounds.`,
    };
  }
  return { valid: true };
}

/**
 * Returns the user's free idea allowance, purchased passes, and total USD spent.
 * Failed simulations (status === 'FAILED' and paymentAuthorized === false) are NOT counted.
 */
export async function getIdeaEntitlement(userId: string): Promise<IdeaEntitlement> {
  const [user, usedIdeasCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { ideaPasses: true, totalSpentUsd: true },
    }),
    prisma.simulation.count({
      where: {
        userId,
        OR: [
          { paymentAuthorized: true },
          { status: { in: ['QUEUED', 'GENERATING_NETWORK', 'RUNNING', 'PAUSED', 'COMPLETED'] } },
        ],
      },
    }),
  ]);

  const paidPassesAvailable = Math.max(0, user?.ideaPasses ?? 0);
  const totalSpentUsd = Math.max(0, user?.totalSpentUsd ?? 0);
  const freeRemaining = Math.max(0, FREE_IDEA_ALLOWANCE - usedIdeasCount);
  const canSimulate = freeRemaining > 0 || paidPassesAvailable > 0;
  const nextSimulationPriceUsd = freeRemaining > 0 ? 0 : IDEA_PRICE_USD;

  return {
    freeTotal: FREE_IDEA_ALLOWANCE,
    freeRemaining,
    usedIdeasCount,
    paidPassesAvailable,
    totalSpentUsd,
    pricePerIdeaUsd: IDEA_PRICE_USD,
    canSimulate,
    nextSimulationPriceUsd,
  };
}

/**
 * Authorizes a simulation run atomically:
 * - First non-failed idea simulation is free ($0).
 * - Each subsequent idea simulation atomically decrements 1 purchased $5 idea pass
 *   with a conditional `ideaPasses >= 1` guard to prevent negative balances or race conditions.
 */
export async function authorizeIdeaSimulation(params: {
  userId: string;
  simulationId: string;
}): Promise<{
  success: boolean;
  costUsd: number;
  usedFreeAllowance?: boolean;
  requiresPayment?: boolean;
  error?: string;
}> {
  const { userId, simulationId } = params;

  return prisma.$transaction(async (tx) => {
    const sim = await tx.simulation.findUnique({
      where: { id: simulationId },
      select: { id: true, userId: true, paymentAuthorized: true, priceUsd: true },
    });

    if (!sim || sim.userId !== userId) {
      return { success: false, costUsd: 0, error: 'Simulation not found' };
    }

    // Idempotent: already authorized (e.g. resuming PAUSED or duplicate start)
    if (sim.paymentAuthorized) {
      return { success: true, costUsd: sim.priceUsd };
    }

    const otherUsedCount = await tx.simulation.count({
      where: {
        userId,
        id: { not: simulationId },
        OR: [
          { paymentAuthorized: true },
          { status: { in: ['QUEUED', 'GENERATING_NETWORK', 'RUNNING', 'PAUSED', 'COMPLETED'] } },
        ],
      },
    });

    if (otherUsedCount < FREE_IDEA_ALLOWANCE) {
      const claimFree = await tx.simulation.updateMany({
        where: { id: simulationId, userId, paymentAuthorized: false },
        data: { paymentAuthorized: true, priceUsd: 0 },
      });
      if (claimFree.count === 0) {
        return { success: true, costUsd: 0, usedFreeAllowance: true };
      }
      return { success: true, costUsd: 0, usedFreeAllowance: true };
    }

    // Atomic conditional decrement: prevents negative balance under concurrent requests
    const decremented = await tx.user.updateMany({
      where: { id: userId, ideaPasses: { gte: 1 } },
      data: { ideaPasses: { decrement: 1 } },
    });

    if (decremented.count === 0) {
      return {
        success: false,
        costUsd: IDEA_PRICE_USD,
        requiresPayment: true,
        error: `You have used your 1 free idea simulation. Pay $${IDEA_PRICE_USD} to simulate another idea.`,
      };
    }

    // Claim simulation authorization atomically; if another concurrent call already claimed it, roll back
    const claimed = await tx.simulation.updateMany({
      where: { id: simulationId, userId, paymentAuthorized: false },
      data: { paymentAuthorized: true, priceUsd: IDEA_PRICE_USD },
    });

    if (claimed.count === 0) {
      await tx.user.update({
        where: { id: userId },
        data: { ideaPasses: { increment: 1 } },
      });
      const latest = await tx.simulation.findUnique({
        where: { id: simulationId },
        select: { priceUsd: true },
      });
      return { success: true, costUsd: latest?.priceUsd ?? IDEA_PRICE_USD };
    }

    const updatedUser = await tx.user.findUnique({
      where: { id: userId },
      select: { ideaPasses: true, name: true },
    });

    await tx.passTransaction.create({
      data: {
        userId,
        userName: updatedUser?.name ?? '',
        simulationId,
        passesDelta: -1,
        passesAfter: updatedUser?.ideaPasses ?? 0,
        amountUsd: 0,
        description: `Idea simulation pass redeemed ($${IDEA_PRICE_USD})`,
        type: 'PASS_REDEMPTION',
        status: 'SETTLED',
      },
    });

    return { success: true, costUsd: IDEA_PRICE_USD, usedFreeAllowance: false };
  });
}

/**
 * Initiates a PENDING payment transaction for $5 idea passes without crediting passes yet.
 */
export async function createPendingPassPayment(params: {
  userId: string;
  quantity?: number;
}) {
  const quantity = Math.max(1, Math.min(20, Math.floor(params.quantity ?? 1)));
  const totalUsd = quantity * IDEA_PRICE_USD;

  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { ideaPasses: true, name: true },
  });

  const tx = await prisma.passTransaction.create({
    data: {
      userId: params.userId,
      userName: user?.name ?? '',
      passesDelta: quantity,
      passesAfter: user?.ideaPasses ?? 0,
      amountUsd: totalUsd,
      description: `Pending payment for ${quantity} Idea ${quantity === 1 ? 'Pass' : 'Passes'} ($${totalUsd})`,
      type: 'PASS_PURCHASE',
      status: 'PENDING',
    },
  });

  return { transaction: tx, totalUsd, quantity };
}

/**
 * Atomically settles a PENDING payment transaction (idempotent: cannot settle twice or settle another user's tx).
 */
export async function settlePassPayment(params: {
  userId: string;
  txId: string;
}): Promise<{
  settled: boolean;
  alreadySettled?: boolean;
  paidPassesAvailable: number;
  totalSpentUsd: number;
  totalUsd: number;
  error?: string;
}> {
  return prisma.$transaction(async (tx) => {
    const record = await tx.passTransaction.findFirst({
      where: { id: params.txId, userId: params.userId, type: 'PASS_PURCHASE' },
    });

    if (!record) {
      return { settled: false, paidPassesAvailable: 0, totalSpentUsd: 0, totalUsd: 0, error: 'Payment record not found' };
    }

    if (record.status === 'SETTLED') {
      const u = await tx.user.findUnique({
        where: { id: params.userId },
        select: { ideaPasses: true, totalSpentUsd: true },
      });
      return {
        settled: true,
        alreadySettled: true,
        paidPassesAvailable: u?.ideaPasses ?? 0,
        totalSpentUsd: u?.totalSpentUsd ?? 0,
        totalUsd: record.amountUsd,
      };
    }

    if (record.status !== 'PENDING') {
      return {
        settled: false,
        paidPassesAvailable: 0,
        totalSpentUsd: 0,
        totalUsd: 0,
        error: `Cannot settle payment in status: ${record.status}`,
      };
    }

    const quantity = Math.max(1, Math.min(20, record.passesDelta));
    const serverTotalUsd = quantity * IDEA_PRICE_USD;

    const transitioned = await tx.passTransaction.updateMany({
      where: { id: record.id, userId: params.userId, status: 'PENDING' },
      data: { status: 'SETTLED' },
    });

    if (transitioned.count === 0) {
      const u = await tx.user.findUnique({
        where: { id: params.userId },
        select: { ideaPasses: true, totalSpentUsd: true },
      });
      return {
        settled: true,
        alreadySettled: true,
        paidPassesAvailable: u?.ideaPasses ?? 0,
        totalSpentUsd: u?.totalSpentUsd ?? 0,
        totalUsd: serverTotalUsd,
      };
    }

    const updatedUser = await tx.user.update({
      where: { id: params.userId },
      data: {
        ideaPasses: { increment: quantity },
        totalSpentUsd: { increment: serverTotalUsd },
      },
      select: { ideaPasses: true, totalSpentUsd: true, name: true },
    });

    await tx.passTransaction.update({
      where: { id: record.id },
      data: {
        userName: updatedUser.name,
        passesAfter: updatedUser.ideaPasses,
        amountUsd: serverTotalUsd,
        description: `Purchased ${quantity} Idea Simulation ${quantity === 1 ? 'Pass' : 'Passes'} ($${serverTotalUsd})`,
      },
    });

    return {
      settled: true,
      paidPassesAvailable: updatedUser.ideaPasses,
      totalSpentUsd: updatedUser.totalSpentUsd,
      totalUsd: serverTotalUsd,
    };
  });
}

/**
 * Marks a payment as FAILED (never adds passes or increments totalSpentUsd).
 */
export async function failPassPayment(params: {
  userId: string;
  txId?: string;
  quantity?: number;
  reason?: string;
}) {
  const quantity = Math.max(1, Math.min(20, Math.floor(params.quantity ?? 1)));
  const attemptedUsd = quantity * IDEA_PRICE_USD;
  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { ideaPasses: true, totalSpentUsd: true, name: true },
  });

  if (params.txId) {
    const existing = await prisma.passTransaction.findFirst({
      where: { id: params.txId, userId: params.userId, status: 'PENDING' },
    });
    if (existing) {
      const updated = await prisma.passTransaction.update({
        where: { id: existing.id },
        data: {
          userName: user?.name ?? '',
          status: 'FAILED',
          passesDelta: 0,
          passesAfter: user?.ideaPasses ?? 0,
          amountUsd: 0,
          description: params.reason || `Payment failed ($${existing.amountUsd} attempted) — no passes added`,
        },
      });
      return { transaction: updated, paidPassesAvailable: user?.ideaPasses ?? 0, totalSpentUsd: user?.totalSpentUsd ?? 0 };
    }
  }

  const created = await prisma.passTransaction.create({
    data: {
      userId: params.userId,
      userName: user?.name ?? '',
      passesDelta: 0,
      passesAfter: user?.ideaPasses ?? 0,
      amountUsd: 0,
      description: params.reason || `Payment failed ($${attemptedUsd} attempted) — no passes added`,
      type: 'PASS_PURCHASE',
      status: 'FAILED',
    },
  });

  return {
    transaction: created,
    paidPassesAvailable: user?.ideaPasses ?? 0,
    totalSpentUsd: user?.totalSpentUsd ?? 0,
  };
}

/**
 * Purchases $5 idea simulation passes directly (atomic settle), updates user's ideaPasses & totalSpentUsd,
 * and records the settled PassTransaction.
 */
export async function purchaseIdeaPasses(params: {
  userId: string;
  quantity?: number;
}): Promise<{ paidPassesAvailable: number; totalSpentUsd: number; totalUsd: number }> {
  const quantity = Math.max(1, Math.min(20, Math.floor(params.quantity ?? 1)));
  const totalUsd = quantity * IDEA_PRICE_USD;

  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: params.userId },
      data: {
        ideaPasses: { increment: quantity },
        totalSpentUsd: { increment: totalUsd },
      },
      select: { ideaPasses: true, totalSpentUsd: true, name: true },
    });

    await tx.passTransaction.create({
      data: {
        userId: params.userId,
        userName: user.name,
        passesDelta: quantity,
        passesAfter: user.ideaPasses,
        amountUsd: totalUsd,
        description: `Purchased ${quantity} Idea Simulation ${quantity === 1 ? 'Pass' : 'Passes'} ($${totalUsd})`,
        type: 'PASS_PURCHASE',
        status: 'SETTLED',
      },
    });

    return user;
  });

  return {
    paidPassesAvailable: updated.ideaPasses,
    totalSpentUsd: updated.totalSpentUsd,
    totalUsd,
  };
}

/**
 * Atomically restores a free allowance or $5 pass if a simulation permanently fails.
 * Safe against concurrent or duplicate refund calls.
 */
export async function refundIdeaPassIfNeeded(params: {
  userId: string;
  simulationId: string;
  reason?: string;
}): Promise<{ refunded: boolean }> {
  const { userId, simulationId, reason } = params;

  return prisma.$transaction(async (tx) => {
    const sim = await tx.simulation.findUnique({
      where: { id: simulationId },
      select: { id: true, userId: true, paymentAuthorized: true, priceUsd: true },
    });

    if (!sim || sim.userId !== userId || !sim.paymentAuthorized) {
      return { refunded: false };
    }

    // Atomic claim: prevents double-refund if called concurrently
    const cleared = await tx.simulation.updateMany({
      where: { id: simulationId, userId, paymentAuthorized: true },
      data: { paymentAuthorized: false, priceUsd: 0 },
    });

    if (cleared.count === 0) {
      return { refunded: false };
    }

    if (sim.priceUsd > 0) {
      const user = await tx.user.update({
        where: { id: userId },
        data: { ideaPasses: { increment: 1 } },
        select: { ideaPasses: true, name: true },
      });

      await tx.passTransaction.create({
        data: {
          userId,
          userName: user.name,
          simulationId,
          passesDelta: 1,
          passesAfter: user.ideaPasses,
          amountUsd: 0,
          description: reason || `Refunded $${sim.priceUsd} idea pass after simulation failure`,
          type: 'PASS_REFUND',
          status: 'SETTLED',
        },
      });
    }

    return { refunded: true };
  });
}
