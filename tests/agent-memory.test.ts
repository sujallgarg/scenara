import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import { generateProceduralAgent } from '../src/lib/agent-generator';
import {
  createAgentMemory,
  retrieveAgentMemories,
  pruneAgentMemories,
  evaluateBeliefUpdate,
  calculateTextRelevance,
} from '../src/lib/memory-engine';
import { MemoryExtractionSchema, MemoryCategoryEnum } from '../src/lib/memory-schemas';

describe('Module 3: Agent Memory Engine & Adaptive Belief Updates', () => {
  let userAId: string;
  let userBId: string;
  let simAId: string;
  let simBId: string;
  let agentA1Id: string;
  let agentA2Id: string;
  let agentB1Id: string;

  test('setup test users, simulations, and agents in PostgreSQL', async () => {
    // User A & Simulation A
    const userA = await prisma.user.create({
      data: {
        email: `memory.userA.${Date.now()}@example.com`,
        name: 'Memory Tester A',
        passwordHash: 'dummyhash',
      },
    });
    userAId = userA.id;

    const simA = await prisma.simulation.create({
      data: {
        userId: userAId,
        title: 'Municipal Congestion Pricing Memory Simulation',
        scenarioPrompt: 'Implement dynamic $15 peak-hour tolling on all bridges.',
        domain: 'Urban Transit & Economics',
        agentCount: 2,
      },
    });
    simAId = simA.id;

    // Agent A1 (Pragmatist)
    const procA1 = generateProceduralAgent(0, simA.scenarioPrompt, simA.domain, 1001);
    const dbA1 = await prisma.agent.create({
      data: {
        simulationId: simAId,
        name: 'Agent A1 Pragmatist',
        avatarSeed: procA1.avatarSeed,
        role: 'Transit Analyst',
        archetype: 'PRAGMATIST',
        demographics: JSON.stringify(procA1.demographics),
        psychometrics: JSON.stringify({ ...procA1.psychometrics, openness: 0.85 }),
        beliefs: JSON.stringify(['Congestion tolling requires clear revenue reinvestment.']),
        motivations: JSON.stringify(['Optimize traffic throughput']),
        goals: JSON.stringify(['Reduce gridlock']),
        baselineSentiment: 0.10,
        currentSentiment: 0.10,
        currentStance: 'Neutral pending toll revenue allocation plan.',
        stubbornness: 0.35, // receptive to convincing evidence
        influenceScore: 0.70,
      },
    });
    agentA1Id = dbA1.id;

    // Agent A2 (Skeptic)
    const procA2 = generateProceduralAgent(1, simA.scenarioPrompt, simA.domain, 1002);
    const dbA2 = await prisma.agent.create({
      data: {
        simulationId: simAId,
        name: 'Agent A2 Skeptic',
        avatarSeed: procA2.avatarSeed,
        role: 'Small Fleet Owner',
        archetype: 'SKEPTIC',
        demographics: JSON.stringify(procA2.demographics),
        psychometrics: JSON.stringify({ ...procA2.psychometrics, openness: 0.20 }),
        beliefs: JSON.stringify(['Tolling unfairly penalizes independent small logistics operators.']),
        motivations: JSON.stringify(['Avoid operational margin compression']),
        goals: JSON.stringify(['Oppose toll hikes']),
        baselineSentiment: -0.65,
        currentSentiment: -0.65,
        currentStance: 'Strongly opposed to peak-hour tolling.',
        stubbornness: 0.90, // stubborn
        influenceScore: 0.50,
      },
    });
    agentA2Id = dbA2.id;

    // User B & Simulation B (for cross-user and cross-simulation isolation)
    const userB = await prisma.user.create({
      data: {
        email: `memory.userB.${Date.now()}@example.com`,
        name: 'Memory Tester B',
        passwordHash: 'dummyhash',
      },
    });
    userBId = userB.id;

    const simB = await prisma.simulation.create({
      data: {
        userId: userBId,
        title: 'Simulation B Private Test',
        scenarioPrompt: 'Private corporate policy scenario.',
        domain: 'Finance',
        agentCount: 1,
      },
    });
    simBId = simB.id;

    const dbB1 = await prisma.agent.create({
      data: {
        simulationId: simBId,
        name: 'Agent B1 Isolated',
        avatarSeed: 'isolated-b1',
        role: 'Private Risk Officer',
        archetype: 'CONSERVATIVE',
        demographics: JSON.stringify({ age: 45 }),
        psychometrics: JSON.stringify({ openness: 0.3 }),
        beliefs: JSON.stringify([]),
        motivations: JSON.stringify([]),
        goals: JSON.stringify([]),
        baselineSentiment: 0.0,
        currentSentiment: 0.0,
        currentStance: 'Private stance',
      },
    });
    agentB1Id = dbB1.id;

    assert.ok(agentA1Id);
    assert.ok(agentA2Id);
    assert.ok(agentB1Id);
  });

  test('validates memory extraction schema for all 5 memory categories', () => {
    const categories = ['EPISODIC', 'SOCIAL', 'BELIEF', 'EXPERIENCE', 'EVENT'] as const;

    for (const cat of categories) {
      const parsed = MemoryExtractionSchema.parse({
        content: `Structured memory summary for category ${cat}.`,
        category: cat,
        salience: 0.75,
        emotionalValence: 0.2,
        sentimentShift: 0.1,
        topic: 'congestion_tolling',
      });

      assert.equal(parsed.category, cat);
      assert.ok(parsed.salience >= 0 && parsed.salience <= 1);
    }
  });

  test('creates and persists agent memories with categories and metadata', async () => {
    // Create Episodic Memory
    const mem1 = await createAgentMemory({
      simulationId: simAId,
      agentId: agentA1Id,
      roundNumber: 1,
      category: 'EPISODIC',
      content: 'Attended round 1 public hearing on dynamic bridge tolling.',
      salience: 0.60,
      topic: 'tolling_hearing',
    });

    // Create Social Memory with counterpart link
    const mem2 = await createAgentMemory({
      simulationId: simAId,
      agentId: agentA1Id,
      roundNumber: 1,
      category: 'SOCIAL',
      content: 'Debated with Agent A2 regarding commercial vehicle exemptions.',
      salience: 0.80,
      counterpartAgentId: agentA2Id,
      topic: 'commercial_exemptions',
    });

    assert.ok(mem1.id);
    assert.ok(mem2.id);
    assert.equal(mem2.counterpartAgentId, agentA2Id);

    // Verify database record
    const dbRecord = await prisma.agentMemory.findUnique({ where: { id: mem2.id } });
    assert.equal(dbRecord?.category, 'SOCIAL');
    assert.equal(dbRecord?.salience, 0.80);
    assert.equal(dbRecord?.topic, 'commercial_exemptions');
  });

  test('detects and merges near-duplicate memories for same agent and topic', async () => {
    const initialCount = await prisma.agentMemory.count({
      where: { agentId: agentA1Id },
    });

    // Attempt to insert duplicate memory within same round and topic
    await createAgentMemory({
      simulationId: simAId,
      agentId: agentA1Id,
      roundNumber: 1,
      category: 'SOCIAL',
      content: 'Debated with Agent A2 regarding commercial vehicle exemptions with new details.',
      salience: 0.85,
      counterpartAgentId: agentA2Id,
      topic: 'commercial_exemptions',
    });

    const postCount = await prisma.agentMemory.count({
      where: { agentId: agentA1Id },
    });

    // Count should NOT increase because it merged into existing record
    assert.equal(postCount, initialCount, 'Duplicate memory should merge instead of creating redundant rows');

    // Salience should be updated to higher value
    const merged = await prisma.agentMemory.findFirst({
      where: { agentId: agentA1Id, topic: 'commercial_exemptions' },
    });
    assert.ok(merged && merged.salience >= 0.85);
    assert.ok(merged && merged.accessCount >= 1);
  });

  test('strictly isolates memories between agents in same simulation', async () => {
    // Agent A2 creates private memory
    const privMem = await createAgentMemory({
      simulationId: simAId,
      agentId: agentA2Id,
      roundNumber: 1,
      category: 'EXPERIENCE',
      content: 'Private operational cost analysis: fuel + toll exceeds 18% margin.',
      salience: 0.90,
      topic: 'operating_margin',
      isPreserved: true,
    });

    // Query memories for Agent A1
    const a1Memories = await retrieveAgentMemories({
      agentId: agentA1Id,
      simulationId: simAId,
      currentRound: 1,
    });

    // A1 must NEVER retrieve A2's private memory
    assert.ok(
      !a1Memories.some((m) => m.id === privMem.id),
      "Agent A1 must not receive Agent A2's private memory"
    );

    // Query memories for Agent A2
    const a2Memories = await retrieveAgentMemories({
      agentId: agentA2Id,
      simulationId: simAId,
      currentRound: 1,
    });

    // A2 should retrieve their own memory
    assert.ok(
      a2Memories.some((m) => m.id === privMem.id),
      "Agent A2 should retrieve their own memory"
    );
  });

  test('strictly isolates memories across different users and simulations', async () => {
    // Create memory for User B's agent in Simulation B
    const memB = await createAgentMemory({
      simulationId: simBId,
      agentId: agentB1Id,
      roundNumber: 1,
      category: 'BELIEF',
      content: 'User B private simulation secret belief.',
      salience: 0.95,
      isPreserved: true,
    });

    // Retrieve memories for Simulation A
    const retrievedA = await retrieveAgentMemories({
      agentId: agentA1Id,
      simulationId: simAId,
      currentRound: 1,
    });

    assert.ok(
      !retrievedA.some((m) => m.id === memB.id),
      'Cross-simulation memory leakage must be prevented'
    );
  });

  test('hybrid retrieval prioritizes relevance, recency, and counterpart affinity', async () => {
    // Create old memory (Round 0, unpreserved)
    await createAgentMemory({
      simulationId: simAId,
      agentId: agentA1Id,
      roundNumber: 0,
      category: 'EPISODIC',
      content: 'Early historical briefing from three years ago.',
      salience: 0.30,
      isPreserved: false,
    });

    // Create high-salience preserved memory (Round 1)
    const preserved = await createAgentMemory({
      simulationId: simAId,
      agentId: agentA1Id,
      roundNumber: 1,
      category: 'EXPERIENCE',
      content: 'Critical environmental study showing 28% emissions reduction from congestion tolls.',
      salience: 0.95,
      topic: 'emissions_reduction',
      isPreserved: true,
    });

    // Retrieve at currentRound = 5 with context query on emissions
    const retrieved = await retrieveAgentMemories({
      agentId: agentA1Id,
      simulationId: simAId,
      currentRound: 5,
      contextQuery: 'emissions reduction and environmental study',
      topic: 'emissions_reduction',
      limit: 3,
    });

    assert.ok(retrieved.length > 0);
    // The top retrieved memory should be the highly relevant preserved environmental study
    assert.equal(retrieved[0].id, preserved.id);
    assert.ok(retrieved[0].score >= 0.70, `Top relevance score (${retrieved[0].score}) should be >= 0.70`);
  });

  test('evaluates belief updates: receptive agent shifts stance upon trusted evidence', async () => {
    const initialSentiment = 0.10;

    // Agent A1 (receptive, stubbornness 0.35) receives strong evidence from trusted peer (trust 0.85)
    const result = await evaluateBeliefUpdate({
      simulationId: simAId,
      agentId: agentA1Id,
      counterpartId: agentA2Id,
      roundNumber: 2,
      incomingArgument: 'Audit confirms dedicated 80% revenue lockbox for transit improvements.',
      argumentTopic: 'revenue_lockbox',
      argumentSalience: 0.85,
      argumentDirection: 0.80, // pro-tolling
      trustScore: 0.85, // high trust
    });

    assert.equal(result.shifted, true, 'Receptive agent must shift stance when presented with strong trusted evidence');
    assert.ok(result.sentimentDelta > 0, 'Sentiment delta must be positive toward proposed direction');
    assert.ok(result.newSentiment > initialSentiment, 'New sentiment must be higher than initial');
    assert.ok(result.rationale.length > 10, 'Must produce a concise decision rationale');

    // Verify belief update memory was recorded
    const beliefMemories = await retrieveAgentMemories({
      agentId: agentA1Id,
      simulationId: simAId,
      currentRound: 2,
      categories: ['BELIEF'],
    });

    assert.ok(beliefMemories.length > 0, 'Must record explicit BELIEF memory for auditability');
  });

  test('evaluates belief updates: stubborn skeptic resists and maintains skepticism', async () => {
    // Agent A2 (stubborn 0.90, skeptic) receives argument from counterpart with moderate trust (0.45)
    const initialSentiment = -0.65;

    const result = await evaluateBeliefUpdate({
      simulationId: simAId,
      agentId: agentA2Id,
      counterpartId: agentA1Id,
      roundNumber: 2,
      incomingArgument: 'The toll rate is actually very affordable for commercial vans.',
      argumentTopic: 'van_affordability',
      argumentSalience: 0.40,
      argumentDirection: 0.50,
      trustScore: 0.45,
    });

    assert.equal(result.shifted, false, 'Stubborn skeptic should resist moderate arguments and not change mind randomly');
    assert.equal(result.newSentiment, initialSentiment, 'Sentiment must remain constant');
    assert.ok(result.rationale.includes('skepticism') || result.rationale.includes('stubbornness'));
  });

  test('prunes excess memories when capacity is exceeded while protecting preserved memories', async () => {
    // Insert 15 low-salience memories
    for (let i = 0; i < 15; i++) {
      await prisma.agentMemory.create({
        data: {
          simulationId: simAId,
          agentId: agentA2Id,
          roundNumber: 1,
          category: 'EPISODIC',
          content: `Casual chit-chat item ${i}`,
          salience: 0.10 + (i * 0.01), // low salience
          isPreserved: false,
        },
      });
    }

    const countBefore = await prisma.agentMemory.count({
      where: { agentId: agentA2Id, simulationId: simAId },
    });

    // Prune down to max 8 memories
    const prunedCount = await pruneAgentMemories(agentA2Id, simAId, 8);
    assert.ok(prunedCount > 0, 'Pruning should remove excess memories');

    const countAfter = await prisma.agentMemory.count({
      where: { agentId: agentA2Id, simulationId: simAId },
    });
    assert.ok(countAfter <= 8, `Count after pruning (${countAfter}) must be <= 8`);

    // Verify preserved memories were NOT deleted
    const preservedStillExist = await prisma.agentMemory.findMany({
      where: { agentId: agentA2Id, isPreserved: true },
    });
    assert.ok(preservedStillExist.length > 0, 'Preserved milestone memories must survive pruning');
  });

  test('high-volume retrieval performance benchmark across 100 agents', async () => {
    const start = performance.now();

    // Query 100 retrieval requests in parallel
    const retrievalPromises = [];
    for (let i = 0; i < 100; i++) {
      retrievalPromises.push(
        retrieveAgentMemories({
          agentId: i % 2 === 0 ? agentA1Id : agentA2Id,
          simulationId: simAId,
          currentRound: 3,
          contextQuery: 'tolling revenue and commercial exemptions',
          limit: 5,
        })
      );
    }

    const results = await Promise.all(retrievalPromises);
    const duration = performance.now() - start;

    assert.equal(results.length, 100);
    assert.ok(
      duration < 500,
      `100 concurrent memory retrievals should complete in < 500ms, took ${duration.toFixed(2)}ms`
    );
  });

  test('cleanup test users and data', async () => {
    // Wait briefly for background telemetry updates to settle
    await new Promise((resolve) => setTimeout(resolve, 100));

    if (userAId) {
      await prisma.user.delete({ where: { id: userAId } });
    }
    if (userBId) {
      await prisma.user.delete({ where: { id: userBId } });
    }
  });
});
