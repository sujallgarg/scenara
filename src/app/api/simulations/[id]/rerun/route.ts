import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { enqueueSimulation } from '@/lib/worker';
import { IDEA_PRICE_USD } from '@/lib/billing';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const { id } = await params;
  if (!id) return apiError('Simulation not found', 404);

  const sim = await prisma.simulation.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      status: true,
      currentRound: true,
      rerunCount: true,
    },
  });

  if (!sim || sim.userId !== auth.userId) {
    return apiError('Simulation not found', 404);
  }

  if (['GENERATING_NETWORK', 'RUNNING'].includes(sim.status)) {
    return apiError('Pause or wait for the current run to finish before re-running.', 409);
  }

  const outcome = await prisma.$transaction(async (tx) => {
    // 1. First re-run is FREE (only 1 free re-run per simulation)
    const freeClaim = await tx.simulation.updateMany({
      where: {
        id,
        userId: auth.userId,
        rerunCount: 0,
        status: { notIn: ['GENERATING_NETWORK', 'RUNNING'] },
      },
      data: {
        rerunCount: 1,
        currentRound: 0,
        status: 'DRAFT',
      },
    });

    let usedFreeRerun = freeClaim.count > 0;
    let costUsd = 0;

    if (!usedFreeRerun) {
      // 2. Subsequent re-runs require 1 paid Idea Pass ($5)
      const passClaim = await tx.user.updateMany({
        where: { id: auth.userId, ideaPasses: { gte: 1 } },
        data: { ideaPasses: { decrement: 1 } },
      });

      if (passClaim.count === 0) {
        return {
          ok: false as const,
          status: 402,
          error: `You have already used your 1 free re-run for this simulation. Purchase an Idea Pass ($${IDEA_PRICE_USD}) to re-run again.`,
        };
      }

      await tx.simulation.update({
        where: { id },
        data: {
          rerunCount: { increment: 1 },
          currentRound: 0,
          status: 'DRAFT',
          paymentAuthorized: true,
          priceUsd: IDEA_PRICE_USD,
        },
      });

      const updatedUser = await tx.user.findUnique({
        where: { id: auth.userId },
        select: { ideaPasses: true, name: true },
      });

      await tx.passTransaction.create({
        data: {
          userId: auth.userId,
          userName: updatedUser?.name ?? '',
          simulationId: id,
          passesDelta: -1,
          passesAfter: updatedUser?.ideaPasses ?? 0,
          amountUsd: 0,
          description: `Idea simulation re-run ($${IDEA_PRICE_USD} pass — 1 free re-run already used)`,
          type: 'PASS_REDEMPTION',
          status: 'SETTLED',
        },
      });

      costUsd = IDEA_PRICE_USD;
      usedFreeRerun = false;
    }

    const latest = await tx.simulation.findUnique({
      where: { id },
      select: { rerunCount: true },
    });

    return {
      ok: true as const,
      usedFreeRerun,
      costUsd,
      rerunCount: latest?.rerunCount ?? 1,
    };
  }, { timeout: 15000 });

  if (!outcome.ok) {
    return apiError(outcome.error, outcome.status);
  }

  // Clear previous run artifacts in parallel (Agent & SimulationRound cascade child tables)
  await Promise.all([
    prisma.simulationResult.deleteMany({ where: { simulationId: id } }),
    prisma.simulationRound.deleteMany({ where: { simulationId: id } }),
    prisma.agent.deleteMany({ where: { simulationId: id } }),
  ]);

  await enqueueSimulation(id);

  const workerBaseUrl =
    process.env.WORKER_URL?.replace(/\/+$/, '') ||
    req.nextUrl.origin ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'http://localhost:3000';
  fetch(`${workerBaseUrl}/api/worker`, {
    method: 'POST',
    headers: {
      'x-worker-secret': process.env.WORKER_SECRET || 'dev-worker-secret',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ simulationId: id }),
  }).catch((err) => console.error('[rerun worker trigger]', err));

  return apiSuccess({
    restarted: true,
    simulationId: id,
    usedFreeRerun: outcome.usedFreeRerun,
    costUsd: outcome.costUsd,
    rerunCount: outcome.rerunCount,
    freeRerunsRemaining: Math.max(0, 1 - outcome.rerunCount),
  });
}
