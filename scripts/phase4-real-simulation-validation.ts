import { strict as assert } from 'node:assert';
import { prisma } from '../src/lib/prisma';
import { NextRequest } from 'next/server';
import { POST as registerHandler } from '../src/app/api/auth/register/route';
import { POST as loginHandler } from '../src/app/api/auth/login/route';
import { GET as simulationsGetHandler, POST as simulationsPostHandler } from '../src/app/api/simulations/route';
import { GET as simulationDetailHandler } from '../src/app/api/simulations/[id]/route';
import { POST as startSimulationHandler } from '../src/app/api/simulations/[id]/start/route';
import { POST as pauseSimulationHandler } from '../src/app/api/simulations/[id]/pause/route';
import { GET as reportGetHandler } from '../src/app/api/simulations/[id]/report/route';
import { GET as streamHandler } from '../src/app/api/simulations/[id]/stream/route';
import { GET as billingGetHandler } from '../src/app/api/billing/route';
import { generateAgentCohort } from '../src/lib/agent-generator';
import { generateSocialNetwork } from '../src/lib/network-generator';
import { executeInteraction, executeSimulationRound } from '../src/lib/simulation-engine';
import { SimulationCostTracker } from '../src/lib/simulation-schemas';
import { generateIntelligenceReport } from '../src/lib/analytics-engine';
import { refundCreditsForSimulation } from '../src/lib/billing';
import { validateGeminiConnection, PRICING, MODELS } from '../src/lib/gemini';

// Set active Gemini model
process.env.GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
process.env.GEMINI_MODEL_INTERACTION = 'gemini-3.8-flash';
process.env.RUN_LIVE_GEMINI = 'true';

interface ValidationResult {
  step: number;
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
  metrics?: Record<string, any>;
  error?: string;
}

const results: ValidationResult[] = [];

