import { ScheduledInteraction, DialogueAct } from './simulation-schemas';

export interface SchedulerAgent {
  id: string;
  name: string;
  role: string;
  archetype: string;
  influenceScore: number;
  currentSentiment: number;
  currentStance: string;
  stubbornness: number;
  beliefs: string[];
}

export interface SchedulerRelationship {
  id: string;
  sourceAgentId: string;
  targetAgentId: string;
  relationshipType: string;
  weight: number;
  trustScore: number;
  influenceStrength: number;
  ideologicalSimilarity: number;
  interactionFrequency: number;
}

export interface RecentInteractionHistory {
  senderId: string;
  recipientId?: string | null;
  roundNumber: number;
}

export interface ScheduleOptions {
  roundNumber: number;
  totalRounds: number;
  domain?: string;
  scenarioPrompt?: string;
  seed?: number;
  targetInteractionCount?: number;
}

/**
 * Deterministic pseudo-random number generator (Mulberry32) for reproducible scheduling.
 */
function createPrng(seed: number = 42) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Extract distinct relevant debate topics from agent beliefs and domain.
 */
function extractTopics(agents: SchedulerAgent[], domain: string = 'Policy & Economics'): string[] {
  const topicSet = new Set<string>();
  topicSet.add('economic_viability');
  topicSet.add('fairness_and_equity');
  topicSet.add('implementation_timeline');
  topicSet.add('stakeholder_impact');

  for (const agent of agents) {
    for (const belief of agent.beliefs || []) {
      const words = belief.toLowerCase().split(/\s+/).filter((w) => w.length > 5);
      if (words.length > 0) {
        topicSet.add(words[0].replace(/[^a-z0-9_]/g, ''));
      }
    }
  }

  const topics = Array.from(topicSet).filter((t) => t.length > 2);
  return topics.length > 0 ? topics : ['general_assessment', 'practical_feasibility'];
}

/**
 * Selects an appropriate dialogue act based on the edge relationship attributes.
 */
function selectDialogueAct(
  relationship: SchedulerRelationship,
  sourceAgent: SchedulerAgent,
  targetAgent: SchedulerAgent,
  randomVal: number
): DialogueAct {
  const { relationshipType, ideologicalSimilarity, trustScore, influenceStrength } = relationship;

  // Adversarial or ideological polarity triggers debate and disagreement
  if (relationshipType === 'ADVERSARY' || ideologicalSimilarity < -0.3) {
    return randomVal < 0.60 ? 'DISAGREEMENT' : 'DEBATE';
  }

  // Strong influence with high trust triggers evidence sharing or questioning
  if (influenceStrength >= 0.7 && trustScore >= 0.6) {
    return randomVal < 0.50 ? 'EVIDENCE_SHARING' : 'QUESTIONING';
  }

  // High trust and ideological alignment triggers agreement or evidence reinforcement
  if (trustScore >= 0.65 && ideologicalSimilarity > 0.25) {
    return randomVal < 0.55 ? 'AGREEMENT' : 'EVIDENCE_SHARING';
  }

  // Skeptical peers debate or question
  if (sourceAgent.stubbornness > 0.7 || targetAgent.stubbornness > 0.7) {
    return randomVal < 0.50 ? 'DEBATE' : 'QUESTIONING';
  }

  // Default distribution for general social ties
  if (randomVal < 0.30) return 'DEBATE';
  if (randomVal < 0.55) return 'EVIDENCE_SHARING';
  if (randomVal < 0.80) return 'QUESTIONING';
  return 'AGREEMENT';
}

/**
 * Intelligent Agent Interaction Scheduler.
 * Schedules realistic, sparse interactions across social graph edges.
 * Prevents over-selecting popular agents and guarantees inclusion of peripheral voices.
 */
