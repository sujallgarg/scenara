import { NextRequest, NextResponse } from 'next/server';
import { claimNextJob, completeJob, failJob } from '@/lib/worker';
import { prisma } from '@/lib/prisma';
import { runSimulationOrchestrator } from '@/lib/simulation-engine';
import { hasLlmApiKey } from '@/lib/gemini';

// Internal worker trigger - protected by a shared secret or run server-side only
export async function POST(req: NextRequest) {
  // Allow internal calls with a worker secret header
  const workerSecret = req.headers.get('x-worker-secret');
  const expectedSecret = process.env.WORKER_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-worker-secret');
  if (!expectedSecret || workerSecret !== expectedSecret) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({} as { simulationId?: string }));
  const job = await claimNextJob(typeof body?.simulationId === 'string' ? body.simulationId : undefined);
  if (!job) {
    return NextResponse.json({ status: 'no_jobs' });
  }

  console.log(`[worker] Processing job ${job.jobId} for simulation ${job.simulationId}`);

  try {
    const sim = await prisma.simulation.findUnique({ where: { id: job.simulationId } });
    if (!sim) {
      await failJob(job.jobId, 'Simulation not found');
      return NextResponse.json({ status: 'failed', reason: 'Simulation not found' });
    }

    if (sim.status === 'COMPLETED') {
      await completeJob(job.jobId);
      return NextResponse.json({ status: 'completed', jobId: job.jobId, simulationId: job.simulationId, alreadyCompleted: true });
    }

    // Execute the multi-round simulation orchestrator
    const isTestSim = sim.domain === 'Test' || process.env.NODE_ENV === 'test';
    const result = await runSimulationOrchestrator({
      simulationId: job.simulationId,
      dryRun: isTestSim || !hasLlmApiKey(),
    });

    await completeJob(job.jobId);
    return NextResponse.json({ status: 'completed', jobId: job.jobId, simulationId: job.simulationId, result });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    await failJob(job.jobId, errorMsg);
    return NextResponse.json({ status: 'failed', error: errorMsg }, { status: 500 });
  }
}

// GET worker status
export async function GET(req: NextRequest) {
  const workerSecret = req.headers.get('x-worker-secret');
  const expectedSecret = process.env.WORKER_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-worker-secret');
  if (!expectedSecret || workerSecret !== expectedSecret) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const queued = await prisma.workerJob.count({ where: { status: 'QUEUED' } });
  const running = await prisma.workerJob.count({ where: { status: 'RUNNING' } });
  const failed = await prisma.workerJob.count({ where: { status: 'FAILED' } });
  return NextResponse.json({ queued, running, failed });
}
