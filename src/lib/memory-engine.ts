import { prisma } from './prisma';
import {
  MemoryCategory,
  MemoryType,
  MemoryExtraction,
  MemoryRetrievalQuery,
} from './memory-schemas';

export interface CreateMemoryParams {
  simulationId: string;
  agentId: string;
  roundNumber: number;
  category: MemoryCategory;
  memoryType?: MemoryType;
  content: string;
  salience: number; // 0.0 to 1.0
  emotionalValence?: number; // -1.0 to 1.0
  sentimentShift?: number; // -1.0 to 1.0
  topic?: string;
  counterpartAgentId?: string | null;
  interactionId?: string | null;
  isPreserved?: boolean;
}

export interface RetrievedMemory {
  id: string;
  category: MemoryCategory;
  memoryType: string;
  content: string;
  roundNumber: number;
  salience: number;
  emotionalValence: number;
  sentimentShift: number;
  topic: string;
  counterpartAgentId: string | null;
  interactionId: string | null;
  accessCount: number;
  score: number; // Computed hybrid relevance score
}

export interface BeliefUpdateEvaluation {
  shifted: boolean;
  sentimentDelta: number;
  newSentiment: number;
  rationale: string;
  newBeliefRecorded?: string;
}

/**
 * Calculates word-level semantic overlap score in [0, 1].
 */
export function calculateTextRelevance(textA: string, textB: string): number {
  if (!textA || !textB) return 0;

  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, '')
        .split(/\s+/)
        .filter((w) => w.length > 2)
    );

  const wordsA = tokenize(textA);
  const wordsB = tokenize(textB);

  if (wordsA.size === 0 || wordsB.size === 0) return 0;

  let intersection = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) intersection++;
  }

  return Math.min(1.0, (intersection * 2) / (wordsA.size + wordsB.size));
}

/**
 * Persists an agent memory in PostgreSQL with deduplication check and max limits enforcement.
 */
export async function createAgentMemory(params: CreateMemoryParams) {
  const {
    simulationId,
    agentId,
    roundNumber,
    category,
    memoryType = 'INTERACTION',
    content,
    salience,
    emotionalValence = 0.0,
    sentimentShift = 0.0,
    topic = 'general',
    counterpartAgentId = null,
    interactionId = null,
    isPreserved = salience >= 0.85,
  } = params;

  // 1. Check for near-duplicate recent memory for same agent, topic, and counterpart
  const recentDuplicate = await prisma.agentMemory.findFirst({
    where: {
      simulationId,
      agentId,
      category,
      topic: { equals: topic, mode: 'insensitive' },
      counterpartAgentId: counterpartAgentId || undefined,
      roundNumber: { in: [roundNumber, Math.max(0, roundNumber - 1)] },
    },
  });

  if (recentDuplicate) {
    // Merge: update salience and reinforce access count rather than creating duplicate
    return prisma.agentMemory.update({
      where: { id: recentDuplicate.id },
      data: {
        content: content.length > recentDuplicate.content.length ? content : recentDuplicate.content,
        salience: Math.min(1.0, Math.max(recentDuplicate.salience, salience) + 0.05),
        accessCount: { increment: 1 },
        lastAccessedRound: roundNumber,
      },
    });
  }

  // 2. Create new memory
  const memory = await prisma.agentMemory.create({
    data: {
      simulationId,
      agentId,
      roundNumber,
      category,
      memoryType,
      content,
      salience: Math.max(0.0, Math.min(1.0, salience)),
      emotionalValence: Math.max(-1.0, Math.min(1.0, emotionalValence)),
      sentimentShift: Math.max(-1.0, Math.min(1.0, sentimentShift)),
      topic: topic.toLowerCase().trim(),
      counterpartAgentId,
      interactionId,
      isPreserved,
    },
  });

  // 3. Enforce memory limits if needed
  await pruneAgentMemories(agentId, simulationId, 40);

  return memory;
}

/**
 * Hybrid Memory Retrieval Engine.
 * Combines metadata filtering, exponential recency decay, salience, counterpart social affinity, and topic matching.
 */