export function scheduleRoundInteractions(
  agents: SchedulerAgent[],
  relationships: SchedulerRelationship[],
  history: RecentInteractionHistory[] = [],
  options: ScheduleOptions
): ScheduledInteraction[] {
  const { roundNumber, seed, domain, targetInteractionCount } = options;
  const rng = createPrng(seed !== undefined ? seed + roundNumber * 7919 : Date.now() + roundNumber * 101);

  if (agents.length === 0) return [];

  // Map agents by ID for fast lookup
  const agentMap = new Map<string, SchedulerAgent>();
  for (const agent of agents) {
    agentMap.set(agent.id, agent);
  }

  // Build adjacency map: sourceAgentId -> list of outbound relationships
  const edgeMap = new Map<string, SchedulerRelationship[]>();
  for (const rel of relationships) {
    if (!edgeMap.has(rel.sourceAgentId)) {
      edgeMap.set(rel.sourceAgentId, []);
    }
    edgeMap.get(rel.sourceAgentId)!.push(rel);
  }

  // Track historical participation count to prevent starvation
  const participationCount = new Map<string, number>();
  for (const agent of agents) {
    participationCount.set(agent.id, 0);
  }
  for (const item of history) {
    participationCount.set(item.senderId, (participationCount.get(item.senderId) || 0) + 1);
    if (item.recipientId) {
      participationCount.set(item.recipientId, (participationCount.get(item.recipientId) || 0) + 1);
    }
  }

  const topics = extractTopics(agents, domain);
  const scheduled: ScheduledInteraction[] = [];
  const scheduledPairKeys = new Set<string>();

  // Determine target interaction count: match full cohort size so all agents participate each round
  const defaultTarget = Math.max(3, agents.length);
  const targetCount = targetInteractionCount || defaultTarget;

  // 1. Identify top influencers for potential broadcast (at most 1 broadcast per round)
  const sortedInfluencers = [...agents].sort((a, b) => b.influenceScore - a.influenceScore);
  const topInfluencer = sortedInfluencers[0];
  if (topInfluencer && topInfluencer.influenceScore >= 0.75 && rng() < 0.40) {
    const topic = topics[Math.floor(rng() * topics.length)];
    scheduled.push({
      dialogueAct: 'PUBLIC_BROADCAST',
      interactionType: 'PUBLIC_BROADCAST',
      senderId: topInfluencer.id,
      topic,
      influenceStrength: topInfluencer.influenceScore,
    });
    scheduledPairKeys.add(`${topInfluencer.id}:BROADCAST`);
    participationCount.set(topInfluencer.id, (participationCount.get(topInfluencer.id) || 0) + 1);
  }

  // 2. Prioritize quieter/peripheral agents who haven't participated much recently
  const agentPriority = [...agents].sort((a, b) => {
    const pA = participationCount.get(a.id) || 0;
    const pB = participationCount.get(b.id) || 0;
    if (pA !== pB) return pA - pB; // Least participated first
    return rng() - 0.5;
  });

  // 3. Schedule dyadic interactions along existing social edges
  for (const sourceAgent of agentPriority) {
    if (scheduled.length >= targetCount) break;

    const availableEdges = edgeMap.get(sourceAgent.id) || [];
    if (availableEdges.length === 0) {
      // Isolated or peripheral agent with no outbound edges: internal deliberation reflection
      const pairKey = `${sourceAgent.id}:INTERNAL`;
      if (!scheduledPairKeys.has(pairKey)) {
        const topic = topics[Math.floor(rng() * topics.length)];
        scheduled.push({
          dialogueAct: 'INTERNAL_DELIBERATION',
          interactionType: 'INTERNAL_DELIBERATION',
          senderId: sourceAgent.id,
          topic,
        });
        scheduledPairKeys.add(pairKey);
        participationCount.set(sourceAgent.id, (participationCount.get(sourceAgent.id) || 0) + 1);
      }
      continue;
    }

    // Sort edges: prioritize ties with higher frequency or un-contacted partners
    const shuffledEdges = [...availableEdges].sort((a, b) => {
      const pTargetA = participationCount.get(a.targetAgentId) || 0;
      const pTargetB = participationCount.get(b.targetAgentId) || 0;
      if (pTargetA !== pTargetB) return pTargetA - pTargetB; // Partner who participated less
      return rng() - 0.5;
    });

    for (const rel of shuffledEdges) {
      const targetAgent = agentMap.get(rel.targetAgentId);
      if (!targetAgent) continue;

      const pairKey = `${sourceAgent.id}->${targetAgent.id}`;
      const reverseKey = `${targetAgent.id}->${sourceAgent.id}`;

      // Prevent duplicate interactions in the same round
      if (scheduledPairKeys.has(pairKey) || scheduledPairKeys.has(reverseKey)) continue;

      const act = selectDialogueAct(rel, sourceAgent, targetAgent, rng());
      const topic = topics[Math.floor(rng() * topics.length)];

      scheduled.push({
        dialogueAct: act,
        interactionType: 'DYADIC_CONVERSATION',
        senderId: sourceAgent.id,
        recipientId: targetAgent.id,
        topic,
        relationshipWeight: rel.weight,
        trustScore: rel.trustScore,
        influenceStrength: rel.influenceStrength,
        ideologicalSimilarity: rel.ideologicalSimilarity,
      });

      scheduledPairKeys.add(pairKey);
      participationCount.set(sourceAgent.id, (participationCount.get(sourceAgent.id) || 0) + 1);
      participationCount.set(targetAgent.id, (participationCount.get(targetAgent.id) || 0) + 1);
      break; // Move to next source agent to maintain distributed participation
    }

    // Ensure every agent still participates even if all outbound edges were already paired
    const sourceScheduled = scheduled.some((s) => s.senderId === sourceAgent.id);
    if (!sourceScheduled && scheduled.length < targetCount) {
      const pairKey = `${sourceAgent.id}:INTERNAL`;
      if (!scheduledPairKeys.has(pairKey)) {
        const topic = topics[Math.floor(rng() * topics.length)];
        scheduled.push({
          dialogueAct: 'INTERNAL_DELIBERATION',
          interactionType: 'INTERNAL_DELIBERATION',
          senderId: sourceAgent.id,
          topic,
        });
        scheduledPairKeys.add(pairKey);
        participationCount.set(sourceAgent.id, (participationCount.get(sourceAgent.id) || 0) + 1);
      }
    }
  }

  // 4. Fill remaining quota if needed without violating duplicate constraints
  if (scheduled.length < targetCount && relationships.length > 0) {
    const candidateEdges = [...relationships].sort(() => rng() - 0.5);
    for (const rel of candidateEdges) {
      if (scheduled.length >= targetCount) break;
      const source = agentMap.get(rel.sourceAgentId);
      const target = agentMap.get(rel.targetAgentId);
      if (!source || !target) continue;

      const pairKey = `${source.id}->${target.id}`;
      if (scheduledPairKeys.has(pairKey)) continue;

      const act = selectDialogueAct(rel, source, target, rng());
      const topic = topics[Math.floor(rng() * topics.length)];

      scheduled.push({
        dialogueAct: act,
        interactionType: 'DYADIC_CONVERSATION',
        senderId: source.id,
        recipientId: target.id,
        topic,
        relationshipWeight: rel.weight,
        trustScore: rel.trustScore,
        influenceStrength: rel.influenceStrength,
        ideologicalSimilarity: rel.ideologicalSimilarity,
      });
      scheduledPairKeys.add(pairKey);
    }
  }

  return scheduled;
}

