import { prisma } from './prisma';
import { RelationshipType, SynthesizedAgent } from './types';
import { SocialGraph, GraphEdge, analyzeNetwork, NetworkAnalysisReport } from './network-algorithms';

export interface GenerateNetworkOptions {
  simulationId: string;
  agents?: (SynthesizedAgent & { id: string })[];
  targetAverageDegree?: number; // default 6 to 8 (5-10 range)
  seed?: number;
  adversaryRatio?: number; // default ~0.20 to 0.30
}

export interface NetworkGenerationResult {
  simulationId: string;
  totalAgents: number;
  totalRelationships: number;
  graph: SocialGraph;
  analysis: NetworkAnalysisReport;
  savedCount: number;
}

/**
 * Deterministic pseudo-random number generator (Mulberry32) for reproducible network generation.
 */
export function createPrng(seed: number) {
  let state = seed | 0;
  return function nextFloat(): number {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Calculates ideological similarity between two agents in [-1.0, 1.0].
 * +1.0 = identical sentiment and compatible stance
 * -1.0 = polar opposite viewpoints (adversarial tension)
 */
export function calculateIdeologicalSimilarity(a: SynthesizedAgent, b: SynthesizedAgent): number {
  const sentimentDelta = Math.abs(a.baselineSentiment - b.baselineSentiment); // 0 to 2.0
  // Linear mapping: 0 delta -> +1.0, 1.0 delta -> 0.0, 2.0 delta -> -1.0
  const similarity = 1.0 - sentimentDelta;
  return Math.round(Math.max(-1.0, Math.min(1.0, similarity)) * 100) / 100;
}

/**
 * Synthesizes a realistic, sparse social network across an agent cohort.
 */
export function buildSocialGraph(
  agents: (SynthesizedAgent & { id: string })[],
  targetAverageDegree: number = 7,
  seed: number = 42,
  adversaryRatio: number = 0.22
): SocialGraph {
  const n = agents.length;
  const graph = new SocialGraph(agents.map(a => a.id));

  if (n < 2) return graph;

  const prng = createPrng(seed);

  // Target directed edges count so that average total degree (in + out) is targetAverageDegree
  // Each edge contributes 1 out-degree and 1 in-degree (total 2 to degree sum)
  const targetEdgeCount = Math.min(
    Math.round(n * (targetAverageDegree / 2)),
    Math.max(1, (n * (n - 1)) / 2) // cannot exceed maximum simple graph
  );

  // Index agents by archetype for fast cluster matching
  const archetypeMap = new Map<string, number[]>();
  agents.forEach((a, idx) => {
    if (!archetypeMap.has(a.archetype)) {
      archetypeMap.set(a.archetype, []);
    }
    archetypeMap.get(a.archetype)!.push(idx);
  });

  // Identify natural high-influence hub agents (top ~10-15%)
  const influenceRanked = [...agents.map((a, idx) => ({ idx, score: a.influenceScore + a.psychometrics.extraversion * 0.5 }))].sort(
    (a, b) => b.score - a.score
  );
  const hubIndices = new Set(influenceRanked.slice(0, Math.max(1, Math.round(n * 0.12))).map(h => h.idx));

  // Designate 2-4% peripheral/isolated agents (low extraversion, high stubbornness)
  const peripheralIndices = new Set(
    agents
      .map((a, idx) => ({ idx, extraversion: a.psychometrics.extraversion, stubbornness: a.stubbornness }))
      .filter(a => a.extraversion < 0.25 && a.stubbornness > 0.65)
      .slice(0, Math.max(1, Math.round(n * 0.03)))
      .map(p => p.idx)
  );

  let createdEdgesCount = 0;
  const maxAttempts = targetEdgeCount * 8;
  let attempts = 0;

  while (createdEdgesCount < targetEdgeCount && attempts < maxAttempts) {
    attempts++;

    // Pick source agent
    // Hubs have 2.5x higher probability of being chosen
    let sourceIdx = Math.floor(prng() * n);
    if (prng() < 0.40 && hubIndices.size > 0) {
      const hubsArray = Array.from(hubIndices);
      sourceIdx = hubsArray[Math.floor(prng() * hubsArray.length)];
    }

    // Skip if source is isolated peripheral node and already has 1 connection
    if (peripheralIndices.has(sourceIdx)) {
      const existingOut = graph.outgoing.get(agents[sourceIdx].id)?.size || 0;
      if (existingOut >= 1) continue;
    }

    const source = agents[sourceIdx];

    // Determine target selection mode:
    // 1. Homophily (shared archetype/domain role/background): 45%
    // 2. Heterophily / Adversarial (opposing stance): adversaryRatio (~22%)
    // 3. Preferential attachment to influencer hub: 23%
    // 4. Random weak tie: 10%
    const modeRoll = prng();
    let targetIdx = -1;

    if (modeRoll < 0.45) {
      // Homophily: Pick within same archetype or same education/domain
      const sameArch = archetypeMap.get(source.archetype) || [];
      if (sameArch.length > 1 && prng() < 0.70) {
        targetIdx = sameArch[Math.floor(prng() * sameArch.length)];
      } else {
        targetIdx = Math.floor(prng() * n);
      }
    } else if (modeRoll < 0.45 + adversaryRatio) {
      // Adversarial / Opposing viewpoints: Find an agent with opposite sentiment
      // Sample a candidate and check for ideological gap
      const candidateIdx = Math.floor(prng() * n);
      const similarity = calculateIdeologicalSimilarity(source, agents[candidateIdx]);
      if (similarity < 0.1) {
        targetIdx = candidateIdx;
      } else {
        targetIdx = candidateIdx;
      }
    } else if (modeRoll < 0.45 + adversaryRatio + 0.23 && hubIndices.size > 0) {
      // Preferential attachment to influencer
      const hubsArray = Array.from(hubIndices);
      targetIdx = hubsArray[Math.floor(prng() * hubsArray.length)];
    } else {
      // Random weak tie
      targetIdx = Math.floor(prng() * n);
    }

    if (targetIdx === -1 || targetIdx === sourceIdx) continue;
    const target = agents[targetIdx];

    if (graph.hasEdge(source.id, target.id)) continue;

    // Relationship attributes computation
    const ideologicalSim = calculateIdeologicalSimilarity(source, target);

    let relationshipType: RelationshipType = 'PEER';
    let trustScore = 0.50;
    let relationshipDirection: 'DIRECTED' | 'MUTUAL' | 'ASYMMETRIC' = 'DIRECTED';

    if (ideologicalSim < -0.35) {
      relationshipType = 'ADVERSARY';
      trustScore = Math.round((0.15 + prng() * 0.30) * 100) / 100;
      relationshipDirection = 'ASYMMETRIC';
    } else if (hubIndices.has(sourceIdx) && !hubIndices.has(targetIdx)) {
      relationshipType = 'INFLUENCER_FOLLOWER';
      trustScore = Math.round((0.45 + prng() * 0.40) * 100) / 100;
      relationshipDirection = 'DIRECTED';
    } else if (source.role === target.role || source.demographics.occupation === target.demographics.occupation) {
      relationshipType = 'COLLEAGUE';
      trustScore = Math.round((0.60 + prng() * 0.35) * 100) / 100;
      relationshipDirection = 'MUTUAL';
    } else if (ideologicalSim > 0.40) {
      relationshipType = 'PEER';
      trustScore = Math.round((0.55 + prng() * 0.40) * 100) / 100;
      relationshipDirection = 'MUTUAL';
    } else {
      relationshipType = 'ACQUAINTANCE';
      trustScore = Math.round((0.35 + prng() * 0.35) * 100) / 100;
      relationshipDirection = 'DIRECTED';
    }

    // Directional Influence strength: driven by source influence & extraversion, modulated by target stubbornness
    const rawInfluence = source.influenceScore * 0.60 + source.psychometrics.extraversion * 0.40;
    const resistance = target.stubbornness * 0.50;
    const influenceStrength = Math.round(Math.max(0.05, Math.min(0.98, rawInfluence * (1 - resistance) + prng() * 0.15)) * 100) / 100;

    // Interaction frequency: 1 to 10
    const interactionFrequency = Math.max(1, Math.min(10, Math.round(1 + trustScore * 6 + prng() * 3)));

    // Edge composite weight
    const weight = Math.round((trustScore * 0.45 + influenceStrength * 0.35 + (interactionFrequency / 10) * 0.20) * 100) / 100;

    const edge: GraphEdge = {
      source: source.id,
      target: target.id,
      relationshipType,
      weight,
      trustScore,
      influenceStrength,
      ideologicalSimilarity: ideologicalSim,
      interactionFrequency,
      relationshipDirection,
    };

    const added = graph.addEdge(edge);
    if (added) {
      createdEdgesCount++;

      // If relationship is MUTUAL (e.g. close PEER or COLLEAGUE), add reciprocal reverse edge with 65% probability
      if (relationshipDirection === 'MUTUAL' && prng() < 0.65 && !graph.hasEdge(target.id, source.id) && createdEdgesCount < targetEdgeCount) {
        const reverseInfluence = Math.round(Math.max(0.05, Math.min(0.98, target.influenceScore * 0.6 + prng() * 0.2)) * 100) / 100;
        const reciprocalEdge: GraphEdge = {
          source: target.id,
          target: source.id,
          relationshipType,
          weight: Math.round((trustScore * 0.5 + reverseInfluence * 0.3 + (interactionFrequency / 10) * 0.2) * 100) / 100,
          trustScore: Math.round(Math.max(0.1, Math.min(0.95, trustScore + (prng() * 0.2 - 0.1))) * 100) / 100,
          influenceStrength: reverseInfluence,
          ideologicalSimilarity: ideologicalSim,
          interactionFrequency,
          relationshipDirection: 'MUTUAL',
        };
        if (graph.addEdge(reciprocalEdge)) {
          createdEdgesCount++;
        }
      }
    }
  }

  return graph;
}

/**
 * Generates and saves the full social network for a simulation into PostgreSQL.
 */
export async function generateAndPersistNetwork(options: GenerateNetworkOptions): Promise<NetworkGenerationResult> {
  const { simulationId, agents, targetAverageDegree = 7, seed = 42, adversaryRatio = 0.22 } = options;

  let agentList = agents;
  if (!agentList || agentList.length === 0) {
    const dbAgents = await prisma.agent.findMany({ where: { simulationId } });
    if (dbAgents.length === 0) {
      throw new Error(`Cannot generate network for simulation ${simulationId}: No agents found`);
    }
    agentList = dbAgents.map((a) => ({
      id: a.id,
      name: a.name,
      avatarSeed: a.avatarSeed,
      role: a.role,
      archetype: a.archetype,
      demographics: JSON.parse(a.demographics || '{}'),
      psychometrics: JSON.parse(a.psychometrics || '{}'),
      beliefs: JSON.parse(a.beliefs || '[]'),
      motivations: JSON.parse(a.motivations || '[]'),
      goals: JSON.parse(a.goals || '[]'),
      baselineSentiment: a.baselineSentiment,
      currentSentiment: a.currentSentiment,
      currentStance: a.currentStance,
      stubbornness: a.stubbornness,
      influenceScore: a.influenceScore,
    }));
  }

  // 1. Build in-memory graph
  const graph = buildSocialGraph(agentList, targetAverageDegree, seed, adversaryRatio);

  // 2. Compute full diagnostic report
  const analysis = analyzeNetwork(graph);

  // 3. Batch save edges into PostgreSQL
  const allEdges = graph.getAllEdges();
  const savedCount = await saveRelationshipsBatch(simulationId, allEdges);

  // 4. Update simulation parameters with network metrics
  const sim = await prisma.simulation.findUnique({ where: { id: simulationId } });
  if (sim) {
    let existingParams: Record<string, unknown> = {};
    try {
      existingParams = JSON.parse(sim.parameters || '{}');
    } catch {
      existingParams = {};
    }

    const updatedParams = {
      ...existingParams,
      network: {
        density: analysis.density,
        averageDegree: analysis.averageDegree,
        clusteringCoefficient: analysis.averageClusteringCoefficient,
        communitiesCount: analysis.communitiesCount,
        connectedComponents: analysis.connectedComponentsCount,
        largestComponentRatio: analysis.largestComponentRatio,
      },
    };

    await prisma.simulation.update({
      where: { id: simulationId },
      data: {
        parameters: JSON.stringify(updatedParams),
        status: 'READY',
      },
    });
  }

  return {
    simulationId,
    totalAgents: agentList.length,
    totalRelationships: allEdges.length,
    graph,
    analysis,
    savedCount,
  };
}

/**
 * Persists an array of graph edges into PostgreSQL in transaction chunks, enforcing uniqueness.
 */
export async function saveRelationshipsBatch(
  simulationId: string,
  edges: GraphEdge[],
  batchSize: number = 250
): Promise<number> {
  let savedTotal = 0;

  // Filter out any invalid self-loops
  const validEdges = edges.filter(e => e.source !== e.target);

  // Deduplicate in memory before database write
  const seenPairs = new Set<string>();
  const uniqueEdges: GraphEdge[] = [];

  for (const e of validEdges) {
    const key = `${e.source}->${e.target}`;
    if (!seenPairs.has(key)) {
      seenPairs.add(key);
      uniqueEdges.push(e);
    }
  }

  const existingEdgeCount = await prisma.agentRelationship.count({ where: { simulationId } });

  for (let i = 0; i < uniqueEdges.length; i += batchSize) {
    const chunk = uniqueEdges.slice(i, i + batchSize);

    if (existingEdgeCount === 0) {
      await prisma.agentRelationship.createMany({
        data: chunk.map((e) => ({
          simulationId,
          sourceAgentId: e.source,
          targetAgentId: e.target,
          relationshipType: e.relationshipType,
          weight: e.weight,
          trustScore: e.trustScore,
          influenceStrength: e.influenceStrength,
          ideologicalSimilarity: e.ideologicalSimilarity,
          interactionFrequency: e.interactionFrequency,
          relationshipDirection: e.relationshipDirection,
        })),
        skipDuplicates: true,
      });
    } else {
      await Promise.all(
        chunk.map((e) =>
          prisma.agentRelationship.upsert({
            where: {
              simulationId_sourceAgentId_targetAgentId: {
                simulationId,
                sourceAgentId: e.source,
                targetAgentId: e.target,
              },
            },
            update: {
              relationshipType: e.relationshipType,
              weight: e.weight,
              trustScore: e.trustScore,
              influenceStrength: e.influenceStrength,
              ideologicalSimilarity: e.ideologicalSimilarity,
              interactionFrequency: e.interactionFrequency,
              relationshipDirection: e.relationshipDirection,
            },
            create: {
              simulationId,
              sourceAgentId: e.source,
              targetAgentId: e.target,
              relationshipType: e.relationshipType,
              weight: e.weight,
              trustScore: e.trustScore,
              influenceStrength: e.influenceStrength,
              ideologicalSimilarity: e.ideologicalSimilarity,
              interactionFrequency: e.interactionFrequency,
              relationshipDirection: e.relationshipDirection,
            },
          })
        )
      );
    }

    savedTotal += chunk.length;
  }

  return savedTotal;
}

export const generateSocialNetwork = generateAndPersistNetwork;
