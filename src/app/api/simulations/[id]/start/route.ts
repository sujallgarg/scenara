import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import { enqueueSimulation } from '@/lib/worker';
import { authorizeIdeaSimulation, refundIdeaPassIfNeeded } from '@/lib/billing';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const { id } = await params;
  const sim = await prisma.simulation.findUnique({ where: { id } });
  if (!sim || sim.userId !== auth.userId) return apiError('Simulation not found', 404);

  // If already generating or running, return idempotent success
  if (['GENERATING_NETWORK', 'RUNNING'].includes(sim.status)) {
    return apiSuccess({
      started: true,
      simulationId: id,
      priceUsd: sim.priceUsd,
      alreadyRunning: true,
    });
  }

  if (!['DRAFT', 'READY', 'PAUSED', 'FAILED'].includes(sim.status)) {
    return apiError(`Cannot start simulation in status: ${sim.status}`, 409);
  }

  // Authorize: 1 free idea simulation per user, then $5 per idea
  const authResult = await authorizeIdeaSimulation({
    userId: auth.userId,
    simulationId: id,
  });

  if (!authResult.success) {
    return apiError(authResult.error || 'Payment required ($5 per idea)', 402);
  }

  try {
    await enqueueSimulation(id);
  } catch (enqueueErr) {
    await refundIdeaPassIfNeeded({
      userId: auth.userId,
      simulationId: id,
      reason: 'Refunded pass because simulation failed to enqueue',
    });
    console.error('[start] enqueue failed:', enqueueErr);
    return apiError('Failed to queue simulation. Your pass was not deducted.', 500);
  }

  // Trigger the worker (prefer dedicated Render WORKER_URL if configured, else local /api/worker)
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
  }).catch(err => console.error('[worker trigger]', err));

  return apiSuccess({
    started: true,
    simulationId: id,
    priceUsd: authResult.costUsd,
    usedFreeAllowance: authResult.usedFreeAllowance ?? false,
  });
}