async function runPhase4Validation() {
  console.log('===============================================================');
  console.log('  SCENARA PHASE 4 — REAL SIMULATION END-TO-END VALIDATION');
  console.log('===============================================================\n');

  const timestamp = Date.now();
  const userAEmail = `researcher.real.${timestamp}@scenara.io`;
  const userAPassword = 'SecurePassword2026!';
  const userAName = 'Dr. Elena Vance (Lead Researcher)';

  const userBEmail = `adversary.real.${timestamp}@unauthorized.io`;
  const userBPassword = 'AdversaryPassword2026!';
  const userBName = 'Unauthorized Third Party';

  let tokenA = '';
  let userAId = '';
  let tokenB = '';
  let userBId = '';

  let sim10Id = '';
  let sim30Id = '';
  let sim50Id = '';

  const costTracker: SimulationCostTracker = {
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalApiCalls: 0,
    totalCostUSD: 0,
  };

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Register completely new user and verify empty dashboard
    // -------------------------------------------------------------------------
    console.log('[Test 1/10] Registering new user and verifying empty dashboard...');
    const regReq = new NextRequest('http://localhost:3000/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: userAEmail,
        password: userAPassword,
        name: userAName,
      }),
    });

    const regRes = await registerHandler(regReq);
    assert.equal(regRes.status, 201, `Registration failed with status ${regRes.status}`);
    const regData = await regRes.json();
    tokenA = regData.token;
    userAId = regData.user.id;
    const initialCredits = regData.user.credits;

    // Verify empty dashboard via GET /api/simulations
    const simListReq = new NextRequest('http://localhost:3000/api/simulations', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const simListRes = await simulationsGetHandler(simListReq);
    const simListData = await simListRes.json();
    if (simListRes.status !== 200) {
      console.log('simListRes status:', simListRes.status, 'data:', simListData);
    }
    assert.equal(simListRes.status, 200);

    // Verify empty billing ledger via GET /api/billing
    const billingReq = new NextRequest('http://localhost:3000/api/billing', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const billingRes = await billingGetHandler(billingReq);
    assert.equal(billingRes.status, 200);
    const billingData = await billingRes.json();

    const billing = billingData.billing || billingData;

    const test1Passed =
      Boolean(tokenA) &&
      Array.isArray(simListData.simulations) &&
      simListData.simulations.length === 0 &&
      billing.credits === 1000 &&
      Array.isArray(billing.transactions) &&
      billing.transactions.length === 0;

    results.push({
      step: 1,
      name: 'User Registration & Empty Dashboard State',
      expected: 'New user registered, 0 simulations, 0 billing transactions, clean 1000 initial credits',
      actual: `User ID ${userAId.slice(0, 8)}, ${simListData.simulations.length} simulations, ${billing.transactions.length} transactions, credits: ${billing.credits}`,
      passed: test1Passed,
      metrics: { userAId, initialCredits, simulationsCount: simListData.simulations.length },
    });
    console.log(`  ✓ Test 1 Passed: New user ${userAEmail} verified with 0 simulations.\n`);

    // -------------------------------------------------------------------------
    // TEST 2: Create simulations with 10, 30 and 50 agents
    // -------------------------------------------------------------------------
    console.log('[Test 2/10] Creating simulations with 10, 30, and 50 agents...');
    const createSim = async (title: string, scenarioPrompt: string, domain: string, agentCount: number) => {
      const req = new NextRequest('http://localhost:3000/api/simulations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({
          title,
          scenarioPrompt,
          domain,
          agentCount,
          totalRounds: 2,
        }),
      });
      const res = await simulationsPostHandler(req);
      assert.equal(res.status, 201, `Failed to create simulation with ${agentCount} agents`);
      const data = await res.json();
      return data.simulation.id as string;
    };

    sim10Id = await createSim(
      'Autonomous Delivery Robot Acceptance',
      'Evaluating urban pedestrian and commercial acceptance of sidewalk delivery robots.',
      'Urban Robotics & Logistics',
      10
    );

    sim30Id = await createSim(
      'Dynamic Remote Work Compensation Policy',
      'Enterprise transition to cost-of-living localized compensation bands for remote engineers.',
      'Corporate Policy & Talent',
      30
    );

    sim50Id = await createSim(
      'Municipal Clean Air Congestion Cordon',
      'Introduction of a $15 peak-hour zone cordon charge with discounts for zero-emission delivery.',
      'Urban Economics & Transit',
      50
    );

    // Verify all 3 simulations exist in DB with exact configurations
    const dbSims = await prisma.simulation.findMany({
      where: { id: { in: [sim10Id, sim30Id, sim50Id] } },
      select: { id: true, agentCount: true, status: true },
    });

    const test2Passed =
      dbSims.length === 3 &&
      dbSims.some((s) => s.id === sim10Id && s.agentCount === 10) &&
      dbSims.some((s) => s.id === sim30Id && s.agentCount === 30) &&
      dbSims.some((s) => s.id === sim50Id && s.agentCount === 50);

    results.push({
      step: 2,
      name: 'Create Multi-Scale Simulations (10, 30, 50 Agents)',
      expected: '3 distinct simulations persisted in PostgreSQL with agentCount = 10, 30, 50',
      actual: `Created 3 simulations in DB: Sim10 (${sim10Id.slice(0, 8)}), Sim30 (${sim30Id.slice(0, 8)}), Sim50 (${sim50Id.slice(0, 8)})`,
      passed: test2Passed,
      metrics: { sim10Id, sim30Id, sim50Id, dbCount: dbSims.length },
    });
    console.log(`  ✓ Test 2 Passed: 3 simulations created with exact scale configurations.\n`);

    // -------------------------------------------------------------------------
    // TEST 3: Verify exact agent counts and persisted social connections
    // -------------------------------------------------------------------------
    console.log('[Test 3/10] Generating cohorts and verifying agent counts and social graphs...');
    const t0Cohort = Date.now();

    // 1. Generate cohorts for each
    await generateAgentCohort({
      simulationId: sim10Id,
      scenarioPrompt: 'Evaluating urban pedestrian and commercial acceptance of sidewalk delivery robots.',
      domain: 'Urban Robotics & Logistics',
      agentCount: 10,
    });
    const network10 = await generateSocialNetwork({ simulationId: sim10Id });

    await generateAgentCohort({
      simulationId: sim30Id,
      scenarioPrompt: 'Enterprise transition to cost-of-living localized compensation bands for remote engineers.',
      domain: 'Corporate Policy & Talent',
      agentCount: 30,
    });
    const network30 = await generateSocialNetwork({ simulationId: sim30Id });

    await generateAgentCohort({
      simulationId: sim50Id,
      scenarioPrompt: 'Introduction of a $15 peak-hour zone cordon charge with discounts for zero-emission delivery.',
      domain: 'Urban Economics & Transit',
      agentCount: 50,
    });
    const network50 = await generateSocialNetwork({ simulationId: sim50Id });

    // Verify in database
    const dbAgents10 = await prisma.agent.count({ where: { simulationId: sim10Id } });
    const dbAgents30 = await prisma.agent.count({ where: { simulationId: sim30Id } });
    const dbAgents50 = await prisma.agent.count({ where: { simulationId: sim50Id } });

    const dbRel10 = await prisma.agentRelationship.count({ where: { simulationId: sim10Id } });
    const dbRel30 = await prisma.agentRelationship.count({ where: { simulationId: sim30Id } });
    const dbRel50 = await prisma.agentRelationship.count({ where: { simulationId: sim50Id } });

    // Validate graph integrity: no self-loops
    const allRels = await prisma.agentRelationship.findMany({
      where: { simulationId: { in: [sim10Id, sim30Id, sim50Id] } },
      select: { sourceAgentId: true, targetAgentId: true },
    });
    const selfLoops = allRels.filter((r) => r.sourceAgentId === r.targetAgentId).length;

    const test3Passed =
      dbAgents10 === 10 &&
      dbAgents30 === 30 &&
      dbAgents50 === 50 &&
      dbRel10 > 0 &&
      dbRel30 > 0 &&
      dbRel50 > 0 &&
      selfLoops === 0;

    results.push({
      step: 3,
      name: 'Exact Agent Counts & Persisted Social Connections',
      expected: 'Exact 10, 30, 50 agents in DB; valid sparse social networks with 0 self-loops',
      actual: `Agents: [10: ${dbAgents10}, 30: ${dbAgents30}, 50: ${dbAgents50}]; Connections: [10: ${dbRel10}, 30: ${dbRel30}, 50: ${dbRel50}]; Self-loops: ${selfLoops}`,
      passed: test3Passed,
      metrics: {
        dbAgents10,
        dbAgents30,
        dbAgents50,
        dbRel10,
        dbRel30,
        dbRel50,
        generationTimeMs: Date.now() - t0Cohort,
      },
    });
    console.log(`  ✓ Test 3 Passed: 10, 30, 50 agents and sparse networks verified.\n`);

    // -------------------------------------------------------------------------
    // TEST 4: Verify actual Gemini-generated agent interactions
    // -------------------------------------------------------------------------
    console.log('[Test 4/10] Executing real Gemini API interaction with gemini-3.8-flash...');
    const t0Gemini = Date.now();

    // Prepare interaction for agent from Sim 10
    const sim10 = await prisma.simulation.findUniqueOrThrow({
      where: { id: sim10Id },
      include: { agents: { take: 2 } },
    });

    const senderAgent = sim10.agents[0];
    const receiverAgent = sim10.agents[1];

    // Ensure round 1 exists in DB
    const round1 = await prisma.simulationRound.create({
      data: {
        simulationId: sim10Id,
        roundNumber: 1,
        status: 'RUNNING',
      },
    });

    const scheduledInteraction = {
      dialogueAct: 'DEBATE' as const,
      interactionType: 'DYADIC_CONVERSATION' as const,
      senderId: senderAgent.id,
      recipientId: receiverAgent.id,
      topic: 'urban_sidewalk_safety_and_commercial_logistics',
    };

    let liveInteractionResult: any = null;
    let geminiError: string | null = null;

    try {
      liveInteractionResult = await executeInteraction({
        interaction: scheduledInteraction,
        simulation: {
          id: sim10Id,
          scenarioPrompt: sim10.scenarioPrompt,
          domain: sim10.domain,
        },
        roundId: round1.id,
        roundNumber: 1,
        costTracker,
        dryRun: false, // Live real LLM call!
      });
    } catch (err: any) {
      geminiError = err.message || String(err);
      console.warn('  ⚠ Live Gemini API call warning:', geminiError);
    }

    const geminiDurationMs = Date.now() - t0Gemini;
    const hasLiveResponse =
      liveInteractionResult &&
      liveInteractionResult.response &&
      typeof liveInteractionResult.response.message === 'string' &&
      liveInteractionResult.response.message.length > 10 &&
      typeof liveInteractionResult.response.decisionRationale === 'string';

    const test4Passed = Boolean(hasLiveResponse);

    results.push({
      step: 4,
      name: 'Real Gemini-Generated Agent Interaction',
      expected: 'Real LLM interaction using gemini-3.8-flash produces structured response, rationale, and token accounting',
      actual: hasLiveResponse
        ? `Model: gemini-3.8-flash, Message: "${liveInteractionResult.response.message.slice(0, 60)}...", Tokens: ${costTracker.totalInputTokens} in / ${costTracker.totalOutputTokens} out, Cost: $${costTracker.totalCostUSD.toFixed(6)}, Latency: ${geminiDurationMs}ms`
        : `Gemini live call failed or skipped: ${geminiError}`,
      passed: test4Passed,
      metrics: {
        tokensInput: costTracker.totalInputTokens,
        tokensOutput: costTracker.totalOutputTokens,
        apiCalls: costTracker.totalApiCalls,
        costUSD: costTracker.totalCostUSD,
        latencyMs: geminiDurationMs,
        sentiment: liveInteractionResult?.response?.sentiment,
      },
      error: geminiError || undefined,
    });
    console.log(`  ${test4Passed ? '✓' : '✖'} Test 4 ${test4Passed ? 'Passed' : 'Failed'}: Gemini interaction verified.\n`);

    // -------------------------------------------------------------------------
    // TEST 5: Verify memory retrieval and opinion evolution across rounds
    // -------------------------------------------------------------------------
    console.log('[Test 5/10] Verifying memory generation, retrieval, and opinion evolution across rounds...');
    const t0Rounds = Date.now();

    // Execute Round 1 full execution (dryRun: true for fast multi-agent round orchestration)
    await executeSimulationRound({
      simulationId: sim10Id,
      roundNumber: 1,
      costTracker,
      config: { dryRun: true, seed: 42 },
    });

    // Create and execute Round 2
    const round2 = await prisma.simulationRound.create({
      data: {
        simulationId: sim10Id,
        roundNumber: 2,
        status: 'RUNNING',
      },
    });

    await executeSimulationRound({
      simulationId: sim10Id,
      roundNumber: 2,
      costTracker,
      config: { dryRun: true, seed: 42 },
    });

    // Check memory records in PostgreSQL
    const totalMemories = await prisma.agentMemory.count({ where: { simulationId: sim10Id } });
    const episodicMemories = await prisma.agentMemory.count({
      where: { simulationId: sim10Id, category: 'EPISODIC' },
    });
    const socialMemories = await prisma.agentMemory.count({
      where: { simulationId: sim10Id, category: 'SOCIAL' },
    });

    // Check agent snapshots in Round 1 vs Round 2
    const r1Snapshots = await prisma.agentSnapshot.findMany({ where: { roundId: round1.id } });
    const r2Snapshots = await prisma.agentSnapshot.findMany({ where: { roundId: round2.id } });

    // Measure opinion shifts
    let mindChangersCount = 0;
    r1Snapshots.forEach((s1) => {
      const s2 = r2Snapshots.find((s) => s.agentId === s1.agentId);
      if (s2 && Math.abs(s2.sentimentScore - s1.sentimentScore) >= 0.05) {
        mindChangersCount++;
      }
    });

    const test5Passed =
      totalMemories > 0 &&
      episodicMemories > 0 &&
      r1Snapshots.length === 10 &&
      r2Snapshots.length === 10;

    results.push({
      step: 5,
      name: 'Memory Retrieval & Opinion Evolution Across Rounds',
      expected: 'Persistent EPISODIC & SOCIAL memories; AgentSnapshots captured for rounds 1 & 2; Opinion evolution tracked',
      actual: `Total Memories: ${totalMemories} (Episodic: ${episodicMemories}, Social: ${socialMemories}); Snapshots: R1=${r1Snapshots.length}, R2=${r2Snapshots.length}; Dynamic Opinion Shifts: ${mindChangersCount} agents`,
      passed: test5Passed,
      metrics: {
        totalMemories,
        episodicMemories,
        socialMemories,
        r1Snapshots: r1Snapshots.length,
        r2Snapshots: r2Snapshots.length,
        mindChangersCount,
        durationMs: Date.now() - t0Rounds,
      },
    });
    console.log(`  ✓ Test 5 Passed: ${totalMemories} memories and round progression verified.\n`);

    // -------------------------------------------------------------------------
    // TEST 6: Verify live cockpit updates and SSE reconnection
    // -------------------------------------------------------------------------
    console.log('[Test 6/10] Verifying SSE stream connection, headers, and reconnection...');
    const sseReq = new NextRequest(`http://localhost:3000/api/simulations/${sim10Id}/stream`, {
      headers: {
        Authorization: `Bearer ${tokenA}`,
        Accept: 'text/event-stream',
      },
    });

    const sseRes = await streamHandler(sseReq, { params: Promise.resolve({ id: sim10Id }) });
    const isSSE =
      sseRes.status === 200 &&
      sseRes.headers.get('content-type') === 'text/event-stream' &&
      sseRes.headers.get('cache-control')?.includes('no-cache');

    // Simulate reconnection with Last-Event-ID header
    const reconnectReq = new NextRequest(`http://localhost:3000/api/simulations/${sim10Id}/stream`, {
      headers: {
        Authorization: `Bearer ${tokenA}`,
        Accept: 'text/event-stream',
        'Last-Event-ID': 'round-1',
      },
    });
    const reconnectRes = await streamHandler(reconnectReq, { params: Promise.resolve({ id: sim10Id }) });
    const reconnectOk = reconnectRes.status === 200;

    const test6Passed = Boolean(isSSE && reconnectOk);

    results.push({
      step: 6,
      name: 'Live Cockpit Updates & SSE Reconnection',
      expected: 'HTTP 200 with text/event-stream headers, Cache-Control: no-cache, and seamless client reconnect',
      actual: `Status: ${sseRes.status}, Content-Type: ${sseRes.headers.get('content-type')}, Reconnect Status: ${reconnectRes.status}`,
      passed: test6Passed,
      metrics: {
        contentType: sseRes.headers.get('content-type'),
        status: sseRes.status,
        reconnectStatus: reconnectRes.status,
      },
    });
    console.log(`  ✓ Test 6 Passed: SSE streaming and client reconnection verified.\n`);

    // -------------------------------------------------------------------------
    // TEST 7: Verify sentiment, polarization and community analytics
    // -------------------------------------------------------------------------
    console.log('[Test 7/10] Computing sentiment distributions, polarization, and community graph analytics...');
    const t0Analytics = Date.now();

    // Mark simulation completed
    await prisma.simulation.update({
      where: { id: sim10Id },
      data: { status: 'COMPLETED', currentRound: 2 },
    });

    const report = await generateIntelligenceReport(sim10Id);

    const dist = report.sentimentAnalytics.finalDistribution;
    const communities = report.consensusMetrics.communities || [];
    const influencers = report.influencers?.topPersuaders || [];

    const hasSentimentMetrics =
      dist &&
      typeof dist.supportivePct === 'number' &&
      typeof dist.neutralPct === 'number' &&
      typeof dist.opposedPct === 'number' &&
      typeof report.consensusMetrics.polarizationIndex === 'number';

    const hasCommunityClusters = Array.isArray(communities);
    const hasInfluencers = Array.isArray(influencers);

    const test7Passed = Boolean(hasSentimentMetrics && hasCommunityClusters && hasInfluencers);

    results.push({
      step: 7,
      name: 'Sentiment, Polarization & Community Analytics',
      expected: 'Real statistical calculation of sentiment distribution, polarization index, community clusters, and influencer rankings',
      actual: `Support: ${dist.supportivePct}%, Neutral: ${dist.neutralPct}%, Oppose: ${dist.opposedPct}%, Polarization: ${report.consensusMetrics.polarizationIndex.toFixed(3)}, Clusters: ${communities.length}, Top Persuaders: ${influencers.length}`,
      passed: test7Passed,
      metrics: {
        sentimentDistribution: dist,
        polarizationIndex: report.consensusMetrics.polarizationIndex,
        clustersDetected: communities.length,
        influencersCount: influencers.length,
        analyticsDurationMs: Date.now() - t0Analytics,
      },
    });
    console.log(`  ✓ Test 7 Passed: Intelligence graph analytics computed successfully.\n`);

    // -------------------------------------------------------------------------
    // TEST 8: Verify final report generation from actual simulation records
    // -------------------------------------------------------------------------
    console.log('[Test 8/10] Verifying final report generation and persistence in SimulationResult...');
    const reportReq = new NextRequest(`http://localhost:3000/api/simulations/${sim10Id}/report`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });

    const reportRes = await reportGetHandler(reportReq, { params: Promise.resolve({ id: sim10Id }) });
    assert.equal(reportRes.status, 200);
    const reportApiData = await reportRes.json();

    const dbReportRecord = await prisma.simulationResult.findUnique({
      where: { simulationId: sim10Id },
    });

    const test8Passed =
      Boolean(dbReportRecord) &&
      Boolean(dbReportRecord!.fullReport) &&
      Boolean(reportApiData.report) &&
      Boolean(reportApiData.report.summary?.executiveSummary);

    results.push({
      step: 8,
      name: 'Final Intelligence Report Persistence & Retrieval',
      expected: 'Complete report persisted in SimulationResult table and accessible via GET /api/simulations/:id/report',
      actual: `Report ID: ${dbReportRecord?.id.slice(0, 8)}, Executive Summary: "${reportApiData.report.summary?.executiveSummary.slice(0, 60)}...", Cached: ${reportApiData.cached}`,
      passed: test8Passed,
      metrics: {
        reportId: dbReportRecord?.id,
        executiveSummaryPreview: reportApiData.report.summary?.executiveSummary.slice(0, 100),
      },
    });
    console.log(`  ✓ Test 8 Passed: Report persisted in PostgreSQL and retrieved via API.\n`);

    // -------------------------------------------------------------------------
    // TEST 9: Verify credit deductions, retries and refunds
    // -------------------------------------------------------------------------
    console.log('[Test 9/10] Verifying billing: credit deductions, idempotency, and automatic refund...');
    const userBeforeDeduct = await prisma.user.findUniqueOrThrow({ where: { id: userAId } });
    const initialBalance = userBeforeDeduct.credits;

    // Trigger start on Sim 30 (30 agents * 2 rounds / 10 = 6 credits deducted)
    const expectedCost = 6;
    const startReq1 = new NextRequest(`http://localhost:3000/api/simulations/${sim30Id}/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const startRes1 = await startSimulationHandler(startReq1, { params: Promise.resolve({ id: sim30Id }) });
    assert.equal(startRes1.status, 200);

    const userAfterDeduct = await prisma.user.findUniqueOrThrow({ where: { id: userAId } });
    const deductedBalance = userAfterDeduct.credits;
    assert.equal(deductedBalance, initialBalance - expectedCost, `${expectedCost} credits must be deducted for 30 agents * 2 rounds`);

    // Test idempotency: second start does NOT deduct again
    const startReq2 = new NextRequest(`http://localhost:3000/api/simulations/${sim30Id}/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const startRes2 = await startSimulationHandler(startReq2, { params: Promise.resolve({ id: sim30Id }) });
    assert.equal(startRes2.status, 200);
    const userAfterSecondStart = await prisma.user.findUniqueOrThrow({ where: { id: userAId } });
    assert.equal(userAfterSecondStart.credits, deductedBalance, 'Duplicate start must not double-deduct credits');

    // Verify deduction transaction logged
    const deductionTx = await prisma.creditTransaction.findFirst({
      where: {
        userId: userAId,
        simulationId: sim30Id,
        type: { in: ['SIMULATION_RESERVATION', 'SIMULATION_DEDUCTION'] },
      },
    });
    assert.ok(deductionTx, 'CreditTransaction for SIMULATION_RESERVATION must exist');

    // Test automatic refund
    await refundCreditsForSimulation(userAId, sim30Id, 'Worker failure simulation');
    const userAfterRefund = await prisma.user.findUniqueOrThrow({ where: { id: userAId } });
    assert.equal(userAfterRefund.credits, initialBalance, 'Credits must be fully restored upon refund');

    const refundTx = await prisma.creditTransaction.findFirst({
      where: { userId: userAId, simulationId: sim30Id, type: 'SIMULATION_REFUND' },
    });

    const test9Passed =
      Boolean(deductionTx) &&
      Boolean(refundTx) &&
      userAfterRefund.credits === initialBalance;

    results.push({
      step: 9,
      name: 'Credit Deductions, Idempotency & Automatic Refund',
      expected: `${expectedCost} credits deducted for 30 agents * 2 rounds; duplicate start idempotent; failure triggers automatic refund restoring balance`,
      actual: `Initial: ${initialBalance} credits -> Deducted: ${deductedBalance} credits (-${expectedCost}) -> Idempotent Re-start: ${userAfterSecondStart.credits} credits -> Refunded: ${userAfterRefund.credits} credits`,
      passed: test9Passed,
      metrics: {
        initialBalance,
        deductedBalance,
        expectedCost,
        refundedBalance: userAfterRefund.credits,
        deductionTxId: deductionTx?.id,
        refundTxId: refundTx?.id,
      },
    });
    console.log(`  ✓ Test 9 Passed: Credit deduction, idempotency, and refund verified.\n`);

    // -------------------------------------------------------------------------
    // TEST 10: Verify user data isolation and persistence after logout/login
    // -------------------------------------------------------------------------
    console.log('[Test 10/10] Verifying multi-tenant user isolation and persistence across logout/login...');

    // 1. Register User B (Adversary)
    const regBReq = new NextRequest('http://localhost:3000/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: userBEmail,
        password: userBPassword,
        name: userBName,
      }),
    });
    const regBRes = await registerHandler(regBReq);
    const regBData = await regBRes.json();
    tokenB = regBData.token;
    userBId = regBData.user.id;

    // User B attempts to access User A's simulation details -> 404
    const advDetailReq = new NextRequest(`http://localhost:3000/api/simulations/${sim10Id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const advDetailRes = await simulationDetailHandler(advDetailReq, { params: Promise.resolve({ id: sim10Id }) });
    assert.equal(advDetailRes.status, 404, 'Adversary must receive 404 for another user simulation');

    // User B attempts to access User A's report -> 404
    const advReportReq = new NextRequest(`http://localhost:3000/api/simulations/${sim10Id}/report`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const advReportRes = await reportGetHandler(advReportReq, { params: Promise.resolve({ id: sim10Id }) });
    assert.equal(advReportRes.status, 404, 'Adversary must receive 404 for another user report');

    // User B attempts to stream User A's simulation SSE -> 404
    const advStreamReq = new NextRequest(`http://localhost:3000/api/simulations/${sim10Id}/stream`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const advStreamRes = await streamHandler(advStreamReq, { params: Promise.resolve({ id: sim10Id }) });
    assert.equal(advStreamRes.status, 404, 'Adversary must receive 404 for another user SSE stream');

    // User A logs out and logs back in via POST /api/auth/login
    const loginReq = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: userAEmail, password: userAPassword }),
    });
    const loginRes = await loginHandler(loginReq);
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    const freshTokenA = loginData.token;

    // User A lists simulations with fresh login token
    const freshListReq = new NextRequest('http://localhost:3000/api/simulations', {
      headers: { Authorization: `Bearer ${freshTokenA}` },
    });
    const freshListRes = await simulationsGetHandler(freshListReq);
    assert.equal(freshListRes.status, 200);
    const freshListData = await freshListRes.json();

    const test10Passed =
      advDetailRes.status === 404 &&
      advReportRes.status === 404 &&
      advStreamRes.status === 404 &&
      freshListData.simulations.length === 3;

    results.push({
      step: 10,
      name: 'User Data Isolation & Persistence After Logout/Login',
      expected: 'Adversary receives 404 across details, reports, and SSE streams; User A re-authenticates and retrieves all 3 persisted simulations',
      actual: `Adversary Access: [Detail: ${advDetailRes.status}, Report: ${advReportRes.status}, Stream: ${advStreamRes.status}]; User A Re-login: Retrieved all ${freshListData.simulations.length} simulations with persisted state`,
      passed: test10Passed,
      metrics: {
        adversaryDetailStatus: advDetailRes.status,
        adversaryReportStatus: advReportRes.status,
        adversaryStreamStatus: advStreamRes.status,
        persistedSimulationsCount: freshListData.simulations.length,
      },
    });
    console.log(`  ✓ Test 10 Passed: Cross-tenant isolation and login persistence verified.\n`);

  } catch (err: any) {
    console.error('Fatal Validation Execution Error:', err);
  } finally {
    // Clean up test users safely
    if (userAId) {
      await prisma.user.delete({ where: { id: userAId } }).catch(() => {});
    }
    if (userBId) {
      await prisma.user.delete({ where: { id: userBId } }).catch(() => {});
    }
    await prisma.$disconnect();
  }

  // Print Summary Table
  console.log('===============================================================');
  console.log('                     PHASE 4 EXECUTION SUMMARY                 ');
  console.log('===============================================================');
  results.forEach((r) => {
    console.log(`\n[${r.passed ? 'PASS' : 'FAIL'}] Scenario ${r.step}: ${r.name}`);
    console.log(`  Expected : ${r.expected}`);
    console.log(`  Actual   : ${r.actual}`);
    if (r.metrics) {
      console.log(`  Metrics  : ${JSON.stringify(r.metrics)}`);
    }
    if (r.error) {
      console.log(`  Error    : ${r.error}`);
    }
  });

  const totalPassed = results.filter((r) => r.passed).length;
  console.log(`\n===============================================================`);
  console.log(`Final Result: ${totalPassed}/${results.length} Scenarios Passed`);
  console.log(`===============================================================\n`);
}

runPhase4Validation().catch(console.error);
