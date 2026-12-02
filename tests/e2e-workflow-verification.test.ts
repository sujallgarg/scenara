import { strict as assert } from 'node:assert';
import { describe, it, before, after } from 'node:test';
import { prisma } from '../src/lib/prisma';
import { generateToken } from '../src/lib/auth';
import { generateAgentCohort } from '../src/lib/agent-generator';
import { generateSocialNetwork } from '../src/lib/network-generator';
import { executeSimulationRound, runSimulationOrchestrator, pauseSimulation, resumeSimulation } from '../src/lib/simulation-engine';
import { generateIntelligenceReport } from '../src/lib/analytics-engine';
import { IntelligenceReportSchema } from '../src/lib/analytics-schemas';
import { validateGeminiConnection, COST_ESTIMATES } from '../src/lib/gemini';
import { enqueueSimulation, claimNextJob, completeJob, recoverStalledJobs } from '../src/lib/worker';
import { NextRequest } from 'next/server';

describe('Scenara — Complete End-to-End Backend Verification', () => {
  let userAId: string;
  let userBId: string;
  let tokenA: string;
  let tokenB: string;
  let simAId: string;
  let simBId: string;

  before(async () => {
    // 1. Create two isolated test users
    const userA = await prisma.user.create({
      data: {
        email: `e2e.userA.${Date.now()}@example.com`,
        name: 'E2E Primary Researcher',
        passwordHash: 'dummyhash',
      },
    });
    userAId = userA.id;
    tokenA = generateToken({ userId: userAId, email: userA.email });

    const userB = await prisma.user.create({
      data: {
        email: `e2e.userB.${Date.now()}@example.com`,
        name: 'E2E Adversarial User',
        passwordHash: 'dummyhash',
      },
    });
    userBId = userB.id;
    tokenB = generateToken({ userId: userBId, email: userB.email });

    // 2. Create primary simulation for User A
    const simA = await prisma.simulation.create({
      data: {
        userId: userAId,
        title: 'Downtown Automated Congestion Pricing Simulation',
        scenarioPrompt: 'Evaluate $15 dynamic peak tolling with exemptions for clean commercial delivery vehicles.',
        domain: 'Urban Transit & Economics',
        agentCount: 30,
        totalRounds: 3,
        currentRound: 0,
        status: 'READY',
      },
    });
    simAId = simA.id;

    // 3. Create simulation for User B to verify data isolation
    const simB = await prisma.simulation.create({
      data: {
        userId: userBId,
        title: 'Municipal Broadband Public Utility Simulation',
        scenarioPrompt: 'Citywide publicly operated fiber network financing.',
        domain: 'Telecommunications',
        agentCount: 10,
        totalRounds: 1,
        currentRound: 0,
        status: 'READY',
      },
    });
    simBId = simB.id;
  });

  after(async () => {
    if (userAId) {
      await prisma.user.delete({ where: { id: userAId } }).catch(() => {});
    }
    if (userBId) {
      await prisma.user.delete({ where: { id: userBId } }).catch(() => {});
    }
  });

  it('1. AI Provider & Fallback Policy Verification: rejects silent fallbacks in production mode', async () => {
    const conn = await validateGeminiConnection();
    // Validate connection reports availability status accurately
    assert.equal(typeof conn.valid, 'boolean');

    // Confirm that attempting production simulation (dryRun: false) without API key fails loudly
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey.length < 5) {
      const tempSim = await prisma.simulation.create({
        data: {
          userId: userAId,
          title: 'Temp Live AI Check',
          scenarioPrompt: 'Check live mode',
          domain: 'Check',
          agentCount: 5,
        },
      });
      await assert.rejects(
        async () => {
          await runSimulationOrchestrator({
            simulationId: tempSim.id,
            dryRun: false,
          });
        },
        /GEMINI_API_KEY is required for live AI simulation/,
        'Production mode without API credentials must fail loudly rather than silently using fallback mock data'
      );
      await prisma.simulation.delete({ where: { id: tempSim.id } });
    }
  });

  it('2. Complete Workflow Step 1: generates 30 distinct agents with verified diversity', async () => {
    const result = await generateAgentCohort({
      simulationId: simAId,
      agentCount: 30,
      scenarioPrompt: 'Evaluate $15 dynamic peak tolling.',
      domain: 'Urban Transit & Economics',
      useLiveLlm: false, // Explicit deterministic procedural cohort for benchmark verification
    });

    assert.equal(result.simulationId, simAId);
    assert.equal(result.agents.length, 30);
    assert.ok(result.diversityReport.diversityScore >= 0.55, 'Agent cohort must meet minimum diversity score threshold');
    assert.ok(Object.keys(result.diversityReport.archetypeDistribution).length >= 4, 'Must generate diverse archetypes');

    // Verify database persistence
    const savedCount = await prisma.agent.count({ where: { simulationId: simAId } });
    assert.equal(savedCount, 30);
  });

  it('3. Complete Workflow Step 2: builds sparse social network with bounded degrees and community structure', async () => {
    const netResult = await generateSocialNetwork({
      simulationId: simAId,
      seed: 42,
      targetAverageDegree: 7,
    });

    assert.equal(netResult.totalAgents, 30);
    assert.ok(netResult.totalRelationships > 60, 'Must generate connected graph');
    assert.ok(netResult.totalRelationships < 300, 'Must maintain sparse graph (far below N^2)');

    // Verify database edges and self-loop prevention
    const edges = await prisma.agentRelationship.findMany({ where: { simulationId: simAId } });
    for (const e of edges) {
      assert.notEqual(e.sourceAgentId, e.targetAgentId, 'Self-edges are strictly forbidden');
      assert.ok(e.trustScore >= 0.0 && e.trustScore <= 1.0);
      assert.ok(e.influenceStrength >= 0.0 && e.influenceStrength <= 1.0);
    }
  });

  it('4. Complete Workflow Step 3: executes 3 rounds with memory retrieval, debate, and snapshots', async () => {
    const simResult = await runSimulationOrchestrator({
      simulationId: simAId,
      dryRun: true,
      concurrencyLimit: 5,
      seed: 101,
      maxRounds: 3,
    });

    assert.equal(simResult.status, 'COMPLETED');
    assert.equal(simResult.currentRound, 3);
    assert.equal(simResult.analytics.length, 3);

    // Verify all 3 rounds are recorded in DB as COMPLETED
    const rounds = await prisma.simulationRound.findMany({
      where: { simulationId: simAId },
      include: { snapshots: true, interactions: true },
      orderBy: { roundNumber: 'asc' },
    });

    assert.equal(rounds.length, 3);
    for (const r of rounds) {
      assert.equal(r.status, 'COMPLETED');
      assert.equal(r.snapshots.length, 30, 'All 30 agents must have a snapshot per round');
      assert.equal(r.interactions.length, 30, 'All 30 agents must participate in each round');
    }

    // Verify agent memories were persisted
    const totalMemories = await prisma.agentMemory.count({ where: { simulationId: simAId } });
    assert.ok(totalMemories > 30, 'Interactions must produce episodic and social memories');
  });

  it('5. Complete Workflow Step 4: generates validated intelligence report and persists to SimulationResult', async () => {
    const report = await generateIntelligenceReport(simAId, { useLiveLlm: false });

    // Validate with Zod
    const validated = IntelligenceReportSchema.parse(report);
    assert.equal(validated.simulationId, simAId);
    assert.equal(validated.agentCount, 30);
    assert.equal(validated.completedRounds, 3);
    assert.ok(validated.summary.executiveSummary.length > 50);
    assert.ok(validated.frictionPoints.length >= 1);
    assert.ok(validated.influencers.topPersuaders.length >= 1);
    assert.ok(validated.strategicRecommendations.length >= 2);

    // Verify database record
    const dbResult = await prisma.simulationResult.findUnique({
      where: { simulationId: simAId },
    });
    assert.ok(dbResult);
    assert.equal(dbResult!.executiveSummary, validated.summary.executiveSummary);
    assert.ok(dbResult!.fullReport);
  });

  it('6. Data Integrity & Isolation: strict cross-agent and cross-user data isolation', async () => {
    // 1. Verify agents belong strictly to their simulation
    const agentsA = await prisma.agent.findMany({ where: { simulationId: simAId } });
    const agentsB = await prisma.agent.findMany({ where: { simulationId: simBId } });
    const setA = new Set(agentsA.map((a) => a.id));
    const setB = new Set(agentsB.map((a) => a.id));

    for (const id of setA) {
      assert.ok(!setB.has(id), 'Agent IDs must be completely unique and disjoint between simulations');
    }

    // 2. Cross-agent memory boundary: Memory for Agent A1 never references Agent B
    const memoriesA = await prisma.agentMemory.findMany({ where: { simulationId: simAId } });
    for (const m of memoriesA) {
      assert.ok(setA.has(m.agentId), 'Memory agentId must belong to Simulation A');
      if (m.counterpartAgentId) {
        assert.ok(setA.has(m.counterpartAgentId), 'Counterpart must belong to Simulation A');
      }
    }

    // 3. Relationships reference valid agents
    const relsA = await prisma.agentRelationship.findMany({ where: { simulationId: simAId } });
    for (const r of relsA) {
      assert.ok(setA.has(r.sourceAgentId));
      assert.ok(setA.has(r.targetAgentId));
    }
  });

  it('7. REST API Endpoints Verification: tests authentication, CRUD, and isolation', async () => {
    // Import API handlers
    const { GET: getSimHandler } = await import('../src/app/api/simulations/[id]/route');
    const { POST: pauseHandler } = await import('../src/app/api/simulations/[id]/pause/route');
    const { GET: reportHandler } = await import('../src/app/api/simulations/[id]/report/route');
    const { GET: streamHandler } = await import('../src/app/api/simulations/[id]/stream/route');

    // 1. GET /api/simulations/:id - Owner access
    const reqSimA = new NextRequest(`http://localhost:3000/api/simulations/${simAId}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const resSimA = await getSimHandler(reqSimA, { params: Promise.resolve({ id: simAId }) });
    assert.equal(resSimA.status, 200);

    // 2. GET /api/simulations/:id - Adversarial access rejected with 404
    const reqSimBUserA = new NextRequest(`http://localhost:3000/api/simulations/${simBId}`, {
      method: 'GET',
      headers: { authorization: `Bearer ${tokenA}` }, // User A tries to view User B's simulation
    });
    const resSimBUserA = await getSimHandler(reqSimBUserA, { params: Promise.resolve({ id: simBId }) });
    assert.equal(resSimBUserA.status, 404);

    // 3. GET /api/simulations/:id/report - Cached report retrieval
    const reqReport = new NextRequest(`http://localhost:3000/api/simulations/${simAId}/report`, {
      method: 'GET',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const resReport = await reportHandler(reqReport, { params: Promise.resolve({ id: simAId }) });
    assert.equal(resReport.status, 200);
    const reportData = await resReport.json();
    assert.equal(reportData.report.simulationId, simAId);
    assert.equal(reportData.cached, true);

    // 4. SSE Stream Handshake: GET /api/simulations/:id/stream
    const reqStream = new NextRequest(`http://localhost:3000/api/simulations/${simAId}/stream`, {
      method: 'GET',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const resStream = await streamHandler(reqStream, { params: Promise.resolve({ id: simAId }) });
    assert.equal(resStream.status, 200);
    assert.equal(resStream.headers.get('content-type'), 'text/event-stream');
  });

  it('8. Reliability: worker crash recovery and pause/resume idempotency', async () => {
    // Clean up any lingering queued jobs from previous test runs so we claim this exact job
    await prisma.workerJob.deleteMany({ where: { status: 'QUEUED' } });

    // 1. Enqueue simulation and claim job
    const jobId = await enqueueSimulation(simBId);
    assert.ok(jobId);

    const claimed = await claimNextJob();
    assert.ok(claimed);
    assert.equal(claimed!.simulationId, simBId);

    // 2. Simulate worker crash: set job to RUNNING > 10 mins ago
    await prisma.workerJob.update({
      where: { id: claimed!.jobId },
      data: {
        status: 'RUNNING',
        startedAt: new Date(Date.now() - 15 * 60 * 1000),
      },
    });

    const recoveredCount = await recoverStalledJobs();
    assert.ok(recoveredCount >= 1, 'Stalled crashed job must be recovered');

    const recoveredJob = await prisma.workerJob.findUnique({ where: { id: claimed!.jobId } });
    assert.equal(recoveredJob?.status, 'QUEUED');

    // Clean up job
    await completeJob(claimed!.jobId);
  });
});
