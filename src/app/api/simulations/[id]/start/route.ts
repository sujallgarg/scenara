import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { enqueueSimulation } from '@/lib/worker';
import { reserveCredits } from '@/lib/billing';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const { id } = await params;
  const sim = await prisma.simulation.findUnique({ where: { id } });
  if (!sim || sim.userId !== auth.userId) return apiError('Simulation not found', 404);

  // If already generating or running, return idempotent success without re-deducting
  if (['GENERATING_NETWORK', 'RUNNING'].includes(sim.status)) {
    const user = await prisma.user.findUnique({ where: { id: auth.userId }, select: { credits: true } });
    return apiSuccess({
      started: true,
      simulationId: id,
      creditCost: sim.creditCost,
      balanceAfter: user?.credits ?? 0,
      alreadyRunning: true,
    });
  }

  if (!['DRAFT', 'READY', 'PAUSED', 'FAILED'].includes(sim.status)) {
    return apiError(`Cannot start simulation in status: ${sim.status}`, 409);
  }

  // Reserve credits before launching background processing
  const reservation = await reserveCredits({
    userId: auth.userId,
    simulationId: id,
    agentCount: sim.agentCount,
    rounds: sim.totalRounds,
  });

  if (!reservation.success) {
    return apiError(reservation.error || 'Failed to reserve credits', 402);
  }

  await enqueueSimulation(id);

  // Trigger the worker (fire-and-forget internal call targeting this simulation)
  const baseUrl = req.nextUrl.origin || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  fetch(`${baseUrl}/api/worker`, {
    method: 'POST',
    headers: {
      'x-worker-secret': process.env.WORKER_SECRET || 'dev-worker-secret',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ simulationId: id }),
  }).catch(err => console.error('[worker trigger]', err));

  return apiSuccess({
    started: true,
    simulationId: id,
    creditCost: reservation.cost,
    balanceAfter: reservation.balanceAfter,
  });
}
