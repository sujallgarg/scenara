import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import {
  generateProceduralAgent,
  generateAgentCohort,
  saveAgentsBatch,
} from '../src/lib/agent-generator';
import {
  calculateAgentDistance,
  analyzeCohortDiversity,
  enforceCohortDiversity,
} from '../src/lib/agent-diversity';
import { AgentSchema, AgentBatchSchema } from '../src/lib/agent-schemas';
import { SynthesizedAgent } from '../src/lib/types';

describe('Module 1: Agent Generation Engine & Diversity Validation', () => {
  let testUserId: string;
  let testSimId: string;

  test('setup test user and simulation', async () => {
    const user = await prisma.user.create({
      data: {
        email: `agent.test.${Date.now()}@example.com`,
        name: 'Agent Tester',
        passwordHash: 'dummyhash',
      },
    });
    testUserId = user.id;

    const sim = await prisma.simulation.create({
      data: {
        userId: testUserId,
        title: 'Autonomous Transit Policy Simulation',
        scenarioPrompt: 'Mandate level-4 autonomous transit vehicles in city center within 12 months.',
        domain: 'Urban Transit & Mobility',
        agentCount: 100,
      },
    });
    testSimId = sim.id;

    assert.ok(testUserId);
    assert.ok(testSimId);
  });

  test('generates individual agent compliant with Zod schema', () => {
    const agent = generateProceduralAgent(
      0,
      'Mandate level-4 autonomous transit vehicles in city center within 12 months.',
      'Urban Transit & Mobility',
      12345
    );

    const validated = AgentSchema.parse(agent);
    assert.equal(validated.name, agent.name);
    assert.ok(validated.demographics.age >= 18 && validated.demographics.age <= 95);
    assert.ok(validated.psychometrics.openness >= 0.0 && validated.psychometrics.openness <= 1.0);
    assert.ok(validated.baselineSentiment >= -1.0 && validated.baselineSentiment <= 1.0);
    assert.ok(validated.beliefs.length >= 1);
    assert.ok(validated.motivations.length >= 1);
    assert.ok(validated.goals.length >= 1);
  });

  test('generates 100 agents and validates uniqueness', () => {
    const agents: SynthesizedAgent[] = [];
    for (let i = 0; i < 100; i++) {
      agents.push(
        generateProceduralAgent(
          i,
          'Mandate level-4 autonomous transit vehicles in city center within 12 months.',
          'Urban Transit & Mobility',
          99999
        )
      );
    }

    assert.equal(agents.length, 100);

    const distinct = enforceCohortDiversity(agents);
    assert.equal(distinct.length, 100);

    // Verify 100 unique names
    const names = new Set(distinct.map((a) => a.name.toLowerCase()));
    assert.equal(names.size, 100, 'All 100 agents must have distinct unique names');

    // Verify distinct avatar seeds
    const avatarSeeds = new Set(distinct.map((a) => a.avatarSeed));
    assert.equal(avatarSeeds.size, 100, 'All 100 agents must have distinct avatar seeds');
  });

  test('validates profile diversity metrics across 100 agents', () => {
    const rawAgents: SynthesizedAgent[] = [];
    for (let i = 0; i < 100; i++) {
      rawAgents.push(
        generateProceduralAgent(
          i,
          'Mandate level-4 autonomous transit vehicles in city center within 12 months.',
          'Urban Transit & Mobility',
          88888
        )
      );
    }

    const agents = enforceCohortDiversity(rawAgents);
    const report = analyzeCohortDiversity(agents);

    // Uniqueness & Archetype Coverage
    assert.equal(report.totalAgents, 100);
    assert.equal(report.uniqueNamesCount, 100);
    assert.ok(
      Object.keys(report.archetypeDistribution).length >= 8,
      'Should cover at least 8 distinct archetypes'
    );

    // Sentiment dispersion: must not be monolithic
    assert.ok(report.sentimentStdDev > 0.25, 'Sentiment standard deviation must exceed 0.25');

    // Pairwise distance: average distance should reflect distinct personalities
    assert.ok(
      report.averagePairwiseDistance > 0.15,
      `Average pairwise distance (${report.averagePairwiseDistance}) must exceed 0.15`
    );

    // Diversity score: must meet quality threshold
    assert.ok(
      report.diversityScore >= 0.65,
      `Cohort diversity score (${report.diversityScore}) must be >= 0.65`
    );
    assert.equal(report.nearDuplicatePairsCount, 0, 'Must have zero near-duplicate pairs');
    assert.equal(report.isValidCohort, true, 'Cohort must pass diversity validity check');
  });

  test('detects and rejects near-duplicate profiles', () => {
    const baseAgent = generateProceduralAgent(
      1,
      'Test scenario',
      'Technology',
      555
    );

    // Create an intentional near-clone with duplicate name and traits
    const nearClone: SynthesizedAgent = {
      ...baseAgent,
      name: baseAgent.name, // exact duplicate name
      psychometrics: { ...baseAgent.psychometrics }, // exact same personality
      demographics: { ...baseAgent.demographics },
      baselineSentiment: baseAgent.baselineSentiment,
      stubbornness: baseAgent.stubbornness,
    };

    const dist = calculateAgentDistance(baseAgent, nearClone);
    assert.ok(
      dist < 0.12,
      `Calculated distance (${dist}) should be below near-duplicate threshold 0.12`
    );

    // Run enforcement
    const sanitized = enforceCohortDiversity([baseAgent, nearClone]);
    const postDist = calculateAgentDistance(sanitized[0], sanitized[1]);
    assert.ok(
      postDist >= 0.15,
      `Post-enforcement distance (${postDist}) should be >= 0.15`
    );
  });

  test('verifies different agents produce different decisions and rationales', () => {
    const innovator = generateProceduralAgent(
      0, // maps to INNOVATOR
      'Deploy autonomous vehicles immediately',
      'Transit',
      123
    );
    const skeptic = generateProceduralAgent(
      1, // maps to SKEPTIC
      'Deploy autonomous vehicles immediately',
      'Transit',
      123
    );

    // Decision stance comparison
    assert.notEqual(
      innovator.currentStance,
      skeptic.currentStance,
      'Innovator and Skeptic must have different stances'
    );

    // Sentiment direction comparison
    assert.ok(
      innovator.baselineSentiment > skeptic.baselineSentiment,
      `Innovator sentiment (${innovator.baselineSentiment}) should be higher than Skeptic (${skeptic.baselineSentiment})`
    );

    // Risk tolerance comparison
    assert.ok(
      innovator.psychometrics.riskTolerance > skeptic.psychometrics.riskTolerance,
      'Innovator must have higher risk tolerance than Skeptic'
    );

    // Beliefs comparison
    assert.notDeepEqual(
      innovator.beliefs,
      skeptic.beliefs,
      'Innovator and Skeptic must hold different beliefs'
    );
  });

  test('saves agents in batches to PostgreSQL database and links to simulation', async () => {
    const agents: SynthesizedAgent[] = [];
    for (let i = 0; i < 30; i++) {
      agents.push(
        generateProceduralAgent(
          i,
          'Mandate level-4 autonomous transit vehicles in city center within 12 months.',
          'Urban Transit & Mobility',
          77777
        )
      );
    }

    const savedCount = await saveAgentsBatch(testSimId, agents, 10);
    assert.equal(savedCount, 30);

    // Query database to verify persistence
    const dbAgents = await prisma.agent.findMany({
      where: { simulationId: testSimId },
    });
    assert.equal(dbAgents.length, 30);

    // Verify beliefs, motivations, goals were saved and parsed as JSON
    const firstAgent = dbAgents[0];
    const parsedBeliefs = JSON.parse(firstAgent.beliefs);
    const parsedMotivations = JSON.parse(firstAgent.motivations);
    const parsedGoals = JSON.parse(firstAgent.goals);

    assert.ok(Array.isArray(parsedBeliefs) && parsedBeliefs.length > 0);
    assert.ok(Array.isArray(parsedMotivations) && parsedMotivations.length > 0);
    assert.ok(Array.isArray(parsedGoals) && parsedGoals.length > 0);

    // Verify simulation status updated to READY
    const sim = await prisma.simulation.findUnique({
      where: { id: testSimId },
    });
    assert.equal(sim?.status, 'READY');
    assert.equal(sim?.agentCount, 30);
  });

  test('generateAgentCohort runs full pipeline and returns diversity report', async () => {
    // Create new simulation for pipeline test
    const sim = await prisma.simulation.create({
      data: {
        userId: testUserId,
        title: 'Fintech Tiering Restructure',
        scenarioPrompt: 'Introduce $49/mo enterprise compliance tier for all B2B API customers.',
        domain: 'Fintech & B2B SaaS',
        agentCount: 20,
      },
    });

    const result = await generateAgentCohort({
      simulationId: sim.id,
      scenarioPrompt: sim.scenarioPrompt,
      domain: sim.domain,
      agentCount: 20,
      useLiveLlm: false,
    });

    assert.equal(result.simulationId, sim.id);
    assert.equal(result.agents.length, 20);
    assert.equal(result.savedCount, 20);
    assert.ok(result.diversityReport.diversityScore >= 0.60);
    assert.equal(result.diversityReport.nearDuplicatePairsCount, 0);

    // Check database count
    const countInDb = await prisma.agent.count({
      where: { simulationId: sim.id },
    });
    assert.equal(countInDb, 20);
  });

  test('cleanup test data', async () => {
    if (testUserId) {
      await prisma.user.delete({
        where: { id: testUserId },
      });
    }
  });
});
