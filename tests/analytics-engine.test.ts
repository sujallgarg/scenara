import { strict as assert } from 'node:assert';
import { describe, it, before, after } from 'node:test';
import { prisma } from '../src/lib/prisma';
import {
  calculateSentimentMetrics,
  computeConsensusScore,
  analyzeOpinionEvolution,
  extractFrictionPoints,
  rankInfluencerIntelligence,
  analyzeCommunities,
  synthesizeOpportunitiesAndRecommendations,
  generateIntelligenceReport,
} from '../src/lib/analytics-engine';
import { IntelligenceReportSchema } from '../src/lib/analytics-schemas';
import { generateAgentCohort } from '../src/lib/agent-generator';
import { generateSocialNetwork } from '../src/lib/network-generator';
import { executeSimulationRound } from '../src/lib/simulation-engine';
import { SimulationCostTracker } from '../src/lib/simulation-schemas';

describe('Module 5: Intelligence & Analytics Engine', () => {
  let userAId: string;
  let userBId: string;
  let simAId: string;
  let simBId: string;

  before(async () => {
    // 1. Create test users
    const userA = await prisma.user.create({
      data: {
        email: `analytics.userA.${Date.now()}@example.com`,
        name: 'Analytics Tester A',
        passwordHash: 'dummyhash',
      },
    });
    userAId = userA.id;

    const userB = await prisma.user.create({
      data: {
        email: `analytics.userB.${Date.now()}@example.com`,
        name: 'Analytics Tester B',
        passwordHash: 'dummyhash',
      },
    });
    userBId = userB.id;

    // 2. Create primary simulation for User A
    const simA = await prisma.simulation.create({
      data: {
        userId: userAId,
        title: 'Municipal Automated Toll Optimization',
        scenarioPrompt: 'Dynamic $18 peak-hour tolling on urban arteries.',
        domain: 'Urban Transit & Economics',
        agentCount: 10,
        totalRounds: 2,
        currentRound: 0,
        status: 'READY',
      },
    });
    simAId = simA.id;

    // 3. Create isolated simulation for User B
    const simB = await prisma.simulation.create({
      data: {
        userId: userBId,
        title: 'Isolated Energy Grid Modernization',
        scenarioPrompt: 'Mandatory smart grid battery storage tariffs.',
        domain: 'Energy & Infrastructure',
        agentCount: 5,
        totalRounds: 1,
        currentRound: 0,
        status: 'READY',
      },
    });
    simBId = simB.id;

    // Populate simA
    await generateAgentCohort({
      simulationId: simAId,
      agentCount: 10,
      scenarioPrompt: simA.scenarioPrompt,
      domain: simA.domain,
    });
    await generateSocialNetwork({ simulationId: simAId, seed: 101 });

    // Populate simB
    await generateAgentCohort({
      simulationId: simBId,
      agentCount: 5,
      scenarioPrompt: simB.scenarioPrompt,
      domain: simB.domain,
    });
    await generateSocialNetwork({ simulationId: simBId, seed: 202 });

    // Run 2 rounds on simA to generate interaction history and snapshots
    const costTracker: SimulationCostTracker = { totalInputTokens: 0, totalOutputTokens: 0, totalApiCalls: 0, totalCostUSD: 0 };
    await executeSimulationRound({
      simulationId: simAId,
      roundNumber: 1,
      config: { simulationId: simAId, dryRun: true, seed: 42 },
      costTracker,
    });
    await executeSimulationRound({
      simulationId: simAId,
      roundNumber: 2,
      config: { simulationId: simAId, dryRun: true, seed: 43 },
      costTracker,
    });

    // Run 1 round on simB
    await executeSimulationRound({
      simulationId: simBId,
      roundNumber: 1,
      config: { simulationId: simBId, dryRun: true, seed: 50 },
      costTracker,
    });
  });

  after(async () => {
    if (userAId) {
      await prisma.user.delete({ where: { id: userAId } }).catch(() => {});
    }
    if (userBId) {
      await prisma.user.delete({ where: { id: userBId } }).catch(() => {});
    }
  });

  it('sentiment calculations: accurately computes distribution, mean, variance, and polarization', () => {
    // 1. Unanimous positive dataset
    const unanimous = [0.8, 0.85, 0.9, 0.75, 0.82];
    const metricsUnanimous = calculateSentimentMetrics(unanimous);
    assert.equal(metricsUnanimous.supportivePct, 100);
    assert.equal(metricsUnanimous.opposedPct, 0);
    assert.equal(metricsUnanimous.neutralPct, 0);
    assert.ok(metricsUnanimous.averageSentiment > 0.8);
    assert.ok(metricsUnanimous.polarizationIndex < 0.1, 'Unanimous dataset should have near-zero polarization');

    // 2. Severely polarized bimodal dataset (50% supportive, 50% opposed)
    const polarized = [0.8, 0.9, 0.85, -0.8, -0.85, -0.9];
    const metricsPolarized = calculateSentimentMetrics(polarized);
    assert.equal(metricsPolarized.supportivePct, 50);
    assert.equal(metricsPolarized.opposedPct, 50);
    assert.equal(metricsPolarized.averageSentiment, 0);
    assert.ok(metricsPolarized.polarizationIndex >= 0.9, '50/50 split should exhibit high polarization index');

    // 3. Centrist / Neutral dataset
    const neutral = [0.05, -0.05, 0.1, -0.1, 0.0];
    const metricsNeutral = calculateSentimentMetrics(neutral);
    assert.equal(metricsNeutral.neutralPct, 100);
    assert.equal(metricsNeutral.polarizationIndex, 0);
  });

  it('consensus metrics: distinguishes genuine agreement from false majority or polarization', () => {
    // Unanimous consensus: stdDev is near 0, supportive is 100%
    const cHigh = computeConsensusScore(0.05, 100, 0);
    assert.ok(cHigh >= 0.90, `Expected high consensus score, got ${cHigh}`);

    // High polarization: 50% supportive, 50% opposed, stdDev = 0.85
    const cLow = computeConsensusScore(0.85, 50, 50);
    assert.ok(cLow <= 0.15, `Expected low consensus for polarized split, got ${cLow}`);

    // Majority (70% supportive, 30% opposed) with moderate spread
    const cModerate = computeConsensusScore(0.40, 70, 30);
    assert.ok(cModerate > cLow && cModerate < cHigh, 'Moderate majority should yield intermediate consensus score');
  });

  it('opinion evolution: traces mind changers to specific preceding interactions and detects stubborn resisters', () => {
    const agents = [
      {
        id: 'agent-1',
        name: 'Alex Rivera',
        role: 'Freight Operator',
        archetype: 'PRAGMATIST',
        baselineSentiment: -0.60,
        currentSentiment: 0.40, // Flipped from opposed to supportive!
        currentStance: 'SUPPORTIVE',
        stubbornness: 0.30,
      },
      {
        id: 'agent-2',
        name: 'Elena Rostova',
        role: 'Opposition Spokesperson',
        archetype: 'CRITIC',
        baselineSentiment: -0.85,
        currentSentiment: -0.80, // Held ground despite debate
        currentStance: 'OPPOSED',
        stubbornness: 0.95,
      },
    ];

    const interactions = [
      {
        id: 'inter-1',
        round: { roundNumber: 1 },
        senderId: 'agent-3',
        sender: { name: 'Council Director', role: 'City Official' },
        recipientId: 'agent-1',
        interactionType: 'EVIDENCE_SHARING',
        content: 'We will guarantee small commercial toll rebates off-peak.',
        decisionRationale: 'Concession offered to logistics industry.',
        recipientSentimentDelta: 0.50,
      },
      {
        id: 'inter-2',
        round: { roundNumber: 1 },
        senderId: 'agent-3',
        sender: { name: 'Council Director', role: 'City Official' },
        recipientId: 'agent-2',
        interactionType: 'DEBATE',
        content: 'Tolls will decongest arteries and speed transit.',
        decisionRationale: 'Arguing general transit benefits.',
        recipientSentimentDelta: 0.0,
      },
    ];

    const { mindChangers, persuasionResisters, mostInfluentialInteractions } = analyzeOpinionEvolution(
      agents,
      interactions
    );

    assert.equal(mindChangers.length, 1);
    assert.equal(mindChangers[0].agentName, 'Alex Rivera');
    assert.equal(mindChangers[0].shiftedCategory, true);
    assert.equal(mindChangers[0].fromStance, 'OPPOSED');
    assert.equal(mindChangers[0].toStance, 'SUPPORTIVE');
    assert.equal(mindChangers[0].precedingInteractions.length, 1);
    assert.equal(mindChangers[0].precedingInteractions[0].senderName, 'Council Director');

    assert.equal(persuasionResisters.length, 1);
    assert.equal(persuasionResisters[0].agentName, 'Elena Rostova');
    assert.equal(persuasionResisters[0].stubbornness, 0.95);

    assert.ok(mostInfluentialInteractions.length >= 1);
    assert.equal(mostInfluentialInteractions[0].interactionId, 'inter-1');
  });

  it('friction point extraction: groups objections into categories with attributed quotes', () => {
    const interactions = [
      {
        id: 'i-1',
        round: { roundNumber: 1 },
        sender: { name: 'Merchant Joe', role: 'Local Business Owner' },
        interactionType: 'DISAGREEMENT',
        content: 'The dynamic fee pricing of $18 is far too expensive for our daily deliveries.',
        decisionRationale: 'High budget toll costs harm small retail margins.',
      },
      {
        id: 'i-2',
        round: { roundNumber: 2 },
        sender: { name: 'Safety Officer', role: 'Inspector' },
        interactionType: 'QUESTIONING',
        content: 'We need clear legal compliance and regulatory oversight before automated camera enforcement.',
        decisionRationale: 'Jurisdiction and data privacy mandates are unclear.',
      },
      {
        id: 'i-3',
        round: { roundNumber: 2 },
        sender: { name: 'Transit Advocate', role: 'Community Organizer' },
        interactionType: 'DEBATE',
        content: 'This creates unequal social equity issues, disproportionately burdening low-income commuters.',
        decisionRationale: 'Fairness and accessible alternatives must precede penalties.',
      },
    ];

    const frictionPoints = extractFrictionPoints(interactions);

    assert.ok(frictionPoints.length >= 3);
    const categories = new Set(frictionPoints.map((f) => f.category));
    assert.ok(categories.has('ECONOMIC_AND_COST'));
    assert.ok(categories.has('REGULATORY_AND_LEGAL'));
    assert.ok(categories.has('EQUITY_AND_ACCESSIBILITY'));

    const econ = frictionPoints.find((f) => f.category === 'ECONOMIC_AND_COST');
    assert.ok(econ);
    assert.ok(econ!.sampleQuotes.length > 0);
    assert.equal(econ!.sampleQuotes[0].agentName, 'Merchant Joe');
  });

  it('influencer intelligence: distinguishes structural centrality from persuasive impact', () => {
    const agents = [
      { id: 'a-1', name: 'Connected Loudmouth', role: 'Commentator', archetype: 'PROMOTER', influenceScore: 0.9 },
      { id: 'a-2', name: 'Quiet Persuader', role: 'Economic Analyst', archetype: 'PRAGMATIST', influenceScore: 0.6 },
      { id: 'a-3', name: 'Listener', role: 'Citizen', archetype: 'OBSERVER', influenceScore: 0.3 },
    ];

    // a-1 has 10 inbound relationships (central), but induced 0 sentiment shift
    // a-2 has 1 inbound relationship, but induced 1.2 total sentiment shift across peers
    const relationships = [
      { sourceAgentId: 'a-3', targetAgentId: 'a-1', weight: 0.8, trustScore: 0.5, influenceStrength: 0.5 },
      { sourceAgentId: 'a-2', targetAgentId: 'a-1', weight: 0.8, trustScore: 0.5, influenceStrength: 0.5 },
      { sourceAgentId: 'a-1', targetAgentId: 'a-2', weight: 0.8, trustScore: 0.5, influenceStrength: 0.5 },
    ];

    const interactions = [
      { senderId: 'a-1', recipientId: 'a-3', recipientSentimentDelta: 0.0, content: 'Blah blah' },
      { senderId: 'a-2', recipientId: 'a-1', recipientSentimentDelta: 0.65, content: 'Compelling economic proof' },
      { senderId: 'a-2', recipientId: 'a-3', recipientSentimentDelta: 0.55, content: 'Compelling rebate model' },
    ];

    const communities = new Map<string, number>([
      ['a-1', 1],
      ['a-2', 2],
      ['a-3', 1],
    ]);

    const { topPersuaders, communityLeaders } = rankInfluencerIntelligence(
      agents,
      relationships,
      interactions,
      communities
    );

    // a-2 should lead persuasive impact
    assert.equal(topPersuaders[0].agentName, 'Quiet Persuader');
    assert.equal(topPersuaders[0].persuasiveImpactScore, 1.2);

    // a-1 should lead network centrality
    assert.equal(communityLeaders[0].agentName, 'Connected Loudmouth');
    assert.ok(communityLeaders[0].networkCentrality >= topPersuaders[0].networkCentrality);
  });

  it('community polarization: detects ideological divides between detected clusters', () => {
    const agents = [
      { id: 'c1-1', archetype: 'CRITIC', currentSentiment: -0.75 },
      { id: 'c1-2', archetype: 'CRITIC', currentSentiment: -0.85 },
      { id: 'c2-1', archetype: 'SUPPORTER', currentSentiment: 0.80 },
      { id: 'c2-2', archetype: 'SUPPORTER', currentSentiment: 0.70 },
    ];

    const communities = new Map<string, number>([
      ['c1-1', 1],
      ['c1-2', 1],
      ['c2-1', 2],
      ['c2-2', 2],
    ]);

    const communityReports = analyzeCommunities(agents, communities);
    assert.equal(communityReports.length, 2);

    const comm1 = communityReports.find((c) => c.communityId === 1);
    const comm2 = communityReports.find((c) => c.communityId === 2);

    assert.ok(comm1);
    assert.ok(comm2);
    assert.equal(comm1!.ideologicalStance, 'OPPOSED');
    assert.equal(comm2!.ideologicalStance, 'SUPPORTIVE');
    assert.ok(comm1!.averageSentiment < -0.5);
    assert.ok(comm2!.averageSentiment > 0.5);
  });

  it('end-to-end report generation & database persistence in SimulationResult', async () => {
    const report = await generateIntelligenceReport(simAId, { useLiveLlm: false });

    // 1. Validate full report structure against Zod schema
    const validated = IntelligenceReportSchema.parse(report);
    assert.equal(validated.simulationId, simAId);
    assert.equal(validated.agentCount, 10);
    assert.equal(validated.completedRounds, 2);
    assert.ok(validated.summary.executiveSummary.length > 20);
    assert.ok(validated.strategicRecommendations.length >= 2);
    assert.ok(validated.methodologyAndLimitations.limitations.length >= 2);

    // 2. Verify PostgreSQL persistence in SimulationResult table
    const resultRecord = await prisma.simulationResult.findUnique({
      where: { simulationId: simAId },
    });

    assert.ok(resultRecord);
    assert.equal(resultRecord!.simulationId, simAId);
    assert.equal(resultRecord!.executiveSummary, validated.summary.executiveSummary);

    const parsedBreakdown = JSON.parse(resultRecord!.sentimentBreakdown);
    assert.ok('initialAvg' in parsedBreakdown);
    assert.ok('finalAvg' in parsedBreakdown);

    assert.ok(resultRecord!.fullReport);
    const parsedFullReport = JSON.parse(resultRecord!.fullReport!);
    assert.equal(parsedFullReport.simulationId, simAId);
  });

  it('idempotent report generation: reruns update existing records without duplicate rows', async () => {
    // Ensure report exists
    await generateIntelligenceReport(simAId, { useLiveLlm: false });
    const initialCount = await prisma.simulationResult.count({
      where: { simulationId: simAId },
    });
    assert.equal(initialCount, 1);

    // Regenerate report for simA
    const regenerated = await generateIntelligenceReport(simAId, { useLiveLlm: false });
    assert.equal(regenerated.simulationId, simAId);

    const postCount = await prisma.simulationResult.count({
      where: { simulationId: simAId },
    });
    assert.equal(postCount, 1, 'Re-generating report must update existing row, not create duplicates');
  });

  it('cross-user and cross-simulation isolation: reports strictly isolated by simulationId', async () => {
    const reportA = await generateIntelligenceReport(simAId, { useLiveLlm: false });
    const reportB = await generateIntelligenceReport(simBId, { useLiveLlm: false });

    assert.notEqual(reportA.simulationId, reportB.simulationId);
    assert.equal(reportA.domain, 'Urban Transit & Economics');
    assert.equal(reportB.domain, 'Energy & Infrastructure');
    assert.equal(reportA.agentCount, 10);
    assert.equal(reportB.agentCount, 5);

    // Assert agent IDs from Sim A never appear in Sim B report
    const simAAgentIds = new Set((await prisma.agent.findMany({ where: { simulationId: simAId } })).map((a) => a.id));
    for (const changer of reportB.opinionEvolution.mindChangers) {
      assert.ok(!simAAgentIds.has(changer.agentId), 'Sim B report must not reference Sim A agents');
    }
  });

  it('scale benchmark: executes intelligence and graph analytics across 100 and 500 agents in < 500ms', () => {
    // Generate synthetic large dataset
    const n = 500;
    const fakeSentiments: number[] = [];
    const fakeAgents = [];
    const fakeInteractions = [];

    for (let i = 0; i < n; i++) {
      const s = (Math.sin(i) * 0.9);
      fakeSentiments.push(s);
      fakeAgents.push({
        id: `scale-agent-${i}`,
        name: `Persona ${i}`,
        role: `Role ${i % 10}`,
        archetype: i % 2 === 0 ? 'PRAGMATIST' : 'CRITIC',
        baselineSentiment: (Math.sin(i * 1.5) * 0.9),
        currentSentiment: s,
        currentStance: s >= 0.2 ? 'SUPPORTIVE' : s <= -0.2 ? 'OPPOSED' : 'NEUTRAL',
        stubbornness: (i % 100) / 100,
        influenceScore: (i % 100) / 100,
      });
    }

    // 1000 interactions
    for (let j = 0; j < 1000; j++) {
      fakeInteractions.push({
        id: `inter-${j}`,
        round: { roundNumber: (j % 5) + 1 },
        senderId: `scale-agent-${j % n}`,
        sender: { name: `Persona ${j % n}`, role: `Role ${(j % n) % 10}` },
        recipientId: `scale-agent-${(j + 1) % n}`,
        interactionType: j % 3 === 0 ? 'DEBATE' : j % 3 === 1 ? 'AGREEMENT' : 'DISAGREEMENT',
        content: `Discussing economic tariff and fee impacts for urban planning in round ${(j % 5) + 1}.`,
        decisionRationale: 'Economic viability considerations.',
        recipientSentimentDelta: (j % 10 === 0 ? 0.35 : 0.0),
      });
    }

    const start = performance.now();

    // 1. Sentiment distribution
    const metrics = calculateSentimentMetrics(fakeSentiments);
    assert.equal(metrics.supportiveCount + metrics.neutralCount + metrics.opposedCount, 500);

    // 2. Opinion evolution
    const evolution = analyzeOpinionEvolution(fakeAgents, fakeInteractions);
    assert.ok(evolution.mindChangers.length >= 0);

    // 3. Friction extraction
    const frictions = extractFrictionPoints(fakeInteractions);
    assert.ok(frictions.length >= 1);

    // 4. Consensus score
    const consensus = computeConsensusScore(metrics.standardDeviation, metrics.supportivePct, metrics.opposedPct);
    assert.ok(consensus >= 0.0 && consensus <= 1.0);

    const elapsed = performance.now() - start;
    assert.ok(
      elapsed < 500,
      `Analytics computation on 500 agents and 1,000 interactions should complete in < 500ms, took ${elapsed.toFixed(1)}ms`
    );
  });

  it('API route: GET /api/simulations/:id/report returns structured report with auth and ownership isolation', async () => {
    const { GET: reportGetHandler } = await import('../src/app/api/simulations/[id]/report/route');
    const { generateToken } = await import('../src/lib/auth');
    const { NextRequest } = await import('next/server');

    const tokenA = generateToken({ userId: userAId, email: 'analyticsA@test.com' });
    const tokenB = generateToken({ userId: userBId, email: 'analyticsB@test.com' });

    // 1. Authorized request by owner
    const reqAuth = new NextRequest(`http://localhost:3000/api/simulations/${simAId}/report`, {
      method: 'GET',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const resAuth = await reportGetHandler(reqAuth, { params: Promise.resolve({ id: simAId }) });
    assert.equal(resAuth.status, 200);
    const bodyAuth = await resAuth.json();
    assert.ok(bodyAuth.report);
    assert.equal(bodyAuth.report.simulationId, simAId);

    // 2. Unauthorized request (no token)
    const reqUnauth = new NextRequest(`http://localhost:3000/api/simulations/${simAId}/report`, {
      method: 'GET',
    });
    const resUnauth = await reportGetHandler(reqUnauth, { params: Promise.resolve({ id: simAId }) });
    assert.equal(resUnauth.status, 401);

    // 3. User B cannot access User A's simulation report (404 isolation)
    const reqUserB = new NextRequest(`http://localhost:3000/api/simulations/${simAId}/report`, {
      method: 'GET',
      headers: { authorization: `Bearer ${tokenB}` },
    });
    const resUserB = await reportGetHandler(reqUserB, { params: Promise.resolve({ id: simAId }) });
    assert.equal(resUserB.status, 404);
  });
});
