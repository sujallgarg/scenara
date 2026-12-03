import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import { generateProceduralAgent } from '../src/lib/agent-generator';
import {
  buildSocialGraph,
  generateAndPersistNetwork,
  saveRelationshipsBatch,
  calculateIdeologicalSimilarity,
} from '../src/lib/network-generator';
import {
  SocialGraph,
  calculateDegreeMetrics,
  calculatePageRank,
  detectCommunities,
  findConnectedComponents,
  analyzeNetwork,
  GraphEdge,
} from '../src/lib/network-algorithms';
import { SynthesizedAgent } from '../src/lib/types';

describe('Module 2: Social Network Generation & Graph Intelligence', () => {
  let userAId: string;
  let userBId: string;
  let simAId: string;
  let simBId: string;
  let agentsA: (SynthesizedAgent & { id: string })[] = [];

  test('setup test users, simulations and agents in PostgreSQL', async () => {
    // User A
    const userA = await prisma.user.create({
      data: {
        email: `network.userA.${Date.now()}@example.com`,
        name: 'Network Tester A',
        passwordHash: 'dummyhash',
      },
    });
    userAId = userA.id;

    // User B
    const userB = await prisma.user.create({
      data: {
        email: `network.userB.${Date.now()}@example.com`,
        name: 'Network Tester B',
        passwordHash: 'dummyhash',
      },
    });
    userBId = userB.id;

    // Simulation A
    const simA = await prisma.simulation.create({
      data: {
        userId: userAId,
        title: 'Fleet Electrification Debate Network',
        scenarioPrompt: 'Transition municipal bus fleet to 100% electric within 3 years.',
        domain: 'Urban Transit',
        agentCount: 30,
      },
    });
    simAId = simA.id;

    // Simulation B (for isolation test)
    const simB = await prisma.simulation.create({
      data: {
        userId: userBId,
        title: 'User B Isolated Simulation',
        scenarioPrompt: 'Private corporate restructuring scenario.',
        domain: 'Corporate Governance',
        agentCount: 10,
      },
    });
    simBId = simB.id;

    // Generate and persist 30 agents for Simulation A
    for (let i = 0; i < 30; i++) {
      const procedural = generateProceduralAgent(
        i,
        'Transition municipal bus fleet to 100% electric within 3 years.',
        'Urban Transit',
        1000 + i
      );

      const dbAgent = await prisma.agent.create({
        data: {
          simulationId: simAId,
          name: procedural.name,
          avatarSeed: procedural.avatarSeed,
          role: procedural.role,
          archetype: procedural.archetype,
          demographics: JSON.stringify(procedural.demographics),
          psychometrics: JSON.stringify(procedural.psychometrics),
          beliefs: JSON.stringify(procedural.beliefs),
          motivations: JSON.stringify(procedural.motivations),
          goals: JSON.stringify(procedural.goals),
          baselineSentiment: procedural.baselineSentiment,
          currentSentiment: procedural.currentSentiment,
          currentStance: procedural.currentStance,
          stubbornness: procedural.stubbornness,
          influenceScore: procedural.influenceScore,
        },
      });

      agentsA.push({
        ...procedural,
        id: dbAgent.id,
      });
    }

    assert.equal(agentsA.length, 30);
  });

  test('generates sparse networks for cohorts of 10, 30, 100, and 500 agents', () => {
    const cohortSizes = [10, 30, 100, 500];

    for (const size of cohortSizes) {
      const syntheticCohort: (SynthesizedAgent & { id: string })[] = [];
      for (let i = 0; i < size; i++) {
        syntheticCohort.push({
          ...generateProceduralAgent(i, 'Test scenario', 'Technology', 5000 + i),
          id: `agent-uuid-${size}-${i}`,
        });
      }

      const graph = buildSocialGraph(syntheticCohort, 7, 42);
      const allEdges = graph.getAllEdges();
      const avgDegree = (allEdges.length * 2) / size;

      // Density check: must be sparse, not complete N*(N-1)
      const maxPossibleEdges = size * (size - 1);
      const density = allEdges.length / maxPossibleEdges;

      assert.ok(
        avgDegree >= 4.0 && avgDegree <= 12.0,
        `Cohort of ${size} should have average degree between 4 and 12, got ${avgDegree.toFixed(2)}`
      );

      if (size >= 30) {
        assert.ok(
          density < 0.35,
          `Network density for size ${size} must be sparse (< 0.35), got ${density.toFixed(4)}`
        );
      }
    }
  });

  test('strictly prevents self-edges and duplicate edges', () => {
    const graph = new SocialGraph(['A', 'B', 'C']);

    const validEdge: GraphEdge = {
      source: 'A',
      target: 'B',
      relationshipType: 'PEER',
      weight: 0.5,
      trustScore: 0.5,
      influenceStrength: 0.5,
      ideologicalSimilarity: 0.2,
      interactionFrequency: 3,
      relationshipDirection: 'DIRECTED',
    };

    const selfEdge: GraphEdge = {
      ...validEdge,
      source: 'A',
      target: 'A',
    };

    // Attempt self edge
    const selfAdded = graph.addEdge(selfEdge);
    assert.equal(selfAdded, false, 'Self-edges must be rejected');

    // Attempt valid edge
    const added1 = graph.addEdge(validEdge);
    assert.equal(added1, true, 'First addition of edge A->B must succeed');

    // Attempt duplicate edge
    const added2 = graph.addEdge(validEdge);
    assert.equal(added2, false, 'Duplicate edge A->B must be rejected');

    assert.equal(graph.getAllEdges().length, 1);
  });

  test('verifies trust, influence, and ideological boundaries', () => {
    const graph = buildSocialGraph(agentsA, 7, 777);
    const edges = graph.getAllEdges();

    assert.ok(edges.length > 50, 'Graph should have substantial edge count');

    let adversaryCount = 0;
    let peerCount = 0;

    for (const edge of edges) {
      assert.ok(edge.trustScore >= 0.0 && edge.trustScore <= 1.0, 'trustScore in [0, 1]');
      assert.ok(edge.influenceStrength >= 0.0 && edge.influenceStrength <= 1.0, 'influenceStrength in [0, 1]');
      assert.ok(edge.weight >= 0.0 && edge.weight <= 1.0, 'weight in [0, 1]');
      assert.ok(edge.ideologicalSimilarity >= -1.0 && edge.ideologicalSimilarity <= 1.0, 'ideologicalSimilarity in [-1, 1]');
      assert.ok(edge.interactionFrequency >= 1 && edge.interactionFrequency <= 10, 'interactionFrequency in [1, 10]');

      if (edge.relationshipType === 'ADVERSARY') adversaryCount++;
      if (edge.relationshipType === 'PEER') peerCount++;
    }

    assert.ok(adversaryCount > 0, 'Network must include adversarial relationships across divergent perspectives');
    assert.ok(peerCount > 0, 'Network must include peer collaborative relationships');
  });

  test('reproducible generation with identical seeds and variation across different seeds', () => {
    // Two runs with seed 1234
    const graphA1 = buildSocialGraph(agentsA, 7, 1234);
    const graphA2 = buildSocialGraph(agentsA, 7, 1234);

    // One run with seed 9876
    const graphB = buildSocialGraph(agentsA, 7, 9876);

    const edgesA1 = graphA1.getAllEdges().map(e => `${e.source}->${e.target}`);
    const edgesA2 = graphA2.getAllEdges().map(e => `${e.source}->${e.target}`);
    const edgesB = graphB.getAllEdges().map(e => `${e.source}->${e.target}`);

    // Exact equality for identical seed
    assert.deepEqual(edgesA1, edgesA2, 'Identical seed must produce deterministic identical topology');

    // Structural variation for different seeds
    assert.notDeepEqual(edgesA1, edgesB, 'Different seeds must produce different network topologies');
  });

  test('community detection finds modular clusters in the social network', () => {
    const graph = buildSocialGraph(agentsA, 7, 555);
    const communities = detectCommunities(graph);

    assert.equal(communities.size, agentsA.length);

    // Number of distinct communities
    const distinctLabels = new Set(communities.values());
    assert.ok(
      distinctLabels.size >= 2 && distinctLabels.size <= 8,
      `Should detect between 2 and 8 communities for 30 agents, found ${distinctLabels.size}`
    );
  });

  test('influencer identification and centrality rankings', () => {
    const graph = buildSocialGraph(agentsA, 7, 333);
    const degrees = calculateDegreeMetrics(graph);
    const pageRanks = calculatePageRank(graph);

    assert.equal(degrees.size, agentsA.length);
    assert.equal(pageRanks.size, agentsA.length);

    // Verify sum of PageRank scores is approximately 1.0
    let prSum = 0;
    for (const pr of pageRanks.values()) prSum += pr;
    assert.ok(Math.abs(prSum - 1.0) < 0.01, `PageRank sum (${prSum}) should equal 1.0`);

    // Verify top ranked influencer has high structural connectivity
    const ranked = Array.from(pageRanks.entries()).sort((a, b) => b[1] - a[1]);
    const topNodeId = ranked[0][0];
    const topDeg = degrees.get(topNodeId);

    assert.ok(topDeg && topDeg.totalDegree >= 4, 'Top influencer must have substantial structural degree');
  });

  test('supports peripheral weakly-connected nodes and connectivity analysis', () => {
    const graph = buildSocialGraph(agentsA, 6, 888);
    const analysis = analyzeNetwork(graph);

    assert.equal(analysis.totalNodes, 30);
    assert.ok(analysis.totalEdges > 0);
    assert.ok(analysis.largestComponentSize > 15, 'Largest component should span the majority of the network');
    assert.ok(analysis.largestComponentRatio >= 0.70, 'Largest component ratio should be >= 70%');
    assert.ok(analysis.averageClusteringCoefficient >= 0.10, 'Should exhibit realistic social clustering');
  });

  test('persists social network to PostgreSQL database', async () => {
    const result = await generateAndPersistNetwork({
      simulationId: simAId,
      agents: agentsA,
      targetAverageDegree: 6,
      seed: 999,
    });

    assert.equal(result.simulationId, simAId);
    assert.ok(result.totalRelationships > 50);
    assert.equal(result.savedCount, result.totalRelationships);

    // Query database to verify persistence
    const dbRelationships = await prisma.agentRelationship.findMany({
      where: { simulationId: simAId },
    });

    assert.equal(dbRelationships.length, result.totalRelationships);

    // Verify required attributes exist on records
    const sample = dbRelationships[0];
    assert.ok(sample.trustScore >= 0 && sample.trustScore <= 1);
    assert.ok(sample.influenceStrength >= 0 && sample.influenceStrength <= 1);
    assert.ok(sample.ideologicalSimilarity >= -1 && sample.ideologicalSimilarity <= 1);
    assert.ok(sample.interactionFrequency >= 1 && sample.interactionFrequency <= 10);
    assert.ok(['DIRECTED', 'MUTUAL', 'ASYMMETRIC'].includes(sample.relationshipDirection));

    // Verify simulation parameters updated with network metadata
    const updatedSim = await prisma.simulation.findUnique({ where: { id: simAId } });
    const parsedParams = JSON.parse(updatedSim?.parameters || '{}');
    assert.ok(parsedParams.network);
    assert.ok(parsedParams.network.density > 0);
    assert.ok(parsedParams.network.averageDegree > 0);
  });

  test('maintains strict cross-user data isolation', async () => {
    // Generate an agent in Simulation B
    const agentB = await prisma.agent.create({
      data: {
        simulationId: simBId,
        name: 'Private User B Agent',
        avatarSeed: 'userB-agent',
        role: 'Internal Auditor',
        archetype: 'REGULATOR',
        demographics: JSON.stringify({ age: 40 }),
        psychometrics: JSON.stringify({ openness: 0.5 }),
        baselineSentiment: 0.0,
        currentSentiment: 0.0,
        currentStance: 'Neutral stance',
      },
    });

    // Query relationships belonging to Simulation A
    const relsA = await prisma.agentRelationship.findMany({
      where: { simulationId: simAId },
    });

    // Query relationships belonging to Simulation B
    const relsB = await prisma.agentRelationship.findMany({
      where: { simulationId: simBId },
    });

    // Simulation B should have 0 relationships from Simulation A
    assert.equal(relsB.length, 0);

    // None of Simulation A relationships should reference User B's agent or simulation
    for (const rel of relsA) {
      assert.equal(rel.simulationId, simAId);
      assert.notEqual(rel.sourceAgentId, agentB.id);
      assert.notEqual(rel.targetAgentId, agentB.id);
    }
  });

  test('cleanup test users and data', async () => {
    if (userAId) {
      await prisma.user.delete({ where: { id: userAId } });
    }
    if (userBId) {
      await prisma.user.delete({ where: { id: userBId } });
    }
  });
});

