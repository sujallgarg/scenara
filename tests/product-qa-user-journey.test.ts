import { strict as assert } from 'node:assert';
import { describe, it, before, after } from 'node:test';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import { POST as registerHandler } from '../src/app/api/auth/register/route';
import { POST as loginHandler } from '../src/app/api/auth/login/route';
import { GET as meHandler } from '../src/app/api/auth/me/route';
import { POST as simulationsPostHandler, GET as simulationsGetHandler } from '../src/app/api/simulations/route';
import { GET as simulationDetailHandler } from '../src/app/api/simulations/[id]/route';
import { POST as startSimulationHandler } from '../src/app/api/simulations/[id]/start/route';
import { POST as pauseSimulationHandler } from '../src/app/api/simulations/[id]/pause/route';
import { GET as reportGetHandler } from '../src/app/api/simulations/[id]/report/route';
import { GET as streamHandler } from '../src/app/api/simulations/[id]/stream/route';
import { GET as billingGetHandler } from '../src/app/api/billing/route';
import { runSimulationOrchestrator } from '../src/lib/simulation-engine';

describe('Scenara — Phase 2 Product QA & Complete User Journey', () => {
  const testUserEmail = `qa-journey-${Date.now()}@scenara.ai`;
  const testUserPassword = 'SecurePassword123!';
  const testUserName = 'Sujal Product QA';

  let authToken: string;
  let userId: string;
  let simulationId: string;

  // Adversarial User for Cross-User Isolation checks
  let adversaryToken: string;
  let adversaryId: string;

  before(async () => {
    // Create adversary account
    const adv = await prisma.user.create({
      data: {
        email: `adversary-${Date.now()}@scenara.ai`,
        name: 'Adversary User',
        passwordHash: 'dummy',
        credits: 1000,
        plan: 'PRO',
      },
    });
    adversaryId = adv.id;
    const { generateToken } = await import('../src/lib/auth');
    adversaryToken = generateToken({ userId: adv.id, email: adv.email });
  });

  after(async () => {
    if (simulationId) {
      await prisma.simulation.delete({ where: { id: simulationId } }).catch(() => {});
    }
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    if (adversaryId) {
      await prisma.user.delete({ where: { id: adversaryId } }).catch(() => {});
    }
  });

  // STEP 1: Register and Log in
  it('1. Registers new user account with initial 1,000 credit allocation', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testUserEmail,
        password: testUserPassword,
        name: testUserName,
      }),
    });

    const res = await registerHandler(req);
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.ok(data.token);
    assert.equal(data.user.email, testUserEmail);
    assert.equal(data.user.name, testUserName);
    userId = data.user.id;
  });

  it('2. Authenticates through /api/auth/login and receives JWT Bearer token', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testUserEmail,
        password: testUserPassword,
      }),
    });

    const res = await loginHandler(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.token);
    authToken = data.token;
  });

  it('3. GET /api/auth/me returns user profile and verified credits, never exposing secret keys', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/me', {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    const res = await meHandler(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.user.email, testUserEmail);
    assert.equal(data.user.credits, 1000);
    assert.equal(data.user.plan, 'PRO');
    assert.ok(data.user.apiKey); // Programmatic user API key
    // Ensure secrets and hashes are NOT exposed
    assert.equal(data.user.passwordHash, undefined);
  });

  // STEP 2: Dashboard & Simulation Creation
  it('4. POST /api/simulations creates a new simulation with validated parameters', async () => {
    const req = new NextRequest('http://localhost:3000/api/simulations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Subscription Pricing for College Study Assistant',
        scenarioPrompt: 'Evaluate $15/month subscription model for college students with adaptive study scheduling.',
        domain: 'Higher Education & EdTech',
        agentCount: 30,
        totalRounds: 3,
        parameters: {
          volatility: 0.35,
          clusteringCoefficient: 0.6,
          polarizationThreshold: 0.5,
        },
      }),
    });

    const res = await simulationsPostHandler(req);
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.ok(data.simulation);
    assert.equal(data.simulation.status, 'DRAFT');
    assert.equal(data.simulation.agentCount, 30);
    assert.equal(data.simulation.totalRounds, 3);
    simulationId = data.simulation.id;
  });

  // STEP 3: Confirm & Start Simulation -> Credit Deduction Verification
  it('5. POST /api/simulations/:id/start deducts credits atomically and enqueues simulation', async () => {
    const req = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });

    // 30 agents * 3 rounds = 90 / 10 = 9 credits
    const res = await startSimulationHandler(req, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.started, true);
    assert.equal(data.creditCost, 9);
    assert.equal(data.balanceAfter, 991); // 1000 - 9 = 991

    // Verify User record in DB
    const user = await prisma.user.findUnique({ where: { id: userId } });
    assert.equal(user?.credits, 991);

    // Verify Simulation record in DB
    const sim = await prisma.simulation.findUnique({ where: { id: simulationId } });
    assert.equal(sim?.creditsDeducted, true);
    assert.equal(sim?.creditCost, 9);
  });

  it('6. Duplicate start request is idempotent and does NOT double-deduct credits', async () => {
    const req = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });

    const res = await startSimulationHandler(req, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.balanceAfter, 991); // Unchanged!

    const user = await prisma.user.findUnique({ where: { id: userId } });
    assert.equal(user?.credits, 991);
  });

  // STEP 4: Agent & Network Generation and Multi-Round Orchestration
  it('7. Generates actual synthetic agents and sparse social network in PostgreSQL', async () => {
    // Run orchestrator with dryRun=true (deterministic test mode)
    const result = await runSimulationOrchestrator({
      simulationId,
      maxRounds: 3,
      dryRun: true,
      concurrencyLimit: 5,
    });

    assert.equal(result.simulationId, simulationId);
    assert.equal(result.currentRound, 3);
    assert.equal(result.status, 'COMPLETED');

    // Verify agents generated
    const agents = await prisma.agent.findMany({ where: { simulationId } });
    assert.equal(agents.length, 30);

    // Verify each agent has valid psychometrics and baseline sentiment
    for (const a of agents) {
      assert.ok(a.name);
      assert.ok(a.role);
      assert.ok(a.archetype);
      assert.ok(typeof a.baselineSentiment === 'number');
      assert.ok(typeof a.currentSentiment === 'number');
      const psycho = JSON.parse(a.psychometrics);
      assert.ok(typeof psycho.openness === 'number');
    }

    // Verify relationships
    const rels = await prisma.agentRelationship.findMany({ where: { simulationId } });
    assert.ok(rels.length >= 30); // Sparse social graph
  });

  // STEP 5: Live SSE Streaming & State Inspection
  it('8. GET /api/simulations/:id/stream establishes SSE connection and sends status', async () => {
    const req = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}/stream`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    const res = await streamHandler(req, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
  });

  // STEP 6: Pause and Resume Lifecycle
  it('9. POST /api/simulations/:id/pause pauses simulation state cleanly and resumes', async () => {
    // Put simulation into RUNNING state to test pause lifecycle
    await prisma.simulation.update({
      where: { id: simulationId },
      data: { status: 'RUNNING' },
    });

    const pauseReq = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}/pause`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });

    const pauseRes = await pauseSimulationHandler(pauseReq, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(pauseRes.status, 200);
    const pauseData = await pauseRes.json();
    assert.equal(pauseData.paused, true);

    const sim = await prisma.simulation.findUnique({ where: { id: simulationId } });
    assert.equal(sim?.status, 'PAUSED');

    // Test Resume
    const resumeReq = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    const resumeRes = await startSimulationHandler(resumeReq, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(resumeRes.status, 200);

    // Restore to COMPLETED for final reporting step
    await prisma.simulation.update({
      where: { id: simulationId },
      data: { status: 'COMPLETED' },
    });
  });

  // STEP 7: Final Intelligence Report Verification
  it('10. GET /api/simulations/:id/report returns structured analytical report', async () => {
    const req = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}/report`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    const res = await reportGetHandler(req, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.report);
    assert.ok(data.report.summary.executiveSummary);
    assert.ok(Array.isArray(data.report.frictionPoints));
    assert.ok(Array.isArray(data.report.strategicRecommendations));
  });

  // STEP 8: Credit Ledger & Transaction History
  it('11. GET /api/billing returns credit deduction in transaction history', async () => {
    const req = new NextRequest('http://localhost:3000/api/billing', {
      headers: { Authorization: `Bearer ${authToken}` },
    });

    const res = await billingGetHandler(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.billing.credits, 991);
    assert.equal(data.billing.plan, 'PRO');

    const tx = data.billing.transactions.find((t: any) => t.simulationId === simulationId);
    assert.ok(tx);
    assert.equal(tx.amount, -9);
    assert.equal(tx.balanceAfter, 991);
  });

  // STEP 9: Security & Cross-User Data Isolation
  it('12. Adversary user B cannot access user A simulation details (returns 404)', async () => {
    const req = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}`, {
      headers: { Authorization: `Bearer ${adversaryToken}` },
    });

    const res = await simulationDetailHandler(req, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(res.status, 404);
  });

  it('13. Adversary user B cannot access user A simulation report (returns 404)', async () => {
    const req = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}/report`, {
      headers: { Authorization: `Bearer ${adversaryToken}` },
    });

    const res = await reportGetHandler(req, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(res.status, 404);
  });

  it('14. Adversary user B cannot stream user A simulation SSE events (returns 404)', async () => {
    const req = new NextRequest(`http://localhost:3000/api/simulations/${simulationId}/stream`, {
      headers: { Authorization: `Bearer ${adversaryToken}` },
    });

    const res = await streamHandler(req, {
      params: Promise.resolve({ id: simulationId }),
    });
    assert.equal(res.status, 404);
  });
});
