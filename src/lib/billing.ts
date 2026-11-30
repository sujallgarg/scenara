import { prisma } from './prisma';

export const PLAN_LIMITS: Record<string, { maxAgents: number; maxRounds: number }> = {
  FREE: { maxAgents: 15, maxRounds: 3 },
  STARTER: { maxAgents: 30, maxRounds: 6 },
  PRO: { maxAgents: 100, maxRounds: 10 },
  ENTERPRISE: { maxAgents: 500, maxRounds: 20 },
};

/**
 * Calculates credit consumption: 1 credit per 10 agent-rounds (minimum 1).
 */
export function calculateCreditCost(agentCount: number, rounds: number): number {
  return Math.max(1, Math.round((agentCount * rounds) / 10));
}

/**
 * Validates simulation size against the user's plan limits.
 */
export function validatePlanLimits(plan: string, agentCount: number, rounds: number): { valid: boolean; error?: string } {
  const normalizedPlan = (plan || 'PRO').toUpperCase();
  const limits = PLAN_LIMITS[normalizedPlan] || PLAN_LIMITS.PRO;

  if (agentCount > limits.maxAgents) {
    return {
      valid: false,
      error: `Your current ${normalizedPlan} plan supports up to ${limits.maxAgents} agents (requested ${agentCount}). Please upgrade to scale further.`,
    };
  }

  if (rounds > limits.maxRounds) {
    return {
      valid: false,
      error: `Your current ${normalizedPlan} plan supports up to ${limits.maxRounds} simulation rounds (requested ${rounds}).`,
    };
  }

  return { valid: true };
}

/**
 * Atomically reserves/deducts credits for a simulation run.
 * Prevents negative balances and duplicate deductions.
 */
export async function reserveCredits(params: {
  userId: string;
  simulationId: string;
  agentCount: number;
  rounds: number;
}): Promise<{ success: boolean; cost: number; balanceAfter?: number; error?: string }> {
  const { userId, simulationId, agentCount, rounds } = params;
  const cost = calculateCreditCost(agentCount, rounds);

  return prisma.$transaction(async (tx) => {
    // 1. Fetch simulation and check if already deducted
    const sim = await tx.simulation.findUnique({
      where: { id: simulationId },
      select: { id: true, creditsDeducted: true, creditCost: true },
    });
    if (!sim) {
      return { success: false, cost, error: 'Simulation not found' };
    }

    if (sim.creditsDeducted) {
      // Idempotent return: credits were already deducted for this simulation
      const user = await tx.user.findUnique({ where: { id: userId }, select: { credits: true } });
      return { success: true, cost: sim.creditCost, balanceAfter: user?.credits ?? 0 };
    }

    // 2. Fetch user balance
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, credits: true, plan: true },
    });
    if (!user) {
      return { success: false, cost, error: 'User not found' };
    }

    // 3. Plan limits check
    const planCheck = validatePlanLimits(user.plan, agentCount, rounds);
    if (!planCheck.valid) {
      return { success: false, cost, error: planCheck.error };
    }

    // 4. Insufficient credits check (prevents negative balance)
    if (user.credits < cost) {
      return {
        success: false,
        cost,
        error: `Insufficient credit balance. You have ${user.credits} credits, but this simulation requires ${cost} credits.`,
      };
    }

    const newBalance = user.credits - cost;

    // 5. Update user balance
    await tx.user.update({
      where: { id: userId },
      data: { credits: newBalance },
    });

    // 6. Record transaction ledger entry
    await tx.creditTransaction.create({
      data: {
        userId,
        simulationId,
        amount: -cost,
        balanceAfter: newBalance,
        description: `Simulation run: ${agentCount} agents × ${rounds} rounds`,
        type: 'SIMULATION_RESERVATION',
        status: 'SETTLED',
      },
    });

    // 7. Mark simulation as deducted
    await tx.simulation.update({
      where: { id: simulationId },
      data: {
        creditsDeducted: true,
        creditCost: cost,
      },
    });

    return { success: true, cost, balanceAfter: newBalance };
  });
}

/**
 * Refunds credits if a simulation permanently fails before completion.
 * Prevents double refunds.
 */
export async function refundCredits(params: {
  userId: string;
  simulationId: string;
  reason: string;
}): Promise<{ success: boolean; refundedAmount: number; error?: string }> {
  const { userId, simulationId, reason } = params;

  return prisma.$transaction(async (tx) => {
    const sim = await tx.simulation.findUnique({
      where: { id: simulationId },
      select: { id: true, creditsDeducted: true, creditCost: true },
    });

    if (!sim || !sim.creditsDeducted || sim.creditCost <= 0) {
      return { success: false, refundedAmount: 0, error: 'No deducted credits to refund for this simulation' };
    }

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { credits: true },
    });
    if (!user) {
      return { success: false, refundedAmount: 0, error: 'User not found' };
    }

    const newBalance = user.credits + sim.creditCost;

    await tx.user.update({
      where: { id: userId },
      data: { credits: newBalance },
    });

    await tx.creditTransaction.create({
      data: {
        userId,
        simulationId,
        amount: sim.creditCost,
        balanceAfter: newBalance,
        description: `Simulation refund: ${reason}`,
        type: 'SIMULATION_REFUND',
        status: 'SETTLED',
      },
    });

    await tx.simulation.update({
      where: { id: simulationId },
      data: {
        creditsDeducted: false,
      },
    });

    return { success: true, refundedAmount: sim.creditCost };
  });
}

/**
 * Flexible wrapper for refundCredits supporting object or positional arguments.
 */
export async function refundCreditsForSimulation(
  userIdOrParams: string | { userId: string; simulationId: string; reason?: string },
  simulationId?: string,
  amountOrReason?: number | string,
  reason?: string
) {
  if (typeof userIdOrParams === 'object') {
    return refundCredits({
      userId: userIdOrParams.userId,
      simulationId: userIdOrParams.simulationId,
      reason: userIdOrParams.reason || 'Simulation refunded',
    });
  }

  const finalReason = typeof amountOrReason === 'string' ? amountOrReason : reason || 'Simulation refunded';
  return refundCredits({
    userId: userIdOrParams,
    simulationId: simulationId!,
    reason: finalReason,
  });
}

