import fs from 'node:fs';
import path from 'node:path';
import { claimNextJob, completeJob, failJob, recoverStalledJobs } from './lib/worker';
import { prisma } from './lib/prisma';
import { runSimulationOrchestrator } from './lib/simulation-engine';

// Load local .env in development without requiring the external 'dotenv' package
if (process.env.NODE_ENV !== 'production') {
  const envPath = path.resolve(process.cwd(), '.env');
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}

const POLL_INTERVAL_MS = 1000;
const RECOVERY_INTERVAL_MS = 5 * 60 * 1000; // Run recovery every 5 minutes

let isShuttingDown = false;
let isProcessing = false;

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processNextJob(): Promise<boolean> {
  const job = await claimNextJob();
  if (!job) return false;

  isProcessing = true;
  console.log(`[worker-daemon] Claimed job ${job.jobId} for simulation ${job.simulationId}`);

  try {
    const sim = await prisma.simulation.findUnique({ where: { id: job.simulationId } });
    if (!sim) {
      await failJob(job.jobId, 'Simulation not found');
      return true;
    }

    if (sim.status === 'COMPLETED') {
      await completeJob(job.jobId);
      console.log(`[worker-daemon] Job ${job.jobId} already COMPLETED`);
      return true;
    }

    // Execute the multi-round simulation orchestrator
    console.log(`[worker-daemon] Running simulation orchestrator for ${job.simulationId}...`);
    const result = await runSimulationOrchestrator({
      simulationId: job.simulationId,
    });

    await completeJob(job.jobId);
    console.log(`[worker-daemon] Successfully completed job ${job.jobId} for simulation ${job.simulationId}`);
    return true;
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error(`[worker-daemon] Error processing job ${job.jobId}:`, errorMsg);
    await failJob(job.jobId, errorMsg);
    return true;
  } finally {
    isProcessing = false;
  }
}

async function startWorker() {
  console.log('====================================================');
  console.log('🚀 Scenara Autonomous Background Worker Daemon');
  console.log(`   PID: ${process.pid} | Node: ${process.version}`);
  console.log(`   Database: ${process.env.DATABASE_URL ? 'Configured' : 'Missing DATABASE_URL'}`);
  console.log(`   Groq AI (Primary): ${process.env.GROQ_API_KEY ? 'Configured' : 'Missing GROQ_API_KEY'}`);
  console.log(`   NVIDIA Nemotron (Backup): ${process.env.NVIDIA_API_KEY ? 'Configured' : 'Missing NVIDIA_API_KEY'}`);
  console.log('====================================================');

  // Initial recovery of any crashed/stalled jobs from prior worker instances
  try {
    const recovered = await recoverStalledJobs();
    if (recovered > 0) {
      console.log(`[worker-daemon] Startup: recovered ${recovered} stalled jobs.`);
    }
  } catch (err) {
    console.error('[worker-daemon] Startup recovery error:', err);
  }

  // Set up periodic recovery
  const recoveryTimer = setInterval(async () => {
    if (isShuttingDown) return;
    try {
      await recoverStalledJobs();
    } catch (err) {
      console.error('[worker-daemon] Periodic recovery error:', err);
    }
  }, RECOVERY_INTERVAL_MS);

  // Main polling loop
  while (!isShuttingDown) {
    try {
      const handled = await processNextJob();
      if (!handled) {
        await sleep(POLL_INTERVAL_MS);
      }
    } catch (err) {
      console.error('[worker-daemon] Polling loop error:', err);
      await sleep(POLL_INTERVAL_MS);
    }
  }

  clearInterval(recoveryTimer);
  console.log('[worker-daemon] Shutdown complete.');
}

// Graceful termination handling
const handleShutdown = async (signal: string) => {
  console.log(`\n[worker-daemon] Received ${signal}. Initiating graceful shutdown...`);
  isShuttingDown = true;

  if (isProcessing) {
    console.log('[worker-daemon] Waiting for active simulation job to finish...');
    const maxWaitMs = 30000;
    const start = Date.now();
    while (isProcessing && Date.now() - start < maxWaitMs) {
      await sleep(1000);
    }
  }

  await prisma.$disconnect();
  process.exit(0);
};

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));

startWorker().catch((err) => {
  console.error('[worker-daemon] Fatal startup error:', err);
  process.exit(1);
});