export async function retrieveAgentMemories(query: MemoryRetrievalQuery): Promise<RetrievedMemory[]> {
  const {
    agentId,
    simulationId,
    currentRound,
    contextQuery,
    topic,
    counterpartAgentId,
    limit = 6,
    minSalience = 0.10,
    categories,
  } = query;

  // Strict agent & simulation isolation in database query
  const rawMemories = await prisma.agentMemory.findMany({
    where: {
      agentId,
      simulationId,
      category: categories ? { in: categories } : undefined,
    },
  });

  if (rawMemories.length === 0) return [];

  const scored: RetrievedMemory[] = [];
  const memoryIdsToUpdate: string[] = [];

  for (const m of rawMemories) {
    // 1. Recency Decay: exponential decay e^(-lambda * deltaRounds)
    const deltaRounds = Math.max(0, currentRound - m.roundNumber);
    const recency = m.isPreserved ? 1.0 : Math.exp(-0.15 * deltaRounds);

    // 2. Salience (Importance)
    const salience = m.salience;

    // 3. Semantic / Context Relevance
    let semanticRelevance = 0.15; // baseline
    if (contextQuery || topic) {
      const matchA = contextQuery ? calculateTextRelevance(m.content, contextQuery) : 0;
      const matchB = topic ? (m.topic.toLowerCase() === topic.toLowerCase() ? 0.75 : 0) : 0;
      semanticRelevance = Math.max(matchA, matchB, 0.15);
    }

    // 4. Social Counterpart Boost: +0.35 if this memory explicitly involves the target counterpart
    const isCounterpartMatch =
      Boolean(counterpartAgentId) &&
      Boolean(m.counterpartAgentId) &&
      m.counterpartAgentId === counterpartAgentId;
    const socialMatch = isCounterpartMatch ? 0.40 : 0.0;

    // 5. Access frequency micro-boost
    const accessBoost = Math.min(0.15, m.accessCount * 0.03);

    // Composite Score: [0, 1]
    const compositeScore =
      0.30 * salience +
      0.25 * recency +
      0.25 * semanticRelevance +
      0.15 * socialMatch +
      0.05 * accessBoost;

    if (m.salience >= minSalience || m.isPreserved || isCounterpartMatch) {
      scored.push({
        id: m.id,
        category: m.category as MemoryCategory,
        memoryType: m.memoryType,
        content: m.content,
        roundNumber: m.roundNumber,
        salience: m.salience,
        emotionalValence: m.emotionalValence,
        sentimentShift: m.sentimentShift,
        topic: m.topic,
        counterpartAgentId: m.counterpartAgentId,
        interactionId: m.interactionId,
        accessCount: m.accessCount,
        score: Math.round(compositeScore * 1000) / 1000,
      });

      memoryIdsToUpdate.push(m.id);
    }
  }

  // Sort by composite relevance score descending
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

/**
 * Prunes low-value memories when agent exceeds max memory capacity.
 * Preserved memories (milestones / high salience >= 0.85) are protected.
 */
export async function pruneAgentMemories(
  agentId: string,
  simulationId: string,
  maxCapacity: number = 30
): Promise<number> {
  const count = await prisma.agentMemory.count({
    where: { agentId, simulationId },
  });

  if (count <= maxCapacity) return 0;

  const excess = count - maxCapacity;

  // Find lowest salience non-preserved memories
  const candidates = await prisma.agentMemory.findMany({
    where: {
      agentId,
      simulationId,
      isPreserved: false,
    },
    orderBy: [
      { salience: 'asc' },
      { roundNumber: 'asc' },
    ],
    take: excess,
  });

  if (candidates.length === 0) return 0;

  const idsToDelete = candidates.map((c) => c.id);
  const deleted = await prisma.agentMemory.deleteMany({
    where: { id: { in: idsToDelete } },
  });

  return deleted.count;
}

/**
 * Evaluates whether an agent shifts their opinion / belief based on incoming interaction evidence,
 * prior memories, trust in counterpart, and inherent stubbornness.
 */
export async function evaluateBeliefUpdate(params: {
  simulationId: string;
  agentId: string;
  counterpartId: string;
  roundNumber: number;
  incomingArgument: string;
  argumentTopic: string;
  argumentSalience: number; // 0 to 1
  argumentDirection: number; // -1.0 to 1.0 (proposed sentiment direction)
  trustScore: number; // 0 to 1
}): Promise<BeliefUpdateEvaluation> {
  const {
    simulationId,
    agentId,
    counterpartId,
    roundNumber,
    incomingArgument,
    argumentTopic,
    argumentSalience,
    argumentDirection,
    trustScore,
  } = params;

  // 1. Fetch current agent profile
  const agent = await prisma.agent.findUnique({
    where: { id: agentId },
  });

  if (!agent) {
    throw new Error(`Agent ${agentId} not found`);
  }

  // 2. Retrieve past memories regarding this topic or counterpart
  const pastMemories = await retrieveAgentMemories({
    agentId,
    simulationId,
    currentRound: roundNumber,
    topic: argumentTopic,
    counterpartAgentId: counterpartId,
    limit: 5,
  });

  // Check if agent has already encountered this exact argument (repetition resistance)
  const isRepeatedArgument = pastMemories.some(
    (m) => calculateTextRelevance(m.content, incomingArgument) > 0.70
  );

  // 3. Persuasion calculation
  // Factors:
  // - argumentSalience (weight 0.40)
  // - trustScore in the counterpart (weight 0.35)
  // - psychometric openness (weight 0.25)
  // Modulators:
  // - stubbornness dampener (resists change)
  // - repeated claim penalty (diminishing return on repetitive arguments)
  let psychometrics = { openness: 0.5 };
  try {
    psychometrics = JSON.parse(agent.psychometrics);
  } catch {
    psychometrics = { openness: 0.5 };
  }

  const repetitionPenalty = isRepeatedArgument ? 0.35 : 1.0;
  const rawForce =
    (argumentSalience * 0.40 + trustScore * 0.35 + psychometrics.openness * 0.25) *
    repetitionPenalty;

  const resistance = agent.stubbornness * 0.75;
  const netPersuasionPressure = Math.max(0.0, rawForce - resistance);

  // Threshold: must exceed 0.25 net pressure to induce a genuine belief/sentiment shift
  if (netPersuasionPressure >= 0.25) {
    const delta = (argumentDirection - agent.currentSentiment) * netPersuasionPressure * 0.45;
    const newSentiment = Math.round(Math.max(-1.0, Math.min(1.0, agent.currentSentiment + delta)) * 100) / 100;

    let beliefsArray: string[] = [];
    try {
      beliefsArray = JSON.parse(agent.beliefs || '[]');
    } catch {
      beliefsArray = [];
    }

    const newBelief = `Updated stance on ${argumentTopic}: acknowledged that ${incomingArgument.slice(0, 75)}...`;
    beliefsArray.push(newBelief);
    if (beliefsArray.length > 8) beliefsArray.shift(); // keep top 8 active beliefs

    // Rationale without hidden chain-of-thought
    const rationale = `Adopted belief adjustment toward ${argumentDirection > 0 ? 'support' : 'skepticism'} due to credible evidence from trusted peer (${trustScore.toFixed(2)} trust).`;

    // Persist updated agent stance and beliefs in PostgreSQL
    await prisma.agent.update({
      where: { id: agentId },
      data: {
        currentSentiment: newSentiment,
        beliefs: JSON.stringify(beliefsArray),
        currentStance: newBelief,
      },
    });

    // Record formal BELIEF memory
    await createAgentMemory({
      simulationId,
      agentId,
      roundNumber,
      category: 'BELIEF',
      memoryType: 'REFLECTION',
      content: newBelief,
      salience: Math.min(1.0, argumentSalience + 0.1),
      emotionalValence: delta > 0 ? 0.4 : -0.4,
      sentimentShift: Math.round(delta * 100) / 100,
      topic: argumentTopic,
      counterpartAgentId: counterpartId,
      isPreserved: true, // Milestone belief update
    });

    return {
      shifted: true,
      sentimentDelta: Math.round(delta * 100) / 100,
      newSentiment,
      rationale,
      newBeliefRecorded: newBelief,
    };
  }

  // Skepticism maintained
  const rationale = isRepeatedArgument
    ? `Dismissed repeated claim from counterpart; prior experience already accounted for.`
    : `Evaluated argument with high stubbornness (${agent.stubbornness.toFixed(2)}) and maintained baseline skepticism.`;

  // Record social observation memory without changing belief
  await createAgentMemory({
    simulationId,
    agentId,
    roundNumber,
    category: 'SOCIAL',
    memoryType: 'OBSERVATION',
    content: `Counterpart argued "${incomingArgument.slice(0, 80)}", but did not present sufficient proof to override current stance.`,
    salience: Math.round(argumentSalience * 0.5 * 100) / 100,
    emotionalValence: -0.1,
    topic: argumentTopic,
    counterpartAgentId: counterpartId,
  });

  return {
    shifted: false,
    sentimentDelta: 0,
    newSentiment: agent.currentSentiment,
    rationale,
  };
}
