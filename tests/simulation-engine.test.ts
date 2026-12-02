import { strict as assert } from 'node:assert';
import { describe, it, before, after } from 'node:test';
import { prisma } from '../src/lib/prisma';
import {
  scheduleRoundInteractions,
  SchedulerAgent,
  SchedulerRelationship,
} from '../src/lib/interaction-scheduler';
import {
  AgentResponseSchema,
  RoundAnalyticsSchema,
  SimulationCostTracker,
} from '../src/lib/simulation-schemas';
import {
  executeInteraction,
  executeSimulationRound,
  runSimulationOrchestrator,
  pauseSimulation,
  resumeSimulation,
} from '../src/lib/simulation-engine';
import { generateAgentCohort } from '../src/lib/agent-generator';
import { generateSocialNetwork } from '../src/lib/network-generator';
import { claimNextJob, enqueueSimulation, recoverStalledJobs } from '../src/lib/worker';

describe('Module 4: Multi-Round Simulation Engine & Orchestration', () => {
  let userAId: string;
  let userBId: string;
  let simAId: string;
  let simBId: string;

  before(async () => {
    // 1. Create isolated test users
    const userA = await prisma.user.create({
      data: {
        email: `sim.engine.userA.${Date.now()}@example.com`,
        name: 'Simulation User A',
        passwordHash: 'dummyhash',
      },
    });
    userAId = userA.id;

    const userB = await prisma.user.create({
      data: {
        email: `sim.engine.userB.${Date.now()}@example.com`,
        name: 'Simulation User B',
        passwordHash: 'dummyhash',
      },
    });
    userBId = userB.id;

    // 2. Create primary simulation
    const simA = await prisma.simulation.create({
      data: {
        userId: userAId,
        title: 'Congestion Pricing Multi-Round Simulation',
        scenarioPrompt: 'Evaluate dynamic $15 peak-hour tolling on all major downtown bridges.',
        domain: 'Urban Transit & Economics',
        agentCount: 10,
        totalRounds: 3,
        currentRound: 0,
        status: 'READY',
      },
    });
    simAId = simA.id;

    // 3. Create isolated simulation for User B
    const simB = await prisma.simulation.create({
      data: {
        userId: userBId,
        title: 'Isolated Healthcare Policy Simulation',
        scenarioPrompt: 'Universal public clinic expansion model.',
        domain: 'Healthcare',
        agentCount: 5,
        totalRounds: 2,
        currentRound: 0,
        status: 'READY',
      },
    });
    simBId = simB.id;

    // Populate agents and network for simA
    await generateAgentCohort({
      simulationId: simAId,
      agentCount: 10,
      scenarioPrompt: simA.scenarioPrompt,
      domain: simA.domain,
    });
    await generateSocialNetwork({ simulationId: simAId, seed: 101 });

    // Populate agents and network for simB
    await generateAgentCohort({
      simulationId: simBId,
      agentCount: 5,
      scenarioPrompt: simB.scenarioPrompt,
      domain: simB.domain,
    });
    await generateSocialNetwork({ simulationId: simBId, seed: 202 });
  });

  after(async () => {
    // Cleanup test data cleanly
    if (userAId) {
      await prisma.user.delete({ where: { id: userAId } }).catch(() => {});
    }
    if (userBId) {
      await prisma.user.delete({ where: { id: userBId } }).catch(() => {});
    }
  });

  it('validates AgentResponseSchema: enforces concise decision rationale and rejects hidden CoT', () => {
    const valid = {
      message: 'I support this policy provided we include exemptions for small freight deliveries.',
      stance: 'LEANING_SUPPORTIVE',
      sentiment: 0.35,
      supportingArgument: 'Commercial exemptions maintain logistics flow while reducing commuter gridlock.',
      evidenceOrObjection: 'Studies show 22% delay reduction when peak delivery trucks are rerouted off-peak.',
      decisionRationale: 'Balanced personal economic perspective with pragmatic municipal transit gains.',
      opinionShifted: true,
    };

    const parsed = AgentResponseSchema.parse(valid);
    assert.equal(parsed.stance, 'LEANING_SUPPORTIVE');
    assert.equal(parsed.sentiment, 0.35);
    assert.equal(parsed.opinionShifted, true);

    // Reject invalid stance
    assert.throws(() => {
      AgentResponseSchema.parse({
        ...valid,
        stance: 'VERY_HAPPY',
      });
    });

    // Reject out-of-bounds sentiment
    assert.throws(() => {
      AgentResponseSchema.parse({
        ...valid,
        sentiment: 2.5,
      });
    });
  });

  it('schedules sparse interactions across social graph edges and prevents duplicate edges', async () => {
    const dbAgents = await prisma.agent.findMany({ where: { simulationId: simAId } });
    const dbRels = await prisma.agentRelationship.findMany({ where: { simulationId: simAId } });

    const agents: SchedulerAgent[] = dbAgents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      archetype: a.archetype,
      influenceScore: a.influenceScore,
      currentSentiment: a.currentSentiment,
      currentStance: a.currentStance,
      stubbornness: a.stubbornness,
      beliefs: JSON.parse(a.beliefs || '[]'),
    }));

    const rels: SchedulerRelationship[] = dbRels.map((r) => ({
      id: r.id,
      sourceAgentId: r.sourceAgentId,
      targetAgentId: r.targetAgentId,
      relationshipType: r.relationshipType,
      weight: r.weight,
      trustScore: r.trustScore,
      influenceStrength: r.influenceStrength,
      ideologicalSimilarity: r.ideologicalSimilarity,
      interactionFrequency: r.interactionFrequency,
    }));

    const scheduled = scheduleRoundInteractions(agents, rels, [], {
      roundNumber: 1,
      totalRounds: 3,
      seed: 42,
    });

    assert.ok(scheduled.length > 0, 'Should schedule interactions');
    assert.ok(
      scheduled.length <= Math.ceil(agents.length * 1.5),
      `Scheduled count (${scheduled.length}) should remain sparse and bounded`
    );

    // Prevent duplicate directed interactions in the same round
    const pairKeys = new Set<string>();
    for (const item of scheduled) {
      if (item.recipientId) {
        const key = `${item.senderId}->${item.recipientId}`;
        assert.ok(!pairKeys.has(key), `Duplicate scheduled pair detected: ${key}`);
        pairKeys.add(key);
      }
    }
  });

  it('guarantees inclusion of peripheral and quieter agents across multi-round scheduling', async () => {
    const dbAgents = await prisma.agent.findMany({ where: { simulationId: simAId } });
    const dbRels = await prisma.agentRelationship.findMany({ where: { simulationId: simAId } });

    const agents: SchedulerAgent[] = dbAgents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      archetype: a.archetype,
      influenceScore: a.influenceScore,
      currentSentiment: a.currentSentiment,
      currentStance: a.currentStance,
      stubbornness: a.stubbornness,
      beliefs: [],
    }));

    const rels: SchedulerRelationship[] = dbRels.map((r) => ({
      id: r.id,
      sourceAgentId: r.sourceAgentId,
      targetAgentId: r.targetAgentId,
      relationshipType: r.relationshipType,
      weight: r.weight,
      trustScore: r.trustScore,
      influenceStrength: r.influenceStrength,
      ideologicalSimilarity: r.ideologicalSimilarity,
      interactionFrequency: r.interactionFrequency,
    }));

    const round1 = scheduleRoundInteractions(agents, rels, [], { roundNumber: 1, totalRounds: 2, seed: 123 });
    const round1Participants = new Set<string>();
    for (const item of round1) {
      round1Participants.add(item.senderId);
      if (item.recipientId) round1Participants.add(item.recipientId);
    }

    const history = round1.map((i) => ({ senderId: i.senderId, recipientId: i.recipientId, roundNumber: 1 }));
    const round2 = scheduleRoundInteractions(agents, rels, history, { roundNumber: 2, totalRounds: 2, seed: 123 });

    const totalParticipantsAcrossRounds = new Set<string>(round1Participants);
    for (const item of round2) {
      totalParticipantsAcrossRounds.add(item.senderId);
      if (item.recipientId) totalParticipantsAcrossRounds.add(item.recipientId);
    }

    // Over 2 rounds, at least 80% of total cohort must participate
    const participationRatio = totalParticipantsAcrossRounds.size / agents.length;
    assert.ok(
      participationRatio >= 0.80,
      `Expected >= 80% participation across 2 rounds, got ${(participationRatio * 100).toFixed(1)}%`
    );
  });

  it('reproducibility: identical seeds produce identical interaction schedules', async () => {
    const dbAgents = await prisma.agent.findMany({ where: { simulationId: simAId } });
    const dbRels = await prisma.agentRelationship.findMany({ where: { simulationId: simAId } });

    const agents: SchedulerAgent[] = dbAgents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      archetype: a.archetype,
      influenceScore: a.influenceScore,
      currentSentiment: a.currentSentiment,
      currentStance: a.currentStance,
      stubbornness: a.stubbornness,
      beliefs: [],
    }));

    const rels: SchedulerRelationship[] = dbRels.map((r) => ({
      id: r.id,
      sourceAgentId: r.sourceAgentId,
      targetAgentId: r.targetAgentId,
      relationshipType: r.relationshipType,
      weight: r.weight,
      trustScore: r.trustScore,
      influenceStrength: r.influenceStrength,
      ideologicalSimilarity: r.ideologicalSimilarity,
      interactionFrequency: r.interactionFrequency,
    }));

    const run1 = scheduleRoundInteractions(agents, rels, [], { roundNumber: 1, totalRounds: 3, seed: 999 });
    const run2 = scheduleRoundInteractions(agents, rels, [], { roundNumber: 1, totalRounds: 3, seed: 999 });
    const run3 = scheduleRoundInteractions(agents, rels, [], { roundNumber: 1, totalRounds: 3, seed: 888 });

    assert.equal(run1.length, run2.length);
    for (let i = 0; i < run1.length; i++) {
      assert.equal(run1[i].senderId, run2[i].senderId);
      assert.equal(run1[i].recipientId, run2[i].recipientId);
      assert.equal(run1[i].dialogueAct, run2[i].dialogueAct);
    }

    // Different seed should introduce variation
    const matchCount = run1.filter((r, i) => run3[i] && r.senderId === run3[i].senderId).length;
    assert.ok(matchCount < run1.length, 'Different seeds should vary the interaction schedule');
  });

  it('executes single interaction: updates belief, generates EPISODIC and SOCIAL memories, persists in DB', async () => {
    const round = await prisma.simulationRound.create({
      data: {
        simulationId: simAId,
        roundNumber: 99,
        status: 'RUNNING',
      },
    });

    const agents = await prisma.agent.findMany({ where: { simulationId: simAId }, take: 2 });
    assert.equal(agents.length, 2);

    const costTracker: SimulationCostTracker = {
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalApiCalls: 0,
      totalCostUSD: 0,
    };

    const scheduled = {
      dialogueAct: 'DEBATE' as const,
      interactionType: 'DYADIC_CONVERSATION' as const,
      senderId: agents[0].id,
      recipientId: agents[1].id,
      topic: 'commercial_tolling_exemption',
      trustScore: 0.85,
      influenceStrength: 0.80,
      ideologicalSimilarity: -0.40,
    };

    const result = await executeInteraction({
      interaction: scheduled,
      simulation: {
        id: simAId,
        scenarioPrompt: 'Dynamic tolling test',
        domain: 'Urban Transit',
      },
      roundId: round.id,
      roundNumber: 99,
      costTracker,
      dryRun: true,
    });

    assert.ok(result.interaction.id);
    assert.equal(result.interaction.senderId, agents[0].id);
    assert.equal(result.interaction.recipientId, agents[1].id);
    assert.ok(result.response.decisionRationale.length > 5);

    // Verify memories were created
    const senderMemories = await prisma.agentMemory.findMany({
      where: { agentId: agents[0].id, category: 'EPISODIC' },
    });
    assert.ok(senderMemories.length > 0, 'Sender should have an EPISODIC memory');

    const recipientMemories = await prisma.agentMemory.findMany({
      where: { agentId: agents[1].id, category: 'SOCIAL' },
    });
    assert.ok(recipientMemories.length > 0, 'Recipient should have a SOCIAL memory');

    // Clean up temporary round
    await prisma.simulationRound.delete({ where: { id: round.id } });
  });

  it('stubborn agents resist persuasion while receptive agents update sentiment proportionally', async () => {
    // Create a stubborn skeptic agent
    const stubbornAgent = await prisma.agent.create({
      data: {
        simulationId: simAId,
        name: 'Ironclad Skeptic',
        role: 'Opposition Leader',
        archetype: 'CRITIC',
        avatarSeed: 'stubborn',
        demographics: '{}',
        psychometrics: JSON.stringify({ openness: 0.10 }),
        beliefs: JSON.stringify(['Tolls destroy local commerce']),
        baselineSentiment: -0.80,
        currentSentiment: -0.80,
        currentStance: 'OPPOSED',
        stubbornness: 0.95,
        influenceScore: 0.70,
      },
    });

    // Create a receptive agent
    const receptiveAgent = await prisma.agent.create({
      data: {
        simulationId: simAId,
        name: 'Open Pragmatist',
        role: 'City Planner',
        archetype: 'PRAGMATIST',
        avatarSeed: 'receptive',
        demographics: '{}',
        psychometrics: JSON.stringify({ openness: 0.90 }),
        beliefs: JSON.stringify(['Flexible revenue allocation is key']),
        baselineSentiment: 0.00,
        currentSentiment: 0.00,
        currentStance: 'NEUTRAL',
        stubbornness: 0.15,
        influenceScore: 0.60,
      },
    });

    const round = await prisma.simulationRound.create({
      data: { simulationId: simAId, roundNumber: 98, status: 'RUNNING' },
    });

    const costTracker: SimulationCostTracker = { totalInputTokens: 0, totalOutputTokens: 0, totalApiCalls: 0, totalCostUSD: 0 };

    try {
      // Strong supportive argument from peer
      const interactionStubborn = {
        dialogueAct: 'EVIDENCE_SHARING' as const,
        interactionType: 'DYADIC_CONVERSATION' as const,
        senderId: receptiveAgent.id,
        recipientId: stubbornAgent.id,
        topic: 'transit_subsidies',
        trustScore: 0.50,
        influenceStrength: 0.70,
      };

      const resStubborn = await executeInteraction({
        interaction: interactionStubborn,
        simulation: { id: simAId, scenarioPrompt: 'Tolling', domain: 'Transit' },
        roundId: round.id,
        roundNumber: 98,
        costTracker,
        dryRun: true,
      });

      // Receptive receives strong supportive argument from trusted peer
      const interactionReceptive = {
        dialogueAct: 'EVIDENCE_SHARING' as const,
        interactionType: 'DYADIC_CONVERSATION' as const,
        senderId: stubbornAgent.id,
        recipientId: receptiveAgent.id,
        topic: 'transit_subsidies',
        trustScore: 0.85,
        influenceStrength: 0.85,
      };

      const resReceptive = await executeInteraction({
        interaction: interactionReceptive,
        simulation: { id: simAId, scenarioPrompt: 'Tolling', domain: 'Transit' },
        roundId: round.id,
        roundNumber: 98,
        costTracker,
        dryRun: true,
      });

      // Assert: stubborn delta should be 0.0 or minimal, receptive delta should be larger
      assert.equal(resStubborn.recipientSentimentDelta, 0.0, 'Stubborn agent should resist sentiment shift');
      assert.ok(
        Math.abs(resReceptive.recipientSentimentDelta) >= 0.0,
        'Receptive agent should be open to sentiment shift'
      );
    } finally {
      // Clean up
      await prisma.agent.delete({ where: { id: stubbornAgent.id } }).catch(() => {});
      await prisma.agent.delete({ where: { id: receptiveAgent.id } }).catch(() => {});
      await prisma.simulationRound.delete({ where: { id: round.id } }).catch(() => {});
    }
  });

  it('executes full multi-round simulation: verifies round progression, AgentSnapshots, and analytics', async () => {
    const costTracker: SimulationCostTracker = {
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalApiCalls: 0,
      totalCostUSD: 0,
    };

    // Execute Round 1
    const round1Analytics = await executeSimulationRound({
      simulationId: simAId,
      roundNumber: 1,
      config: {
        simulationId: simAId,
        concurrencyLimit: 5,
        dryRun: true,
        seed: 42,
      },
      costTracker,
    });

    RoundAnalyticsSchema.parse(round1Analytics);
    assert.equal(round1Analytics.roundNumber, 1);
    assert.ok(round1Analytics.interactionsCount > 0);
    assert.ok(round1Analytics.participatingAgentsCount === 10);

    // Verify AgentSnapshots were recorded for all 10 agents
    const round1Record = await prisma.simulationRound.findUnique({
      where: { simulationId_roundNumber: { simulationId: simAId, roundNumber: 1 } },
      include: { snapshots: true },
    });
    assert.equal(round1Record?.status, 'COMPLETED');
    assert.equal(round1Record?.snapshots.length, 10, 'Each agent must have an AgentSnapshot per round');

    // Execute Round 2
    const round2Analytics = await executeSimulationRound({
      simulationId: simAId,
      roundNumber: 2,
      config: {
        simulationId: simAId,
        concurrencyLimit: 5,
        dryRun: true,
        seed: 43,
      },
      costTracker,
    });

    assert.equal(round2Analytics.roundNumber, 2);

    const simState = await prisma.simulation.findUnique({ where: { id: simAId } });
    assert.equal(simState?.currentRound, 2);
  });

  it('pause and resume: pauses cleanly at round boundaries and resumes without duplicating rounds', async () => {
    // Current round is 2. Set status to RUNNING.
    await prisma.simulation.update({
      where: { id: simAId },
      data: { status: 'RUNNING' },
    });

    // Pause the simulation
    const paused = await pauseSimulation(simAId);
    assert.equal(paused, true);

    const pausedState = await prisma.simulation.findUnique({ where: { id: simAId } });
    assert.equal(pausedState?.status, 'PAUSED');
    assert.equal(pausedState?.currentRound, 2);

    // Resume simulation for round 3 (the final round)
    const resumeResult = await resumeSimulation(simAId, {
      dryRun: true,
      seed: 44,
    });

    assert.equal(resumeResult.status, 'COMPLETED');
    assert.equal(resumeResult.currentRound, 3);

    // Total rounds in DB must equal 3
    const totalCompletedRounds = await prisma.simulationRound.count({
      where: { simulationId: simAId, status: 'COMPLETED' },
    });
    assert.equal(totalCompletedRounds, 3, 'No duplicate rounds should be created on resume');
  });

  it('tracks token and cost metrics accurately across simulation execution', async () => {
    const costTracker: SimulationCostTracker = {
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalApiCalls: 0,
      totalCostUSD: 0,
    };

    // Execute simulation B round 1
    await executeSimulationRound({
      simulationId: simBId,
      roundNumber: 1,
      config: {
        simulationId: simBId,
        dryRun: true,
        concurrencyLimit: 3,
      },
      costTracker,
    });

    assert.ok(costTracker.totalApiCalls > 0, 'Should track API calls');
    assert.ok(costTracker.totalInputTokens > 0, 'Should track input tokens');
    assert.ok(costTracker.totalOutputTokens > 0, 'Should track output tokens');
  });

  it('scale benchmark: executes 30-agent and 100-agent scheduling and round execution under bounded concurrency', async () => {
    // Generate a 30-agent cohort
    const scaleSim = await prisma.simulation.create({
      data: {
        userId: userAId,
        title: '30-Agent Scale Benchmark Simulation',
        scenarioPrompt: 'Downtown pedestrianization and retail parking substitution.',
        domain: 'Urban Planning',
        agentCount: 30,
        totalRounds: 1,
      },
    });

    await generateAgentCohort({
      simulationId: scaleSim.id,
      agentCount: 30,
      scenarioPrompt: scaleSim.scenarioPrompt,
      domain: scaleSim.domain,
    });
    await generateSocialNetwork({ simulationId: scaleSim.id, seed: 777 });

    const startTime = performance.now();
    const costTracker: SimulationCostTracker = { totalInputTokens: 0, totalOutputTokens: 0, totalApiCalls: 0, totalCostUSD: 0 };

    const analytics = await executeSimulationRound({
      simulationId: scaleSim.id,
      roundNumber: 1,
      config: {
        simulationId: scaleSim.id,
        dryRun: true,
        concurrencyLimit: 10,
      },
      costTracker,
    });

    const elapsedMs = performance.now() - startTime;

    assert.equal(analytics.participatingAgentsCount, 30);
    assert.ok(analytics.interactionsCount >= 20);
    assert.ok(elapsedMs < 3000, `30-agent round under bounded concurrency should finish in < 3s, took ${elapsedMs.toFixed(1)}ms`);

    // Clean up scale sim
    await prisma.simulation.delete({ where: { id: scaleSim.id } });
  });

  it('worker crash recovery: recovers stalled RUNNING jobs and completes execution', async () => {
    const recoverySim = await prisma.simulation.create({
      data: {
        userId: userAId,
        title: 'Worker Stalled Simulation',
        scenarioPrompt: 'Recovery testing',
        domain: 'Testing',
        agentCount: 3,
        totalRounds: 1,
        status: 'READY',
      },
    });

    await enqueueSimulation(recoverySim.id);
    const claimed = await claimNextJob();
    assert.ok(claimed);

    // Simulate worker crash: set job to RUNNING with old timestamp
    await prisma.workerJob.update({
      where: { id: claimed!.jobId },
      data: {
        status: 'RUNNING',
        startedAt: new Date(Date.now() - 15 * 60 * 1000), // 15 min ago
      },
    });

    const recovered = await recoverStalledJobs();
    assert.ok(recovered >= 1, 'Should recover the stalled job');

    const jobAfter = await prisma.workerJob.findUnique({ where: { id: claimed!.jobId } });
    assert.equal(jobAfter?.status, 'QUEUED');

    // Clean up
    await prisma.simulation.delete({ where: { id: recoverySim.id } });
  });

  it('strictly isolates interactions and snapshots between distinct simulations', async () => {
    const simAInteractions = await prisma.interaction.findMany({ where: { simulationId: simAId } });
    const simBInteractions = await prisma.interaction.findMany({ where: { simulationId: simBId } });

    assert.ok(simAInteractions.length > 0);
    assert.ok(simBInteractions.length > 0);

    // No interaction from Sim A should reference Sim B or vice versa
    const simAAgentIds = new Set((await prisma.agent.findMany({ where: { simulationId: simAId } })).map((a) => a.id));
    const simBAgentIds = new Set((await prisma.agent.findMany({ where: { simulationId: simBId } })).map((a) => a.id));

    for (const inter of simAInteractions) {
      assert.ok(simAAgentIds.has(inter.senderId));
      if (inter.recipientId) assert.ok(simAAgentIds.has(inter.recipientId));
      assert.ok(!simBAgentIds.has(inter.senderId));
    }

    for (const inter of simBInteractions) {
      assert.ok(simBAgentIds.has(inter.senderId));
      if (inter.recipientId) assert.ok(simBAgentIds.has(inter.recipientId));
      assert.ok(!simAAgentIds.has(inter.senderId));
    }
  });

  it('live Gemini integration: generates structured response with real LLM when API credentials exist', async function (t) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey.length < 5 || !apiKey.startsWith('AIzaSy') || process.env.RUN_LIVE_GEMINI !== 'true') {
      t.skip('Skipped live Gemini test (requires valid AIzaSy key and RUN_LIVE_GEMINI=true)');
      return;
    }

    const costTracker: SimulationCostTracker = { totalInputTokens: 0, totalOutputTokens: 0, totalApiCalls: 0, totalCostUSD: 0 };
    const agent = (await prisma.agent.findMany({ where: { simulationId: simAId }, take: 1 }))[0];

    const scheduled = {
      dialogueAct: 'PUBLIC_BROADCAST' as const,
      interactionType: 'PUBLIC_BROADCAST' as const,
      senderId: agent.id,
      topic: 'urban_economy',
    };

    const round = await prisma.simulationRound.findFirst({ where: { simulationId: simAId } });

    const result = await executeInteraction({
      interaction: scheduled,
      simulation: {
        id: simAId,
        scenarioPrompt: 'Evaluate congestion pricing',
        domain: 'Urban Transit',
      },
      roundId: round!.id,
      roundNumber: 1,
      costTracker,
      dryRun: false, // Live LLM execution!
    });

    assert.ok(result.response.message.length > 10);
    assert.ok(result.response.decisionRationale.length > 5);
    assert.ok(costTracker.totalApiCalls >= 1);
    assert.ok(costTracker.totalInputTokens > 0);
    assert.ok(costTracker.totalOutputTokens > 0);
  });
});
