import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

// Load local .env in development if present
if (process.env.NODE_ENV !== 'production') {
  const localEnv = path.resolve(process.cwd(), '.env');
  const rootEnv = path.resolve(process.cwd(), '../.env');
  const envFile = fs.existsSync(localEnv) ? localEnv : fs.existsSync(rootEnv) ? rootEnv : null;
  if (envFile && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile);
  }
}

import { claimNextJob, completeJob, failJob, recoverStalledJobs } from '../../src/lib/worker';
import { prisma } from '../../src/lib/prisma';
import { runSimulationOrchestrator } from '../../src/lib/simulation-engine';
import { hasLlmApiKey } from '../../src/lib/gemini';

const PORT = Number(process.env.PORT || 4000);
const POLL_INTERVAL_MS = 1500;
const RECOVERY_INTERVAL_MS = 5 * 60 * 1000;
const KEEPALIVE_INTERVAL_MS = 4.5 * 60 * 1000; // Every 4.5 min (< Render's 15m idle sleep)

let isShuttingDown = false;
let isProcessing = false;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getExpectedSecret(): string {
  return process.env.WORKER_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'dev-worker-secret');
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function executeClaimedJob(job: { jobId: string; simulationId: string }) {
  isProcessing = true;
  console.log(`[render-api] Claimed job ${job.jobId} for simulation ${job.simulationId}`);

  try {
    const sim = await prisma.simulation.findUnique({ where: { id: job.simulationId } });
    if (!sim) {
      await failJob(job.jobId, 'Simulation not found');
      return { status: 'failed', reason: 'Simulation not found' };
    }

    if (sim.status === 'COMPLETED') {
      await completeJob(job.jobId);
      return { status: 'completed', jobId: job.jobId, simulationId: job.simulationId, alreadyCompleted: true };
    }

    const isTestSim = sim.domain === 'Test' || process.env.NODE_ENV === 'test';
    const result = await runSimulationOrchestrator({
      simulationId: job.simulationId,
      dryRun: isTestSim || !hasLlmApiKey(),
    });

    await completeJob(job.jobId);
    console.log(`[render-api] Completed job ${job.jobId}`);
    return { status: 'completed', jobId: job.jobId, simulationId: job.simulationId, result };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error(`[render-api] Error processing job ${job.jobId}:`, errorMsg);
    await failJob(job.jobId, errorMsg);
    return { status: 'failed', error: errorMsg };
  } finally {
    isProcessing = false;
  }
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && (urlPath === '/' || urlPath === '/health')) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return sendJson(res, 200, {
        status: 'ok',
        service: 'scenara-api',
        db: 'connected',
        processing: isProcessing,
        timestamp: new Date().toISOString(),
      });
    } catch {
      return sendJson(res, 503, { status: 'error', db: 'disconnected' });
    }
  }

  if (urlPath === '/api/worker') {
    const expected = getExpectedSecret();
    const provided = req.headers['x-worker-secret'];
    if (!expected || provided !== expected) {
      return sendJson(res, 403, { error: 'Forbidden' });
    }

    if (req.method === 'GET') {
      const [queued, running, failed] = await Promise.all([
        prisma.workerJob.count({ where: { status: 'QUEUED' } }),
        prisma.workerJob.count({ where: { status: 'RUNNING' } }),
        prisma.workerJob.count({ where: { status: 'FAILED' } }),
      ]);
      return sendJson(res, 200, { queued, running, failed });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const targetSimId = typeof body.simulationId === 'string' ? body.simulationId : undefined;
      const job = await claimNextJob(targetSimId);
      if (!job) {
        return sendJson(res, 200, { status: 'no_jobs' });
      }
      const outcome = await executeClaimedJob(job);
      return sendJson(res, outcome.status === 'failed' ? 500 : 200, outcome);
    }
  }

  return sendJson(res, 404, { error: 'Not found' });
});

async function pollLoop() {
  try {
    const recovered = await recoverStalledJobs();
    if (recovered > 0) {
      console.log(`[render-api] Startup recovered ${recovered} stalled job(s).`);
    }
  } catch (err) {
    console.error('[render-api] Startup recovery error:', err);
  }

  const recoveryTimer = setInterval(async () => {
    if (isShuttingDown) return;
    try {
      await recoverStalledJobs();
    } catch (err) {
      console.error('[render-api] Periodic recovery error:', err);
    }
  }, RECOVERY_INTERVAL_MS);

  // External self-ping using RENDER_EXTERNAL_URL (set automatically by Render)
  const externalUrl = process.env.RENDER_EXTERNAL_URL?.replace(/\/+$/, '');
  const keepaliveTimer = externalUrl
    ? setInterval(() => {
        if (isShuttingDown) return;
        fetch(`${externalUrl}/health`).catch(() => {});
      }, KEEPALIVE_INTERVAL_MS)
    : null;

  while (!isShuttingDown) {
    try {
      const job = await claimNextJob();
      if (job) {
        await executeClaimedJob(job);
        continue;
      }
    } catch (err) {
      console.error('[render-api] Poll error:', err);
    }
    await sleep(POLL_INTERVAL_MS);
  }

  clearInterval(recoveryTimer);
  if (keepaliveTimer) clearInterval(keepaliveTimer);
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[render-api] Listening on http://0.0.0.0:${PORT}`);
  pollLoop().catch((err) => console.error('[render-api] Fatal poll loop error:', err));
});

const shutdown = async (signal: string) => {
  console.log(`[render-api] Received ${signal}, shutting down...`);
  isShuttingDown = true;
  const start = Date.now();
  while (isProcessing && Date.now() - start < 30_000) {
    await sleep(500);
  }
  server.close();
  await prisma.$disconnect();
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
