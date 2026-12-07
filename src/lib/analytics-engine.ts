import { prisma } from './prisma';
import { getModel, MODELS, FALLBACK_MODEL, withRetry, hasLlmApiKey, getActiveUserLlm, runWithUserLlm } from './gemini';
import { getUserLlmConfig } from './user-llm';
import {
  FrictionCategory,
  FrictionPoint,
  InfluencerMetric,
  IntelligenceReport,
  IntelligenceReportSchema,
  OpinionShift,
  OpportunityOrRisk,
  PersuasionResister,
  PrecedingInteraction,
  SentimentDistribution,
  SentimentTrajectory,
  StrategicRecommendation,
  CommunityPolarization,
} from './analytics-schemas';
import { detectCommunities, SocialGraph } from './network-algorithms';
import { RelationshipType } from './types';

/**
 * Computes deterministic sentiment distribution and polarization metrics.
 */
export function calculateSentimentMetrics(sentiments: number[]): SentimentDistribution {
  const n = sentiments.length;
  if (n === 0) {
    return {
      supportiveCount: 0,
      supportivePct: 0,
      neutralCount: 0,
      neutralPct: 0,
      opposedCount: 0,
      opposedPct: 0,
      averageSentiment: 0,
      variance: 0,
      standardDeviation: 0,
      polarizationIndex: 0,
    };
  }

  let supportive = 0;
  let neutral = 0;
  let opposed = 0;
  let sum = 0;

  for (const s of sentiments) {
    sum += s;
    if (s >= 0.20) supportive++;
    else if (s <= -0.20) opposed++;
    else neutral++;
  }

  const avg = sum / n;
  const variance = sentiments.reduce((acc, s) => acc + Math.pow(s - avg, 2), 0) / n;
  const stdDev = Math.sqrt(variance);

  const pPos = supportive / n;
  const pNeg = opposed / n;
  const pNeu = neutral / n;

  // Polarization index: peaks when population splits into equal opposing factions with low neutral center
  const polarization = Math.min(1.0, 4.0 * pPos * pNeg * (1.0 - 0.5 * pNeu));

  // Largest-remainder rounding in tenths of a percent so percentages always sum to 100.0%
  const rawTenths = [pPos * 1000, pNeu * 1000, pNeg * 1000];
  const flooredTenths = rawTenths.map((v) => Math.floor(v));
  const remTenths = 1000 - (flooredTenths[0] + flooredTenths[1] + flooredTenths[2]);
  const order = rawTenths
    .map((v, idx) => ({ idx, frac: v - flooredTenths[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remTenths; i++) {
    flooredTenths[order[i % order.length].idx]++;
  }

  return {
    supportiveCount: supportive,
    supportivePct: flooredTenths[0] / 10,
    neutralCount: neutral,
    neutralPct: flooredTenths[1] / 10,
    opposedCount: opposed,
    opposedPct: flooredTenths[2] / 10,
    averageSentiment: Math.round(avg * 100) / 100,
    variance: Math.round(variance * 1000) / 1000,
    standardDeviation: Math.round(stdDev * 1000) / 1000,
    polarizationIndex: Math.round(polarization * 100) / 100,
  };
}

/**
 * Computes normalized consensus score C in [0, 1].
 */
export function computeConsensusScore(
  stdDev: number,
  supportivePct: number,
  opposedPct: number
): number {
  // StdDev on [-1, 1] bounded by 1.0
  const dispersionPenalty = Math.max(0.0, 1.0 - stdDev);
  const factionBalance = Math.min(supportivePct, opposedPct) / 100.0;
  const factionPenalty = 1.0 - 1.5 * factionBalance;

  return Math.round(Math.max(0.0, Math.min(1.0, dispersionPenalty * factionPenalty)) * 100) / 100;
}

export function sentimentToStanceCategory(sentiment: number): 'SUPPORTIVE' | 'NEUTRAL' | 'OPPOSED' {
  if (sentiment >= 0.20) return 'SUPPORTIVE';
  if (sentiment <= -0.20) return 'OPPOSED';
  return 'NEUTRAL';
}

/**
 * Extracts a complete quote without cutting off mid-sentence.
 * Takes the primary spoken message (before [Argument]/[Evidence] tags) and,
 * if longer than maxChars, trims cleanly at the last sentence boundary.
 */
export function extractCompleteQuote(rawContent: string, maxChars: number = 400): string {
  const primary = (rawContent || '').split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
  if (!primary) return '';
  if (primary.length <= maxChars) return primary;

  const slice = primary.slice(0, maxChars);
  const lastSentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastSentenceEnd >= 40) {
    return slice.slice(0, lastSentenceEnd + 1).trim();
  }
  const lastWordBoundary = slice.lastIndexOf(' ');
  return `${(lastWordBoundary > 40 ? slice.slice(0, lastWordBoundary) : slice).trim()}... [excerpt]`;
}

/**
 * Evaluates individual agent sentiment trajectories, mind changers, and persuasion resisters.
 * Never counts zero/negligible sentiment delta (< 0.05) as an opinion change.
 */
export function analyzeOpinionEvolution(
  agents: Array<{
    id: string;
    name: string;
    role: string;
    archetype: string;
    baselineSentiment: number;
    currentSentiment: number;
    currentStance: string;
    stubbornness: number;
  }>,
  interactions: Array<{
    id: string;
    round: { roundNumber: number };
    senderId: string;
    sender: { name: string; role: string };
    recipientId: string | null;
    interactionType: string;
    content: string;
    decisionRationale: string;
    recipientSentimentDelta: number;
  }>
): {
  mindChangers: OpinionShift[];
  withinStanceSentimentShifts: OpinionShift[];
  unchangedCount: number;
  persuasionResisters: PersuasionResister[];
  mostInfluentialInteractions: PrecedingInteraction[];
} {
  const mindChangers: OpinionShift[] = [];
  const withinStanceSentimentShifts: OpinionShift[] = [];
  const persuasionResisters: PersuasionResister[] = [];

  // Group incoming interactions by recipientId
  const interactionsByRecipient = new Map<string, typeof interactions>();
  for (const inter of interactions) {
    if (!inter.recipientId) continue;
    if (!interactionsByRecipient.has(inter.recipientId)) {
      interactionsByRecipient.set(inter.recipientId, []);
    }
    interactionsByRecipient.get(inter.recipientId)!.push(inter);
  }

  for (const agent of agents) {
    const delta = Math.round((agent.currentSentiment - agent.baselineSentiment) * 100) / 100;
    const initialStance = sentimentToStanceCategory(agent.baselineSentiment);
    const finalStance = sentimentToStanceCategory(agent.currentSentiment);
    const shiftedCategory = initialStance !== finalStance;

    const incoming = interactionsByRecipient.get(agent.id) || [];
    const acceptedCount = incoming.filter((i) => Math.abs(i.recipientSentimentDelta) >= 0.05).length;
    const rejectedCount = incoming.length - acceptedCount;

    // Preceding interactions that directly contributed to this agent's change
    const preceding: PrecedingInteraction[] = incoming
      .filter((i) => Math.abs(i.recipientSentimentDelta) > 0.0)
      .slice(0, 5)
      .map((i) => ({
        interactionId: i.id,
        roundNumber: i.round.roundNumber,
        senderId: i.senderId,
        senderName: i.sender.name,
        senderRole: i.sender.role,
        dialogueAct: i.interactionType,
        argumentSnippet: extractCompleteQuote(i.content, 400),
        sentimentShiftInduced: i.recipientSentimentDelta,
      }));

    // Strict Mind Changer rule: core stance category MUST change (e.g. SUPPORTIVE -> OPPOSED),
    // and sentiment delta must be non-trivial (>= 0.05).
    if (shiftedCategory && Math.abs(delta) >= 0.05) {
      const direction = delta > 0 ? 'more supportive' : 'more opposed';
      const changeExplanation =
        preceding.length > 0
          ? `Core stance changed ${initialStance} -> ${finalStance} (${delta > 0 ? '+' : ''}${delta.toFixed(2)}, ${direction}) after ${preceding.length} influential peer interaction(s).`
          : `Core stance changed ${initialStance} -> ${finalStance} (${delta > 0 ? '+' : ''}${delta.toFixed(2)}, ${direction}) during deliberation.`;

      mindChangers.push({
        agentId: agent.id,
        agentName: agent.name,
        role: agent.role,
        archetype: agent.archetype,
        initialSentiment: agent.baselineSentiment,
        finalSentiment: agent.currentSentiment,
        delta,
        shiftedCategory: true,
        fromStance: initialStance,
        toStance: finalStance,
        argumentsEncounteredCount: incoming.length,
        argumentsAcceptedCount: acceptedCount,
        argumentsRejectedCount: rejectedCount,
        changeExplanation,
        precedingInteractions: preceding,
      });
    } else if (!shiftedCategory && Math.abs(delta) >= 0.25) {
      // Track within-stance sentiment intensification separately without inflating mindChangers
      withinStanceSentimentShifts.push({
        agentId: agent.id,
        agentName: agent.name,
        role: agent.role,
        archetype: agent.archetype,
        initialSentiment: agent.baselineSentiment,
        finalSentiment: agent.currentSentiment,
        delta,
        shiftedCategory: false,
        fromStance: initialStance,
        toStance: finalStance,
        argumentsEncounteredCount: incoming.length,
        argumentsAcceptedCount: acceptedCount,
        argumentsRejectedCount: rejectedCount,
        changeExplanation: `Sentiment intensified within ${initialStance} (${delta > 0 ? '+' : ''}${delta.toFixed(2)}) without changing core stance.`,
        precedingInteractions: preceding,
      });
    }

    // Persuasion Resisters: faced debates/disagreements but held ground
    const challengesCount = incoming.filter(
      (i) => i.interactionType === 'DEBATE' || i.interactionType === 'DISAGREEMENT'
    ).length;

    if (challengesCount >= 1 && agent.stubbornness >= 0.70 && Math.abs(delta) <= 0.10) {
      persuasionResisters.push({
        agentId: agent.id,
        agentName: agent.name,
        role: agent.role,
        archetype: agent.archetype,
        stubbornness: agent.stubbornness,
        finalSentiment: agent.currentSentiment,
        challengesFaced: challengesCount,
        rationale: `Unchanged (${delta >= 0 ? '+' : ''}${delta.toFixed(2)}) despite ${challengesCount} challenge(s) due to high stubbornness (${agent.stubbornness.toFixed(2)}).`,
      });
    }
  }

  // Influential interactions across entire simulation
  const mostInfluentialInteractions: PrecedingInteraction[] = [...interactions]
    .filter((i) => Math.abs(i.recipientSentimentDelta) > 0)
    .sort((a, b) => Math.abs(b.recipientSentimentDelta) - Math.abs(a.recipientSentimentDelta))
    .slice(0, 6)
    .map((i) => ({
      interactionId: i.id,
      roundNumber: i.round.roundNumber,
      senderId: i.senderId,
      senderName: i.sender.name,
      senderRole: i.sender.role,
      dialogueAct: i.interactionType,
      argumentSnippet: i.content.slice(0, 160).replace(/\n/g, ' '),
      sentimentShiftInduced: i.recipientSentimentDelta,
    }));

  const unchangedCount = Math.max(0, agents.length - mindChangers.length);
  return {
    mindChangers,
    withinStanceSentimentShifts,
    unchangedCount,
    persuasionResisters,
    mostInfluentialInteractions,
  };
}

/**
 * Classifies objections and resistance themes across interactions into standardized friction categories.
 */
export function extractFrictionPoints(
  interactions: Array<{
    id: string;
    round: { roundNumber: number };
    sender: { name: string; role: string };
    content: string;
    interactionType: string;
    decisionRationale: string;
  }>
): FrictionPoint[] {
  const categoryKeywords: Record<FrictionCategory, string[]> = {
    ECONOMIC_AND_COST: ['cost', 'price', 'pricing', 'fee', 'toll', 'tax', 'expensive', 'revenue', 'budget', 'afford', 'financial'],
    REGULATORY_AND_LEGAL: ['law', 'legal', 'compliance', 'mandate', 'regulatory', 'oversight', 'jurisdiction', 'liability', 'enforce'],
    EQUITY_AND_ACCESSIBILITY: ['equity', 'fairness', 'unequal', 'disproportionate', 'low-income', 'accessible', 'burden', 'vulnerable'],
    OPERATIONAL_FEASIBILITY: ['timeline', 'infrastructure', 'feasibility', 'logistics', 'technology', 'system', 'delay', 'practical'],
    TRUST_AND_TRANSPARENCY: ['trust', 'transparency', 'accountability', 'corruption', 'secret', 'skeptic', 'promise', 'audit'],
  };

  const buckets = new Map<
    FrictionCategory,
    {
      occurrences: number;
      affectedAgents: Set<string>;
      matchedInteractions: Array<{
        id: string;
        roundNumber: number;
        agentName: string;
        role: string;
        quote: string;
      }>;
    }
  >();

  for (const cat of Object.keys(categoryKeywords) as FrictionCategory[]) {
    buckets.set(cat, { occurrences: 0, affectedAgents: new Set(), matchedInteractions: [] });
  }

  const interactionMatchedCategories = new Map<string, FrictionCategory[]>();

  for (const inter of interactions) {
    const text = `${inter.content} ${inter.decisionRationale}`.toLowerCase();
    const matchedCats: FrictionCategory[] = [];

    for (const [cat, keywords] of Object.entries(categoryKeywords) as [FrictionCategory, string[]][]) {
      const matched = keywords.some((kw) => text.includes(kw));
      if (matched) {
        matchedCats.push(cat);
        const bucket = buckets.get(cat)!;
        bucket.occurrences++;
        bucket.affectedAgents.add(inter.sender.name);
        bucket.matchedInteractions.push({
          id: inter.id,
          roundNumber: inter.round.roundNumber,
          agentName: inter.sender.name,
          role: inter.sender.role,
          quote: extractCompleteQuote(inter.content, 400),
        });
      }
    }

    if (matchedCats.length > 0) {
      interactionMatchedCategories.set(inter.id, matchedCats);
    }
  }

  const categoryTitles: Record<FrictionCategory, { title: string; topic: string }> = {
    ECONOMIC_AND_COST: { title: 'Pricing and Financial Burden Concerns', topic: 'economic_impact' },
    REGULATORY_AND_LEGAL: { title: 'Compliance Mandates and Regulatory Clarity', topic: 'regulatory_compliance' },
    EQUITY_AND_ACCESSIBILITY: { title: 'Distributional Inequity and Access Disparities', topic: 'social_equity' },
    OPERATIONAL_FEASIBILITY: { title: 'Implementation Delays and Technical Readiness', topic: 'operational_logistics' },
    TRUST_AND_TRANSPARENCY: { title: 'Institutional Trust and Accountability Deficits', topic: 'institutional_trust' },
  };

  // Process largest categories first so independent observations are claimed without cross-category duplication
  const sortedBuckets = Array.from(buckets.entries())
    .filter(([, data]) => data.occurrences > 0)
    .sort((a, b) => b[1].occurrences - a[1].occurrences);

  const claimedPrimaryInteractionIds = new Set<string>();
  const quotedInteractionIds = new Set<string>();
  const frictionPoints: FrictionPoint[] = [];

  for (const [cat, data] of sortedBuckets) {
    const independentInteractions = data.matchedInteractions.filter(
      (m) => !claimedPrimaryInteractionIds.has(m.id)
    );
    for (const m of independentInteractions) {
      claimedPrimaryInteractionIds.add(m.id);
    }

    // Prefer quotes from interactions not yet quoted in another category; only reuse multi-category quotes if needed
    const unquoted = data.matchedInteractions.filter((m) => !quotedInteractionIds.has(m.id));
    const alreadyQuoted = data.matchedInteractions.filter((m) => quotedInteractionIds.has(m.id));
    const selected = [...unquoted, ...alreadyQuoted].slice(0, 3);

    const sampleQuotes = selected.map((m) => {
      const otherCats = (interactionMatchedCategories.get(m.id) || [])
        .filter((c) => c !== cat)
        .map((c) => categoryTitles[c].title);
      const isOverlap = quotedInteractionIds.has(m.id) || otherCats.length > 0;
      quotedInteractionIds.add(m.id);
      return {
        agentName: m.agentName,
        role: m.role,
        quote: m.quote,
        roundNumber: m.roundNumber,
        interactionId: m.id,
        isMultiCategoryOverlap: isOverlap,
        alsoCitedInCategories: otherCats.length > 0 ? otherCats : undefined,
      };
    });

    const severity =
      data.occurrences >= 10 || data.affectedAgents.size >= 8
        ? 'CRITICAL'
        : data.occurrences >= 5 || data.affectedAgents.size >= 4
        ? 'HIGH'
        : data.occurrences >= 2
        ? 'MEDIUM'
        : 'LOW';

    frictionPoints.push({
      id: `friction_${cat.toLowerCase()}`,
      category: cat,
      topic: categoryTitles[cat].topic,
      title: categoryTitles[cat].title,
      severity,
      occurrencesCount: data.occurrences,
      independentOccurrencesCount: independentInteractions.length,
      affectedAgentsCount: data.affectedAgents.size,
      sampleQuotes,
    });
  }

  return frictionPoints;
}

/**
 * Calculates structural network metrics and actual persuasive impact for all agents.
 */
export function rankInfluencerIntelligence(
  agents: Array<{
    id: string;
    name: string;
    role: string;
    archetype: string;
    influenceScore: number;
  }>,
  relationships: Array<{
    sourceAgentId: string;
    targetAgentId: string;
    weight: number;
    trustScore: number;
    influenceStrength: number;
  }>,
  interactions: Array<{
    senderId: string;
    recipientId: string | null;
    recipientSentimentDelta: number;
    content: string;
  }>,
  communities: Map<string, number>
): {
  topPersuaders: InfluencerMetric[];
  bridgeAgents: InfluencerMetric[];
  communityLeaders: InfluencerMetric[];
} {
  // In-degree & Out-degree
  const inDegreeMap = new Map<string, number>();
  for (const a of agents) inDegreeMap.set(a.id, 0);
  for (const r of relationships) {
    inDegreeMap.set(r.targetAgentId, (inDegreeMap.get(r.targetAgentId) || 0) + 1);
  }

  // Cross-community ties (bridge detection)
  const crossCommunityDegree = new Map<string, number>();
  for (const r of relationships) {
    const cSource = communities.get(r.sourceAgentId);
    const cTarget = communities.get(r.targetAgentId);
    if (cSource !== undefined && cTarget !== undefined && cSource !== cTarget) {
      crossCommunityDegree.set(r.sourceAgentId, (crossCommunityDegree.get(r.sourceAgentId) || 0) + 1);
      crossCommunityDegree.set(r.targetAgentId, (crossCommunityDegree.get(r.targetAgentId) || 0) + 1);
    }
  }

  // Persuasive impact: total absolute shift induced in peers
  const persuasiveImpactMap = new Map<string, { totalShift: number; shiftsCount: number; topArgument?: string }>();
  for (const a of agents) persuasiveImpactMap.set(a.id, { totalShift: 0, shiftsCount: 0 });

  for (const inter of interactions) {
    const delta = Math.abs(inter.recipientSentimentDelta);
    if (delta > 0 && inter.senderId) {
      const curr = persuasiveImpactMap.get(inter.senderId) || { totalShift: 0, shiftsCount: 0 };
      curr.totalShift += delta;
      curr.shiftsCount += 1;
      if (!curr.topArgument) curr.topArgument = extractCompleteQuote(inter.content, 350);
      persuasiveImpactMap.set(inter.senderId, curr);
    }
  }

  const maxInDegree = Math.max(1, ...Array.from(inDegreeMap.values()));

  const allMetrics: InfluencerMetric[] = agents.map((agent) => {
    const inDeg = inDegreeMap.get(agent.id) || 0;
    const impact = persuasiveImpactMap.get(agent.id) || { totalShift: 0, shiftsCount: 0 };
    const crossTies = crossCommunityDegree.get(agent.id) || 0;

    return {
      agentId: agent.id,
      agentName: agent.name,
      role: agent.role,
      archetype: agent.archetype,
      communityId: communities.get(agent.id),
      networkCentrality: Math.round((inDeg / maxInDegree) * 100) / 100,
      inDegree: inDeg,
      persuasiveImpactScore: Math.round(impact.totalShift * 100) / 100,
      shiftsTriggeredCount: impact.shiftsCount,
      isBridgeAgent: crossTies >= 2,
      topQuotedArgument: impact.topArgument,
    };
  });

  // Top persuaders: highest total belief shift induced
  const topPersuaders = [...allMetrics]
    .sort((a, b) => b.persuasiveImpactScore - a.persuasiveImpactScore)
    .slice(0, 5);

  // Bridge agents: highest cross-community connections
  const bridgeAgents = allMetrics.filter((m) => m.isBridgeAgent).slice(0, 5);

  // Community leaders: highest centrality inside community
  const communityLeaders = [...allMetrics]
    .sort((a, b) => b.networkCentrality - a.networkCentrality)
    .slice(0, 5);

  return { topPersuaders, bridgeAgents, communityLeaders };
}

/**
 * Maps ideological clusters to network communities.
 */
export function analyzeCommunities(
  agents: Array<{ id: string; archetype: string; currentSentiment: number }>,
  communities: Map<string, number>
): CommunityPolarization[] {
  const commMap = new Map<number, { sentiments: number[]; archetypes: string[] }>();

  for (const agent of agents) {
    const cId = communities.get(agent.id) ?? 0;
    if (!commMap.has(cId)) {
      commMap.set(cId, { sentiments: [], archetypes: [] });
    }
    const bucket = commMap.get(cId)!;
    bucket.sentiments.push(agent.currentSentiment);
    bucket.archetypes.push(agent.archetype);
  }

  let clusterType: 'NETWORK_COMMUNITY' | 'OPINION_CLUSTER' = 'NETWORK_COMMUNITY';

  // If graph label propagation collapsed all >= 6 agents into a single social community despite diverse stances,
  // fall back to ideological opinion clusters so opposing factions are explicitly surfaced.
  if (commMap.size <= 1 && agents.length >= 6) {
    const stanceBuckets = new Map<number, { sentiments: number[]; archetypes: string[] }>();
    for (const agent of agents) {
      const cat = sentimentToStanceCategory(agent.currentSentiment);
      const bucketId = cat === 'SUPPORTIVE' ? 0 : cat === 'NEUTRAL' ? 1 : 2;
      if (!stanceBuckets.has(bucketId)) {
        stanceBuckets.set(bucketId, { sentiments: [], archetypes: [] });
      }
      const b = stanceBuckets.get(bucketId)!;
      b.sentiments.push(agent.currentSentiment);
      b.archetypes.push(agent.archetype);
    }
    if (stanceBuckets.size > 1) {
      clusterType = 'OPINION_CLUSTER';
      commMap.clear();
      for (const [k, v] of stanceBuckets.entries()) {
        commMap.set(k, v);
      }
    }
  }

  const results: CommunityPolarization[] = [];

  for (const [, data] of commMap.entries()) {
    const n = data.sentiments.length;
    if (n === 0) continue;

    const avg = data.sentiments.reduce((acc, s) => acc + s, 0) / n;
    const variance = data.sentiments.reduce((acc, s) => acc + Math.pow(s - avg, 2), 0) / n;
    const stdDev = Math.sqrt(variance);
    const internalConsensus = Math.max(0.0, Math.min(1.0, 1.0 - stdDev));

    // Find dominant archetype
    const counts = new Map<string, number>();
    for (const arch of data.archetypes) {
      counts.set(arch, (counts.get(arch) || 0) + 1);
    }
    const sortedArchetypes = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const dominant = sortedArchetypes[0]?.[0] || 'PRAGMATIST';

    const ideologicalStance = avg >= 0.20 ? 'SUPPORTIVE' : avg <= -0.20 ? 'OPPOSED' : 'NEUTRAL_OR_SPLIT';
    const clusterName = `${ideologicalStance === 'SUPPORTIVE' ? 'Pro-Adoption' : ideologicalStance === 'OPPOSED' ? 'Skeptical / Opposed' : 'Pragmatic / Undecided'} (${dominant.replace(/_/g, ' ')})`;

    const sharedPriorities = sortedArchetypes
      .slice(0, 3)
      .map(([arch, count]) => `${arch.replace(/_/g, ' ')} (${count} member${count > 1 ? 's' : ''})`);

    const mainDisagreements =
      stdDev >= 0.35
        ? ['Significant internal sentiment dispersion across cluster members.']
        : ['Low internal dispersion; cluster members hold closely aligned sentiment.'];

    results.push({
      communityId: 0, // Assigned sequentially after sorting
      clusterType,
      clusterName,
      memberCount: n,
      dominantArchetype: dominant,
      averageSentiment: Math.round(avg * 100) / 100,
      internalConsensus: Math.round(internalConsensus * 100) / 100,
      internalConsensusFormula: '1 - stdDev(memberSentiments) on [-1, +1]',
      ideologicalStance,
      sharedPriorities,
      mainDisagreements,
    });
  }

  // Sort by size and assign sequential communityIds (0, 1, 2, ...) with zero gaps
  const sorted = results
    .sort((a, b) => b.memberCount - a.memberCount)
    .map((cluster, idx) => ({ ...cluster, communityId: idx }));

  if (sorted.length > 1) {
    for (const cluster of sorted) {
      cluster.interClusterRelationships = sorted
        .filter((other) => other.communityId !== cluster.communityId)
        .map((other) => {
          const gap = Math.abs(cluster.averageSentiment - other.averageSentiment);
          const relation = gap >= 0.60 ? 'Opposing faction' : gap >= 0.25 ? 'Divergent priorities' : 'Closely aligned';
          return `${other.clusterName || `Cluster ${other.communityId}`}: ${relation} (sentiment gap ${gap.toFixed(2)})`;
        });
    }
  }

  return sorted;
}

/**
 * Deterministically synthesizes opportunities, risks, and strategic recommendations.
 */
export function synthesizeOpportunitiesAndRecommendations(
  title: string,
  domain: string,
  sentiment: SentimentDistribution,
  frictionPoints: FrictionPoint[],
  mindChangers: OpinionShift[]
): {
  opportunitiesAndRisks: OpportunityOrRisk[];
  strategicRecommendations: StrategicRecommendation[];
} {
  const opportunitiesAndRisks: OpportunityOrRisk[] = [];
  const strategicRecommendations: StrategicRecommendation[] = [];

  // 1. Friction-based risks (strictly traced to actual quotes, rounds, and affected counts)
  for (const fp of frictionPoints.slice(0, 3)) {
    const sourceRounds = Array.from(new Set(fp.sampleQuotes.map((q) => q.roundNumber))).sort((a, b) => a - b);
    const relevantProfiles = Array.from(new Set(fp.sampleQuotes.map((q) => `${q.agentName} (${q.role})`)));
    opportunitiesAndRisks.push({
      id: `risk_${fp.category.toLowerCase()}`,
      type: 'RISK',
      title: fp.title,
      description: `Observed in ${fp.occurrencesCount} deliberation(s) across ${fp.affectedAgentsCount} distinct agent(s) regarding ${fp.topic.replace(/_/g, ' ')}.`,
      severityOrPotential: fp.severity === 'CRITICAL' ? 'HIGH' : (fp.severity as 'LOW' | 'MEDIUM' | 'HIGH'),
      confidence: fp.affectedAgentsCount >= 4 ? 'HIGH' : fp.affectedAgentsCount >= 2 ? 'MEDIUM' : 'LOW',
      affectedAgentsCount: fp.affectedAgentsCount,
      relevantProfiles,
      sourceRounds,
      suggestedResponse: `Recommendation: Address ${fp.title.toLowerCase()} directly before launch and validate with targeted user interviews.`,
      impactedSegment: fp.sampleQuotes[0]?.role || 'Affected Stakeholders',
      supportingEvidence: fp.sampleQuotes.map(
        (q) => `[Round ${q.roundNumber}] "${q.quote}" - ${q.agentName} (${q.role})`
      ),
    });
  }

  // 2. Evidence-based opportunities (only when supported by actual mind changers or supportive agents)
  if (mindChangers.length > 0) {
    const positiveChangers = mindChangers.filter((m) => m.delta > 0);
    const topShift = positiveChangers[0] || mindChangers[0];
    opportunitiesAndRisks.push({
      id: 'opp_persuasive_compromise',
      type: 'OPPORTUNITY',
      title: positiveChangers.length > 0 ? 'Targeted Adoption via Peer Evidence' : 'Stance Sensitivity to Counterarguments',
      description: `${topShift.agentName} (${topShift.role}) shifted sentiment by ${topShift.delta >= 0 ? '+' : ''}${topShift.delta.toFixed(2)} across deliberation rounds.`,
      severityOrPotential: Math.abs(topShift.delta) >= 0.4 ? 'HIGH' : 'MEDIUM',
      confidence: topShift.precedingInteractions.length > 0 ? 'MEDIUM' : 'LOW',
      affectedAgentsCount: positiveChangers.length > 0 ? positiveChangers.length : mindChangers.length,
      relevantProfiles: [`${topShift.agentName} (${topShift.role})`],
      sourceRounds: Array.from(new Set(topShift.precedingInteractions.map((p) => p.roundNumber))),
      suggestedResponse: 'Recommendation: Highlight the specific arguments that shifted undecided evaluators in onboarding.',
      impactedSegment: topShift.archetype,
      supportingEvidence:
        topShift.precedingInteractions.length > 0
          ? topShift.precedingInteractions.map(
              (p) => `[Round ${p.roundNumber}] ${p.senderName} (${p.senderRole}): "${p.argumentSnippet}"`
            )
          : [`${topShift.agentName} shifted from ${topShift.fromStance} to ${topShift.toStance} (${topShift.delta.toFixed(2)}).`],
    });
  } else if (sentiment.supportiveCount > 0) {
    opportunitiesAndRisks.push({
      id: 'opp_core_supporters',
      type: 'OPPORTUNITY',
      title: 'Core Supportive Segment Identified',
      description: `${sentiment.supportiveCount} agent(s) (${sentiment.supportivePct.toFixed(1)}%) maintained a supportive stance.`,
      severityOrPotential: sentiment.supportivePct >= 50 ? 'HIGH' : 'MEDIUM',
      confidence: sentiment.supportiveCount >= 5 ? 'MEDIUM' : 'LOW',
      affectedAgentsCount: sentiment.supportiveCount,
      supportingEvidence: [`${sentiment.supportiveCount} agents finished with sentiment >= 0.20.`],
      impactedSegment: 'Supportive Segment',
      suggestedResponse: 'Recommendation: Focus initial pilot outreach on the supportive segment while resolving primary objections.',
    });
  }

  // 3. Strategic recommendations (explicitly labeled as recommendations, not proven outcomes)
  if (frictionPoints.length > 0) {
    const primaryFriction = frictionPoints[0];
    strategicRecommendations.push({
      id: 'rec_mitigate_primary_friction',
      action: `Recommendation: Address ${primaryFriction.title}`,
      rationale: `Mitigates the top observed friction cited in ${primaryFriction.occurrencesCount} deliberation(s) by ${primaryFriction.affectedAgentsCount} distinct agent(s).`,
      expectedImpact: 'Hypothesized to reduce key adoption objections (requires real-world validation; not a guaranteed outcome).',
      targetAudience: primaryFriction.sampleQuotes[0]?.role || 'Primary Stakeholders',
      addressesFrictionId: primaryFriction.id,
      priority: 'HIGH',
    });
  }

  const conciseTargetSegment =
    frictionPoints[0]?.sampleQuotes[0]?.role ||
    (domain && domain.trim().length <= 45 ? `${domain.trim()} buyers` : 'Primary skeptical & undecided buyers');

  strategicRecommendations.push({
    id: 'rec_validate_assumptions',
    action: 'Recommendation: Validate unresolved willingness-to-pay and trust assumptions with live users',
    rationale: `Simulation surfaced ${frictionPoints.length} friction theme(s) and ${sentiment.opposedCount} opposed agent(s) (${sentiment.opposedPct.toFixed(1)}%).`,
    expectedImpact: 'Hypothesized to de-risk pricing and positioning before full build.',
    targetAudience: conciseTargetSegment,
    priority: sentiment.opposedPct >= 30 ? 'HIGH' : 'MEDIUM',
  });

  return { opportunitiesAndRisks, strategicRecommendations };
}

/**
 * End-to-end Intelligence & Analytics Report Generator.
 * Computes deterministic metrics, extracts graph insights, generates executive summaries,
 * validates against Zod schema, and persists to PostgreSQL SimulationResult table.
 */
export async function generateIntelligenceReport(
  simulationId: string,
  options: { useLiveLlm?: boolean } = {}
): Promise<IntelligenceReport> {
  const { useLiveLlm = false } = options;

  // 1. Fetch simulation with all related data
  const simulation = await prisma.simulation.findUnique({
    where: { id: simulationId },
    include: {
      agents: true,
      relationships: true,
      rounds: {
        include: { snapshots: true },
        orderBy: { roundNumber: 'asc' },
      },
      interactions: {
        include: {
          round: true,
          sender: { select: { name: true, role: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!simulation) throw new Error(`Simulation ${simulationId} not found`);

  const agents = simulation.agents;
  const totalAgents = agents.length;
  if (totalAgents === 0) {
    throw new Error(`Cannot generate report for simulation ${simulationId}: No agents found`);
  }

  // 2. Initial vs Final Sentiment
  const initialSentiments = agents.map((a) => a.baselineSentiment);
  const finalSentiments = agents.map((a) => a.currentSentiment);

  const initialDist = calculateSentimentMetrics(initialSentiments);
  const finalDist = calculateSentimentMetrics(finalSentiments);

  const overallShift = Math.round((finalDist.averageSentiment - initialDist.averageSentiment) * 100) / 100;
  const convergenceTrend =
    finalDist.standardDeviation < initialDist.standardDeviation - 0.05
      ? 'CONVERGING'
      : finalDist.standardDeviation > initialDist.standardDeviation + 0.05
      ? 'POLARIZING'
      : 'STABLE';

  // 3. Trajectories across rounds
  const trajectories: SentimentTrajectory[] = [];
  // Round 0 baseline
  const initialConsensus = computeConsensusScore(
    initialDist.standardDeviation,
    initialDist.supportivePct,
    initialDist.opposedPct
  );
  trajectories.push({
    roundNumber: 0,
    averageSentiment: initialDist.averageSentiment,
    standardDeviation: initialDist.standardDeviation,
    supportivePct: initialDist.supportivePct,
    neutralPct: initialDist.neutralPct,
    opposedPct: initialDist.opposedPct,
    consensusScore: initialConsensus,
  });

  for (const round of simulation.rounds) {
    const roundSentiments = round.snapshots.map((s) => s.sentimentScore);
    if (roundSentiments.length > 0) {
      const metrics = calculateSentimentMetrics(roundSentiments);
      const consensus = computeConsensusScore(metrics.standardDeviation, metrics.supportivePct, metrics.opposedPct);
      trajectories.push({
        roundNumber: round.roundNumber,
        averageSentiment: metrics.averageSentiment,
        standardDeviation: metrics.standardDeviation,
        supportivePct: metrics.supportivePct,
        neutralPct: metrics.neutralPct,
        opposedPct: metrics.opposedPct,
        consensusScore: consensus,
      });
    }
  }

  const finalConsensus = computeConsensusScore(
    finalDist.standardDeviation,
    finalDist.supportivePct,
    finalDist.opposedPct
  );
  const consensusDelta = Math.round((finalConsensus - initialConsensus) * 100) / 100;

  // 4. Opinion Evolution (Mind changers & resisters)
  const agentSummaryList = agents.map((a) => ({
    id: a.id,
    name: a.name,
    role: a.role,
    archetype: a.archetype,
    baselineSentiment: a.baselineSentiment,
    currentSentiment: a.currentSentiment,
    currentStance: a.currentStance,
    stubbornness: a.stubbornness,
  }));

  const {
    mindChangers,
    withinStanceSentimentShifts,
    unchangedCount,
    persuasionResisters,
    mostInfluentialInteractions,
  } = analyzeOpinionEvolution(agentSummaryList, simulation.interactions);

  // 5. Friction Points
  const frictionPoints = extractFrictionPoints(simulation.interactions);

  // 6. Network Communities & Influencers
  const graph = new SocialGraph(agents.map((a) => a.id));
  for (const r of simulation.relationships) {
    graph.addEdge({
      source: r.sourceAgentId,
      target: r.targetAgentId,
      relationshipType: r.relationshipType as RelationshipType,
      weight: r.weight,
      trustScore: r.trustScore,
      influenceStrength: r.influenceStrength,
      ideologicalSimilarity: r.ideologicalSimilarity,
      interactionFrequency: r.interactionFrequency,
      relationshipDirection: 'DIRECTED',
    });
  }

  const communityMap = detectCommunities(graph);
  const communityPolarization = analyzeCommunities(agents, communityMap);
  const influencers = rankInfluencerIntelligence(
    agents,
    simulation.relationships,
    simulation.interactions,
    communityMap
  );

  // 7. Opportunities & Recommendations
  const { opportunitiesAndRisks, strategicRecommendations } = synthesizeOpportunitiesAndRecommendations(
    simulation.title,
    simulation.domain,
    finalDist,
    frictionPoints,
    mindChangers
  );

  const insufficientEvidence = simulation.interactions.length === 0 || totalAgents < 3;
  const positiveMindChangers = mindChangers.filter((m) => m.delta > 0).length;
  const negativeMindChangers = mindChangers.filter((m) => m.delta < 0).length;

  const deterministicExecutiveSummary = insufficientEvidence
    ? `Insufficient deliberation data (${simulation.interactions.length} interactions across ${totalAgents} agents). Run at least one full round with 3+ agents before drawing conclusions.`
    : `Observed findings across ${simulation.rounds.length} rounds (${totalAgents} agents): ${finalDist.supportivePct.toFixed(1)}% finished supportive (down from ${initialDist.supportivePct.toFixed(1)}%), ${finalDist.neutralPct.toFixed(1)}% neutral, and ${finalDist.opposedPct.toFixed(1)}% opposed (up from ${initialDist.opposedPct.toFixed(1)}%). Average sentiment moved from ${initialDist.averageSentiment.toFixed(2)} to ${finalDist.averageSentiment.toFixed(2)} (${overallShift > 0 ? '+' : ''}${overallShift.toFixed(2)}), consensus moved from ${initialConsensus.toFixed(2)} to ${finalConsensus.toFixed(2)} (${consensusDelta > 0 ? '+' : ''}${consensusDelta.toFixed(2)}), and polarization moved from ${initialDist.polarizationIndex.toFixed(2)} to ${finalDist.polarizationIndex.toFixed(2)}. ${mindChangers.length} agent(s) changed core stance (${positiveMindChangers} toward support, ${negativeMindChangers} toward opposition) while ${unchangedCount} kept their core stance.`;

  // 8. Executive Summary synthesis (Deterministic or Live LLM)
  let headline = insufficientEvidence
    ? `${simulation.title}: Insufficient Simulation Evidence`
    : overallShift < -0.05 && finalDist.polarizationIndex >= 0.50
      ? `${simulation.title}: Majority Support Amid Rising Polarization`
      : `${simulation.title}: Stakeholder Alignment Report`;
  let executiveSummary = deterministicExecutiveSummary;
  let primaryRecommendation = strategicRecommendations[0]?.action || 'Recommendation: Validate unresolved assumptions with targeted pilot interviews.';
  let confidenceScore = insufficientEvidence
    ? 0
    : Math.round(Math.max(0.25, Math.min(0.95, finalConsensus * 0.45 + Math.min(1, totalAgents / 30) * 0.3 + Math.min(1, simulation.rounds.length / 3) * 0.2)) * 100) / 100;

  const hasApiKey = hasLlmApiKey();

  if (useLiveLlm && hasApiKey && !insufficientEvidence) {
    try {
      const executeAnalysis = async (modelName: string): Promise<string> => {
        const model = getModel(modelName, {
          responseMimeType: 'application/json',
          temperature: 0.2,
          maxOutputTokens: 900,
        });
        const res = await withRetry(async () => model.generateContent(summaryPrompt), 2, 800);
        return res.response.text().trim();
      };

      const topSupportArgs = simulation.interactions
        .filter((i) => i.senderSentimentDelta > 0 && i.decisionRationale)
        .slice(0, 3)
        .map((i) => i.decisionRationale)
        .join(' | ');
      const topFrictionSummary = frictionPoints
        .slice(0, 3)
        .map((f) => `${f.title} (${f.severity})`)
        .join(' | ');

      const summaryPrompt = `You are Scenara's Intelligence Engine. Summarize ONLY the observed facts below—never invent interventions, never force a positive verdict, and never claim skeptics were converted unless Positive Stance Changers > 0.
Title: ${simulation.title}
Domain: ${simulation.domain}
Agents: ${totalAgents}, Rounds: ${simulation.rounds.length}, Interactions: ${simulation.interactions.length}
Initial -> Final Support: ${initialDist.supportivePct.toFixed(1)}% -> ${finalDist.supportivePct.toFixed(1)}% (Neutral: ${finalDist.neutralPct.toFixed(1)}%, Opposed: ${initialDist.opposedPct.toFixed(1)}% -> ${finalDist.opposedPct.toFixed(1)}%)
Initial -> Final Sentiment Avg: ${initialDist.averageSentiment.toFixed(2)} -> ${finalDist.averageSentiment.toFixed(2)} (Delta: ${overallShift >= 0 ? '+' : ''}${overallShift.toFixed(2)})
Initial -> Final Consensus: ${initialConsensus.toFixed(2)} -> ${finalConsensus.toFixed(2)} (Delta: ${consensusDelta >= 0 ? '+' : ''}${consensusDelta.toFixed(2)})
Initial -> Final Polarization: ${initialDist.polarizationIndex.toFixed(2)} -> ${finalDist.polarizationIndex.toFixed(2)}
Stance Changers: ${mindChangers.length} total (${positiveMindChangers} toward support, ${negativeMindChangers} toward opposition), Unchanged: ${unchangedCount}
Top Supportive Drivers: ${topSupportArgs || 'None observed'}
Top Friction / Opposition Drivers: ${topFrictionSummary || 'None observed'}

Rules:
1. Give a balanced executive synthesis covering BOTH positive adoption drivers AND negative objections/friction risks.
2. If sentiment declined or polarization increased while support remained high, explicitly explain that tension.
3. Separate observed findings from recommendations/hypotheses.
4. Do NOT claim any intervention converted skeptics if Positive Stance Changers == 0.
5. Do NOT claim consensus solidified if Consensus Delta < 0.

Output valid JSON matching:
{
  "headline": "Factual 6-10 word title reflecting the true balance of support vs friction",
  "executiveSummary": "3-4 crisp sentences strictly grounded in the numbers, covering both supportive momentum and key negative risks/objections",
  "primaryRecommendation": "1 concrete sentence labeled as a recommended hypothesis to test, directly targeting the top friction driver",
  "confidenceScore": number between 0.25 and 0.95
}`;

      let rawText: string;
      const runAnalysisWithContext = async () => {
        try {
          return await executeAnalysis(MODELS.ANALYSIS);
        } catch (analysisErr) {
          console.warn(`[gemini] Analysis model ${MODELS.ANALYSIS} failed (${(analysisErr as Error).message}). Falling back to ${FALLBACK_MODEL}...`);
          return await executeAnalysis(FALLBACK_MODEL);
        }
      };

      const existingLlm = getActiveUserLlm();
      if (existingLlm) {
        rawText = await runAnalysisWithContext();
      } else {
        const userLlm = await getUserLlmConfig(simulation.userId);
        const activeUserLlm = userLlm?.enabled && userLlm.verified ? userLlm : null;
        rawText = await runWithUserLlm(activeUserLlm, runAnalysisWithContext);
      }

      if (rawText.startsWith('```json')) {
        rawText = rawText.replace(/^```json\s*/, '').replace(/\s*```$/, '');
      } else if (rawText.startsWith('```')) {
        rawText = rawText.replace(/^```\s*/, '').replace(/\s*```$/, '');
      }
      const parsed = JSON.parse(rawText);
      if (parsed.headline && parsed.executiveSummary && parsed.primaryRecommendation) {
        headline = parsed.headline;
        executiveSummary = parsed.executiveSummary;
        primaryRecommendation = parsed.primaryRecommendation;
        if (typeof parsed.confidenceScore === 'number') confidenceScore = parsed.confidenceScore;
      }
    } catch {
      // Fallback cleanly to high-precision deterministic synthesis
    }
  }

  const normalizedAgentScale = Math.min(1, totalAgents / 30);
  const normalizedRoundDepth = Math.min(1, simulation.rounds.length / 3);
  const confidenceExplanation = insufficientEvidence
    ? `0% internal simulation confidence due to insufficient deliberation data (${simulation.interactions.length} interactions, ${totalAgents} agents).`
    : `Internal simulation consistency metric (${(confidenceScore * 100).toFixed(0)}%, bounded [0.25, 0.95]): 45% × Consensus (${finalConsensus.toFixed(2)}) + 30% × Normalized Agent Scale (min(1, ${totalAgents}/30) = ${normalizedAgentScale.toFixed(2)}) + 20% × Normalized Round Depth (min(1, ${simulation.rounds.length}/3) = ${normalizedRoundDepth.toFixed(2)}). Measures internal synthetic deliberation stability only—NOT real-world market validation.`;

  // 9. Assemble full report object
  const reportPayload: IntelligenceReport = {
    simulationId,
    title: simulation.title,
    domain: simulation.domain,
    scenarioPrompt: simulation.scenarioPrompt,
    agentCount: totalAgents,
    totalRounds: simulation.totalRounds,
    completedRounds: simulation.rounds.length,
    generatedAt: new Date().toISOString(),

    summary: {
      headline,
      executiveSummary,
      primaryRecommendation,
      confidenceScore,
      confidenceExplanation,
    },

    sentimentAnalytics: {
      initialDistribution: initialDist,
      finalDistribution: finalDist,
      overallSentimentShift: overallShift,
      convergenceTrend,
      trajectories,
    },

    consensusMetrics: {
      initialConsensus,
      finalConsensus,
      consensusDelta,
      polarizationIndex: finalDist.polarizationIndex,
      polarizationTrend:
        finalDist.polarizationIndex > initialDist.polarizationIndex + 0.05
          ? 'INCREASING'
          : finalDist.polarizationIndex < initialDist.polarizationIndex - 0.05
          ? 'DECREASING'
          : 'STABLE',
      clusterDynamicsNote:
        communityPolarization.length > 1
          ? `Clusters are ${communityPolarization[0]?.clusterType === 'OPINION_CLUSTER' ? 'ideological opinion clusters (social graph collapsed to 1 component)' : 'social network communities'}. Internal consensus (1 - stdDev) can be high within opposing clusters simultaneously while population-wide polarization (${finalDist.polarizationIndex.toFixed(2)}) remains high.`
          : 'Single cluster observed across population.',
      communities: communityPolarization,
    },

    opinionEvolution: {
      totalMindChangers: mindChangers.length,
      unchangedCount,
      mindChangers,
      withinStanceSentimentShifts,
      persuasionResisters,
      mostInfluentialInteractions,
    },

    frictionPoints,

    influencers,

    opportunitiesAndRisks,
    strategicRecommendations,

    metricDefinitions: buildMetricDefinitions({
      totalAgents,
      interactionCount: simulation.interactions.length,
      finalDist,
      finalConsensus,
      convergenceTrend,
      interactions: simulation.interactions,
      agents,
    }),

    marketAnalysis: buildMarketAnalysis({
      domain: simulation.domain,
      scenarioPrompt: simulation.scenarioPrompt,
      finalDist,
      interactions: simulation.interactions,
      frictionPoints,
      communities: communityPolarization,
      agents,
    }),

    methodologyAndLimitations: {
      syntheticModelVersion: 'Scenara-MultiAgent-v1.4',
      populationModel: 'Heterogeneous-Synthetic-Personas-Demographic-Stratified',
      limitations: [
        'Simulation results reflect synthetic multi-agent dynamics under bounded scenario assumptions, not deterministic real-world prophecies.',
        'Psychometric resistance thresholds and dialogue acts are stochastic models of human deliberation.',
        'Macro-economic external shocks outside the scenario prompt boundary were held constant.',
      ],
      uncertaintyStatement: insufficientEvidence
        ? `Insufficient evidence (${simulation.interactions.length} interactions across ${totalAgents} agents).`
        : `Findings reflect a confidence score of ${(confidenceScore * 100).toFixed(0)}% based on ${totalAgents} personas across ${simulation.rounds.length} deliberation rounds. Recommendations are hypotheses requiring real-world validation.`,
    },
  };

  // Run consistency audit before persisting
  const auditReport = auditReportConsistency(reportPayload, agents.length, agents);
  reportPayload.auditReport = auditReport;
  if (!auditReport.passed && auditReport.warnings.length > 0) {
    // Replace hallucinated or inconsistent LLM summary with verified deterministic findings
    reportPayload.summary.executiveSummary = `${deterministicExecutiveSummary} [Audit corrected summary: ${auditReport.warnings.join('; ')}]`;
  }

  // 10. Validate with Zod
  const validatedReport = IntelligenceReportSchema.parse(reportPayload);

  // 11. Persist to PostgreSQL SimulationResult table
  await prisma.simulationResult.upsert({
    where: { simulationId },
    update: {
      executiveSummary: validatedReport.summary.executiveSummary,
      sentimentBreakdown: JSON.stringify({
        initialAvg: initialDist.averageSentiment,
        finalAvg: finalDist.averageSentiment,
        positivePct: finalDist.supportivePct,
        neutralPct: finalDist.neutralPct,
        negativePct: finalDist.opposedPct,
      }),
      keyFrictionPoints: JSON.stringify(
        frictionPoints.map((f) => ({
          topic: f.topic,
          severity: f.severity,
          quotes: f.sampleQuotes.map((q) => q.quote),
          agentCount: f.affectedAgentsCount,
        }))
      ),
      unexpectedFindings: JSON.stringify(
        opportunitiesAndRisks.map((o) => ({
          insight: o.title,
          explanation: o.description,
          emergentGroup: o.impactedSegment,
        }))
      ),
      strategicRecommendations: JSON.stringify(
        strategicRecommendations.map((r) => ({
          action: r.action,
          expectedImpact: r.expectedImpact,
          targetArchetype: r.targetAudience,
        }))
      ),
      fullReport: JSON.stringify(validatedReport),
      updatedAt: new Date(),
    },
    create: {
      simulationId,
      executiveSummary: validatedReport.summary.executiveSummary,
      sentimentBreakdown: JSON.stringify({
        initialAvg: initialDist.averageSentiment,
        finalAvg: finalDist.averageSentiment,
        positivePct: finalDist.supportivePct,
        neutralPct: finalDist.neutralPct,
        negativePct: finalDist.opposedPct,
      }),
      keyFrictionPoints: JSON.stringify(
        frictionPoints.map((f) => ({
          topic: f.topic,
          severity: f.severity,
          quotes: f.sampleQuotes.map((q) => q.quote),
          agentCount: f.affectedAgentsCount,
        }))
      ),
      unexpectedFindings: JSON.stringify(
        opportunitiesAndRisks.map((o) => ({
          insight: o.title,
          explanation: o.description,
          emergentGroup: o.impactedSegment,
        }))
      ),
      strategicRecommendations: JSON.stringify(
        strategicRecommendations.map((r) => ({
          action: r.action,
          expectedImpact: r.expectedImpact,
          targetArchetype: r.targetAudience,
        }))
      ),
      fullReport: JSON.stringify(validatedReport),
    },
  });

  return validatedReport;
}

export function buildMetricDefinitions(params: {
  totalAgents: number;
  interactionCount: number;
  finalDist: SentimentDistribution;
  finalConsensus: number;
  convergenceTrend: 'CONVERGING' | 'POLARIZING' | 'STABLE';
  interactions: Array<{ content: string; interactionType: string }>;
  agents: Array<{ currentSentiment: number }>;
}) {
  const { totalAgents, interactionCount, finalDist, finalConsensus, convergenceTrend, interactions, agents } = params;
  const insufficient = interactionCount === 0 || totalAgents < 3;

  const positiveSentimentCount = agents.filter((a) => a.currentSentiment > 0).length;
  const positiveSentimentPct = totalAgents > 0 ? Math.round((positiveSentimentCount / totalAgents) * 1000) / 10 : 0;

  const agreementCount = interactions.filter((i) => i.interactionType === 'AGREEMENT').length;
  const agreementPct = interactionCount > 0 ? Math.round((agreementCount / interactionCount) * 1000) / 10 : 0;

  const purchaseKeywords = /\b(buy|purchase|subscribe|sign up|adopt|switch|use it|try it)\b/i;
  const purchaseMentions = interactions.filter((i) => purchaseKeywords.test(i.content)).length;

  const payKeywords = /\b(pay|price|pricing|cost|\$|subscription|fee|worth|budget|expensive|cheap|afford)\b/i;
  const payMentions = interactions.filter((i) => payKeywords.test(i.content)).length;

  return [
    {
      metric: 'Positive Sentiment',
      value: insufficient ? 'Insufficient evidence' : `${positiveSentimentPct}% (avg ${finalDist.averageSentiment.toFixed(2)})`,
      denominator: `${totalAgents} total agents`,
      scale: '0% to 100% (sentiment > 0.0 on [-1, +1])',
      formula: 'count(currentSentiment > 0) / totalAgents * 100',
      insufficientEvidence: insufficient,
    },
    {
      metric: 'Support for the Idea',
      value: insufficient ? 'Insufficient evidence' : `${finalDist.supportivePct.toFixed(1)}% (${finalDist.supportiveCount}/${totalAgents})`,
      denominator: `${totalAgents} total agents`,
      scale: '0% to 100% (sentiment >= +0.20)',
      formula: 'count(currentSentiment >= 0.20) / totalAgents * 100',
      insufficientEvidence: insufficient,
    },
    {
      metric: 'Agreement Between Agents',
      value: interactionCount === 0 ? 'Insufficient evidence' : `${agreementPct}% (${agreementCount}/${interactionCount})`,
      denominator: `${interactionCount} recorded interactions`,
      scale: '0% to 100% of peer interactions',
      formula: 'count(interactionType == AGREEMENT) / totalInteractions * 100',
      insufficientEvidence: interactionCount === 0,
    },
    {
      metric: 'Willingness to Purchase / Adopt',
      value: purchaseMentions === 0 ? 'Insufficient evidence' : `${purchaseMentions} purchase-intent signal(s) in ${interactionCount} interactions`,
      denominator: `${interactionCount} recorded interactions`,
      scale: 'Observed interaction count (distinct from general interest)',
      formula: 'count(interactions mentioning purchase/subscribe/adopt intent)',
      insufficientEvidence: purchaseMentions === 0,
    },
    {
      metric: 'Willingness to Pay',
      value: payMentions === 0 ? 'Insufficient evidence' : `${payMentions} pricing/budget evaluation(s) in ${interactionCount} interactions`,
      denominator: `${interactionCount} recorded interactions`,
      scale: 'Observed pricing/budget evidence count',
      formula: 'count(interactions discussing price, fee, budget, or willingness to pay)',
      insufficientEvidence: payMentions === 0,
    },
    {
      metric: 'Consensus',
      value: insufficient ? 'Insufficient evidence' : finalConsensus.toFixed(2),
      denominator: `${totalAgents} agents`,
      scale: '0.00 (fragmented) to 1.00 (unanimous)',
      formula: 'max(0, 1 - stdDev) * (1 - 1.5 * min(supportivePct, opposedPct) / 100)',
      insufficientEvidence: insufficient,
    },
    {
      metric: 'Polarization',
      value: insufficient ? 'Insufficient evidence' : finalDist.polarizationIndex.toFixed(2),
      denominator: `${totalAgents} agents`,
      scale: '0.00 (unimodal) to 1.00 (equal opposing factions)',
      formula: 'min(1, 4 * pSupport * pOppose * (1 - 0.5 * pNeutral))',
      insufficientEvidence: insufficient,
    },
    {
      metric: 'Opinion Convergence',
      value: insufficient ? 'Insufficient evidence' : convergenceTrend,
      denominator: 'Initial vs Final sentiment standard deviation',
      scale: 'CONVERGING | POLARIZING | STABLE',
      formula: 'CONVERGING if finalStdDev < initialStdDev - 0.05; POLARIZING if > +0.05; else STABLE',
      insufficientEvidence: insufficient,
    },
  ];
}

export function buildMarketAnalysis(params: {
  domain: string;
  scenarioPrompt?: string;
  finalDist: SentimentDistribution;
  interactions: Array<{ content: string; decisionRationale: string }>;
  frictionPoints: FrictionPoint[];
  communities: CommunityPolarization[];
  agents?: Array<{ archetype: string; currentSentiment: number }>;
}) {
  const { domain, scenarioPrompt = '', finalDist, interactions, frictionPoints, communities, agents = [] } = params;
  const corpus = interactions.map((i) => `${i.content} ${i.decisionRationale}`.toLowerCase());
  const ideaText = `${domain} ${scenarioPrompt}`.toLowerCase();

  const isNetworkingScenario = /\b(network|networking|introduction|intro|matchmaking|instagram|linkedin|founder.*investor|investor.*founder)\b/i.test(
    ideaText
  );
  const isHardwareOrDeviceScenario = /\b(device|hardware|wearable|sleep|dream|sensor|gadget|pod|ring|glasses|smart home|appliance|iot|robot|fulfiller)\b/i.test(
    ideaText
  );
  const isMarketplaceScenario = /\b(marketplace|two-sided|buyers and sellers|commission|booking|gig)\b/i.test(
    ideaText
  );

  const countMatches = (re: RegExp) => corpus.filter((t) => re.test(t)).length;

  const mkDim = (dimension: string, count: number, supportedMsg: string) => ({
    dimension,
    evidenceCount: count,
    status: (count >= 3 ? 'EVIDENCE_SUPPORTED' : count >= 1 ? 'MIXED' : 'INSUFFICIENT_EVIDENCE') as
      | 'EVIDENCE_SUPPORTED'
      | 'MIXED'
      | 'INSUFFICIENT_EVIDENCE',
    assessment: count > 0 ? `${supportedMsg} (${count} interaction reference(s)).` : 'Insufficient evidence in simulation deliberations.',
  });

  const wtpCount = countMatches(/\b(willing to pay|pay \$?\d+|budget of|worth paying|at \$\d+|price point)\b/);
  const purchaseIntentCount = countMatches(/\b(would buy|will buy|plan to buy|interested in buying|pre-order|sign up|would adopt|would subscribe|purchase)\b/);
  const subCount = countMatches(/\b(subscription|monthly|recurring|saas|membership)\b/);
  const freemiumCount = countMatches(/\b(free|freemium|trial|no cost)\b/);
  const oneTimeCount = countMatches(/\b(one-time|upfront|hardware|device|unit price|retail|buy once)\b/);
  const bundleCount = countMatches(/\b(bundle|bundled|package|warranty|device.*service|service.*device)\b/);
  const premiumCount = countMatches(/\b(premium|pro|tier|upgrade|advanced|concierge|vip|vetted)\b/);
  const usageCount = countMatches(/\b(usage|pay-per|per-use|commission|fee|transaction)\b/);
  const totalModelMentions = countMatches(
    /\b(subscription|monthly|recurring|freemium|one-time|upfront|bundle|premium|tier|usage|pay-per|commission|pricing model|business model)\b/
  );
  const actualPaymentCommitments = 0;

  const evidenceBreakdown = {
    businessModelMentions: totalModelMentions,
    purchaseIntentSignals: purchaseIntentCount,
    willingnessToPaySignals: wtpCount,
    actualPaymentCommitments,
    note: `Separated evidence across ${interactions.length} interactions: ${totalModelMentions} business-model topic mention(s) (NOT purchase signals), ${purchaseIntentCount} conditional purchase-intent statement(s), ${wtpCount} explicit willingness-to-pay/price-point statement(s), and 0 actual payment commitments (synthetic simulation).`,
  };

  const supportiveArchetypes = Array.from(
    new Set(agents.filter((a) => a.currentSentiment >= 0.2).map((a) => a.archetype))
  ).slice(0, 2);
  const cautiousArchetypes = Array.from(
    new Set(agents.filter((a) => a.currentSentiment < 0.2).map((a) => a.archetype))
  ).slice(0, 2);
  const earlySegments = supportiveArchetypes.length > 0 ? supportiveArchetypes : ['EARLY_ADOPTER'];
  const cautiousSegments = cautiousArchetypes.length > 0 ? cautiousArchetypes : ['VALUE_OPTIMIZER', 'SKEPTIC'];

  if (isNetworkingScenario) {
    const payPerIntroCount = countMatches(/\b(per intro|per introduction|pay-per|outcome|success fee|per match)\b/);
    const networkingModels = [
      {
        model: 'Subscription',
        viabilityAssessment:
          subCount > 0
            ? `Referenced in ${subCount} interaction(s); depends on recurring match quality.`
            : 'Insufficient direct evidence; recurring fee viability is unverified.',
        preferredBySegments: earlySegments,
        keyRisks: 'High churn if introductions are infrequent or cold-start liquidity is low.',
        evidenceCount: subCount,
      },
      {
        model: 'Freemium',
        viabilityAssessment:
          freemiumCount > 0
            ? `Referenced in ${freemiumCount} interaction(s); lowers initial adoption friction.`
            : 'Supports top-of-funnel liquidity, but free tier risks spam and low-intent signups.',
        preferredBySegments: cautiousSegments,
        keyRisks: 'Free users can flood high-value targets with low-signal intros.',
        evidenceCount: freemiumCount,
      },
      {
        model: 'Pay-Per-Introduction',
        viabilityAssessment:
          payPerIntroCount > 0
            ? `Referenced in ${payPerIntroCount} interaction(s); aligns cost with verified warm outcomes.`
            : 'Aligns payment with realized value, though who pays (sender vs receiver) remains unresolved.',
        preferredBySegments: cautiousSegments,
        keyRisks: 'Transactional framing can feel awkward in relationship-driven networks.',
        evidenceCount: payPerIntroCount,
      },
      {
        model: 'Premium / Vetted Networking',
        viabilityAssessment:
          premiumCount > 0
            ? `Referenced in ${premiumCount} interaction(s); appeals to quality-sensitive operators if verification is strict.`
            : 'Requires strict identity vetting and curated supply before charging premium rates.',
        preferredBySegments: earlySegments,
        keyRisks: 'Smaller addressable pool and high vetting/moderation overhead.',
        evidenceCount: premiumCount,
      },
    ];

    return {
      interestVsPurchaseIntent: `Conceptual support (${finalDist.supportivePct.toFixed(1)}%) and business-model topic mentions (${totalModelMentions}/${interactions.length}) are NOT purchase signals. Conditional purchase intent appeared in ${purchaseIntentCount} interaction(s), explicit willingness-to-pay in ${wtpCount} interaction(s), and actual payment commitments are 0 (synthetic simulation).`,
      evidenceBreakdown,
      dimensions: [
        mkDim('1. Network Cold-Start Problem', countMatches(/\b(cold start|chicken|egg|empty|initial users|early density)\b/), 'Agents examined early network density and cold-start risk'),
        mkDim('2. User Trust & Identity Verification', countMatches(/\b(trust|verify|verification|credential|authentic|identity)\b/), 'Agents raised identity verification and credibility requirements'),
        mkDim('3. Investor Willingness to Receive Intros', countMatches(/\b(investor|vc|angel|inbound|pitch|warm intro)\b/), 'Agents evaluated investor receptivity and inbound filtering'),
        mkDim('4. Match Quality & Relevance', countMatches(/\b(match|relevant|relevance|quality|curat|noise|signal)\b/), 'Agents debated signal-to-noise ratio and match relevance'),
        mkDim('5. User Retention & Repeat Usage', countMatches(/\b(retain|retention|repeat|churn|habit|long-term)\b/), 'Agents questioned repeat usage after initial connections'),
        mkDim('6. Willingness to Pay', wtpCount, 'Agents evaluated actual payment commitment'),
        mkDim('7. Who Pays for an Introduction', countMatches(/\b(who pays|sender|founder pays|two-sided|charge)\b/), 'Agents discussed which side of the network should pay'),
        mkDim('8. Competing Alternatives (LinkedIn & Founder Communities)', countMatches(/\b(linkedin|community|communities|twitter|x\.com|slack|whatsapp|alternative)\b/), 'Agents compared against LinkedIn and existing communities'),
        mkDim('9. Instagram API Limitations & Platform Dependency', countMatches(/\b(instagram|meta|api|dm|platform|scrape|policy|rate limit)\b/), 'Agents raised Instagram platform/API dependency risks'),
        mkDim('10. Privacy, Consent & Unwanted Introductions', countMatches(/\b(privacy|consent|opt-in|unwanted|permission|data)\b/), 'Agents flagged consent and unwanted outreach concerns'),
        mkDim('11. Spam, Fake Profiles & Abuse', countMatches(/\b(spam|fake|bot|abuse|scam|noise)\b/), 'Agents warned about spam, fake profiles, and abuse vectors'),
        mkDim('12. Network Liquidity & Match Probability', countMatches(/\b(liquid|liquidity|pool|density|critical mass|probability)\b/), 'Agents assessed liquidity and match probability'),
      ],
      businessModelComparison: networkingModels,
    };
  }

  const businessModelComparison = isHardwareOrDeviceScenario
    ? [
        {
          model: 'One-Time Hardware Purchase',
          viabilityAssessment:
            oneTimeCount > 0
              ? `Mentioned in ${oneTimeCount} interaction(s); buyers prefer owning the device without forced recurring fees.`
              : 'No explicit hardware price-point validation recorded; upfront cost sensitivity should be tested.',
          preferredBySegments: cautiousSegments,
          keyRisks: 'Upfront hardware price barrier and thinner ongoing software margin.',
          evidenceCount: oneTimeCount,
        },
        {
          model: 'Hardware + Optional AI Subscription',
          viabilityAssessment:
            subCount > 0
              ? `Mentioned in ${subCount} interaction(s); recurring AI fees face resistance unless ongoing personalization value is clear.`
              : 'Insufficient evidence that buyers will accept a recurring fee on top of device purchase.',
          preferredBySegments: earlySegments,
          keyRisks: 'Subscription fatigue if core hardware works poorly without the paid AI tier.',
          evidenceCount: subCount,
        },
        {
          model: 'Premium AI Feature Tier',
          viabilityAssessment:
            premiumCount > 0
              ? `Mentioned in ${premiumCount} interaction(s); separating advanced AI insights into an optional tier lowers base friction.`
              : 'Viability depends on whether advanced AI features deliver measurable daily value.',
          preferredBySegments: earlySegments,
          keyRisks: 'Free/base users may never upgrade if baseline experience is sufficient.',
          evidenceCount: premiumCount,
        },
        {
          model: 'Bundled Device-Service Pricing',
          viabilityAssessment:
            bundleCount > 0
              ? `Mentioned in ${bundleCount} interaction(s); bundling 6-12 months of AI service reduces perceived subscription lock-in.`
              : 'Unverified in deliberations; test bundled intro pricing vs. separate hardware/AI pricing.',
          preferredBySegments: cautiousSegments,
          keyRisks: 'Higher initial checkout price can deter budget-constrained buyers.',
          evidenceCount: bundleCount,
        },
      ]
    : isMarketplaceScenario
      ? [
          {
            model: 'Transaction Commission',
            viabilityAssessment:
              usageCount > 0
                ? `Mentioned in ${usageCount} interaction(s); aligns platform revenue directly with completed transactions.`
                : 'Insufficient evidence on acceptable take-rate percentage.',
            preferredBySegments: cautiousSegments,
            keyRisks: 'Disintermediation if buyers and sellers transact off-platform.',
            evidenceCount: usageCount,
          },
          {
            model: 'Freemium + Pro Tools',
            viabilityAssessment:
              freemiumCount > 0
                ? `Mentioned in ${freemiumCount} interaction(s); lowers supply onboarding friction.`
                : 'Helps seed supply, though conversion to paid pro tools is unverified.',
            preferredBySegments: earlySegments,
            keyRisks: 'Low free-to-paid conversion without clear workflow lock-in.',
            evidenceCount: freemiumCount,
          },
          {
            model: 'Monthly Subscription',
            viabilityAssessment:
              subCount > 0
                ? `Mentioned in ${subCount} interaction(s); requires consistent repeat usage to justify recurring fees.`
                : 'Recurring fee viability is unverified in current deliberations.',
            preferredBySegments: earlySegments,
            keyRisks: 'Churn among infrequent buyers or seasonal sellers.',
            evidenceCount: subCount,
          },
          {
            model: 'Featured / Promoted Listings',
            viabilityAssessment:
              premiumCount > 0
                ? `Mentioned in ${premiumCount} interaction(s); monetizes high-intent supply.`
                : 'Requires sufficient marketplace traffic before promoted placement has value.',
            preferredBySegments: earlySegments,
            keyRisks: 'Degrades buyer trust if promoted results lower match quality.',
            evidenceCount: premiumCount,
          },
        ]
      : [
          {
            model: 'Monthly / Annual Subscription',
            viabilityAssessment:
              subCount > 0
                ? `Mentioned in ${subCount} interaction(s); viability depends on demonstrable repeat value.`
                : 'Insufficient direct evidence; recurring willingness to pay remains unverified.',
            preferredBySegments: earlySegments,
            keyRisks: 'Subscription fatigue and churn if core problem is episodic.',
            evidenceCount: subCount,
          },
          {
            model: 'Freemium + Paid Upgrade',
            viabilityAssessment:
              freemiumCount > 0
                ? `Mentioned in ${freemiumCount} interaction(s); lowers initial trust and trial barriers.`
                : 'Reduces adoption friction for cautious evaluators; upgrade triggers need testing.',
            preferredBySegments: cautiousSegments,
            keyRisks: 'High support/compute costs from non-paying free users.',
            evidenceCount: freemiumCount,
          },
          {
            model: 'Usage-Based / Pay-Per-Use',
            viabilityAssessment:
              usageCount > 0
                ? `Mentioned in ${usageCount} interaction(s); matches spend to actual usage.`
                : 'Appeals to budget-conscious users who avoid fixed monthly commitments.',
            preferredBySegments: cautiousSegments,
            keyRisks: 'Unpredictable revenue and usage hesitation if pricing feels metered.',
            evidenceCount: usageCount,
          },
          {
            model: 'Premium / Pro Tier',
            viabilityAssessment:
              premiumCount > 0
                ? `Mentioned in ${premiumCount} interaction(s); captures higher willingness to pay from power users.`
                : 'Requires clear differentiation between core utility and pro features.',
            preferredBySegments: earlySegments,
            keyRisks: 'Over-gating essential features hurts word-of-mouth.',
            evidenceCount: premiumCount,
          },
        ];

  const demandCount = countMatches(/\b(need|demand|problem|pain|useful|solve|want)\b/);
  const priceCount = countMatches(/\b(price|pricing|cost|expensive|cheap|fee|tier|discount)\b/);
  const compCount = countMatches(/\b(competitor|alternative|substitute|existing|already use|excel|manual|incumbent)\b/);
  const techCount = countMatches(/\b(technical|accuracy|feasible|latency|integration|bug|reliable|quality|hardware|sensor)\b/);
  const trustCount = countMatches(/\b(trust|privacy|security|skeptic|risk|transparent|scam|reliable|safety)\b/);
  const distCount = countMatches(/\b(discover|channel|marketing|onboard|word of mouth|distribution|acquire)\b/);
  const retentionCount = countMatches(/\b(retain|retention|repeat|churn|habit|daily|long-term|stick)\b/);
  const bizCount = countMatches(/\b(margin|unit economics|revenue|business model|monetize|sustainable|profit)\b/);
  const regCount = countMatches(/\b(regulation|regulatory|legal|compliance|gdpr|privacy law|license|fda|safety)\b/);

  return {
    interestVsPurchaseIntent: `Conceptual support (${finalDist.supportivePct.toFixed(1)}%) and business-model topic mentions (${totalModelMentions}/${interactions.length}) are NOT purchase signals. Conditional purchase intent appeared in ${purchaseIntentCount} interaction(s), explicit willingness-to-pay in ${wtpCount} interaction(s), and actual payment commitments are 0 (synthetic simulation). Interest must not be conflated with proven willingness to pay.`,
    evidenceBreakdown,
    dimensions: [
      mkDim('1. Customer Demand', demandCount, 'Agents discussed core problem urgency and utility'),
      mkDim('2. Willingness to Pay', wtpCount, 'Agents evaluated actual payment commitment'),
      mkDim('3. Pricing Sensitivity', priceCount, 'Agents debated price levels, tiers, or affordability'),
      mkDim(
        '4. Customer Segments',
        communities.length,
        `${communities.length} distinct cluster(s) identified across ${domain.slice(0, 60)}`
      ),
      mkDim('5. Competition & Substitutes', compCount, 'Agents compared against existing alternatives/substitutes'),
      mkDim('6. Technical Feasibility', techCount, 'Agents questioned technical accuracy or implementation'),
      mkDim('7. Trust & Adoption Barriers', trustCount, 'Agents raised trust, privacy, or switching barriers'),
      mkDim('8. Distribution & Acquisition', distCount, 'Agents discussed discovery or onboarding channels'),
      mkDim('9. Retention & Repeat Usage', retentionCount, 'Agents evaluated long-term habit or churn risk'),
      mkDim('10. Business Model Viability', bizCount, 'Agents examined monetization and unit economics'),
      mkDim('11. Regulatory Considerations', regCount, 'Agents raised compliance or legal considerations'),
      mkDim(
        '12. Unresolved Assumptions',
        frictionPoints.length,
        `${frictionPoints.length} open friction theme(s) remain unresolved`
      ),
    ],
    businessModelComparison,
  };
}

export function auditReportConsistency(
  report: IntelligenceReport,
  actualAgentCount: number,
  agents?: Array<{ id: string; name: string; role: string; archetype: string }>
): { passed: boolean; checks: string[]; warnings: string[] } {
  const checks: string[] = [];
  const warnings: string[] = [];

  const finalDist = report.sentimentAnalytics.finalDistribution;
  const distSum = finalDist.supportiveCount + finalDist.neutralCount + finalDist.opposedCount;
  if (distSum === actualAgentCount) {
    checks.push(`Agent stance counts sum to ${actualAgentCount}`);
  } else {
    warnings.push(`Stance counts sum (${distSum}) != agentCount (${actualAgentCount})`);
  }

  // Verify support % matches actual supportiveCount / totalAgents
  if (actualAgentCount > 0) {
    const expectedSupportPct = Math.round((finalDist.supportiveCount / actualAgentCount) * 1000) / 10;
    if (Math.abs(finalDist.supportivePct - expectedSupportPct) <= 0.2) {
      checks.push(`Support percentage (${finalDist.supportivePct}%) matches supportiveCount (${finalDist.supportiveCount}/${actualAgentCount})`);
    } else {
      warnings.push(`Support percentage (${finalDist.supportivePct}%) mismatches ${expectedSupportPct}%`);
    }
  }

  const pctSum = finalDist.supportivePct + finalDist.neutralPct + finalDist.opposedPct;
  if (Math.abs(pctSum - 100) <= 0.5 || actualAgentCount === 0) {
    checks.push(`Stance percentages sum consistently (${pctSum.toFixed(1)}%)`);
  } else {
    warnings.push(`Stance percentages sum to ${pctSum.toFixed(1)}% instead of ~100%`);
  }

  // Strict mind changer validation: must have shiftedCategory === true AND fromStance !== toStance AND |delta| >= 0.05
  const invalidMindChangers = report.opinionEvolution.mindChangers.filter(
    (m) => !m.shiftedCategory || m.fromStance === m.toStance || Math.abs(m.delta) < 0.05
  );
  if (invalidMindChangers.length === 0 && report.opinionEvolution.totalMindChangers === report.opinionEvolution.mindChangers.length) {
    checks.push(`Mind changers (${report.opinionEvolution.totalMindChangers}) all represent genuine core stance changes`);
  } else {
    warnings.push(`Found ${invalidMindChangers.length} invalid mind changer(s) without a core stance change`);
  }

  // Sequential cluster IDs (0..k-1) and exact population sum
  const clusters = report.consensusMetrics.communities;
  const clusterSum = clusters.reduce((acc, c) => acc + c.memberCount, 0);
  const sequentialIds = clusters.every((c, idx) => c.communityId === idx);
  if (clusterSum === actualAgentCount && sequentialIds) {
    checks.push(`Cluster IDs are sequential (0..${Math.max(0, clusters.length - 1)}) and sum to ${actualAgentCount}`);
  } else {
    if (clusterSum !== actualAgentCount) warnings.push(`Cluster member counts (${clusterSum}) != agentCount (${actualAgentCount})`);
    if (!sequentialIds) warnings.push(`Cluster IDs have gaps: [${clusters.map((c) => c.communityId).join(', ')}]`);
  }

  // Check consensus vs polarization contradiction
  if (report.consensusMetrics.finalConsensus >= 0.75 && report.consensusMetrics.polarizationIndex >= 0.50) {
    warnings.push('High consensus and high polarization reported simultaneously — inspect dispersion vs faction split');
  } else {
    checks.push('Consensus and polarization metrics are mutually consistent');
  }

  // Check risk unique agent counts do not exceed population
  const invalidRisks = (report.opportunitiesAndRisks || []).filter(
    (r) => typeof r.affectedAgentsCount === 'number' && r.affectedAgentsCount > actualAgentCount
  );
  if (invalidRisks.length === 0) {
    checks.push('Risk affected-agent counts are within population bounds');
  } else {
    warnings.push(`${invalidRisks.length} risk(s) report affectedAgentsCount > totalAgents`);
  }

  // Check executive summary vs detailed findings (anti-hallucination)
  const summaryLower = report.summary.executiveSummary.toLowerCase();
  const positiveMindChangers = report.opinionEvolution.mindChangers.filter((m) => m.delta > 0).length;
  let summaryConflict = false;

  if (finalDist.opposedPct >= 60 && summaryLower.includes('broad consensus') && !summaryLower.includes('opposed')) {
    warnings.push('Executive summary wording conflicts with >=60% opposed population');
    summaryConflict = true;
  }
  if (positiveMindChangers === 0 && /convert(ed|ing)\s+skeptic/i.test(report.summary.executiveSummary)) {
    warnings.push('Executive summary claims skeptics were converted when positive stance changers == 0');
    summaryConflict = true;
  }
  if (report.consensusMetrics.consensusDelta < -0.05 && /solidif(y|ied|ying)\s+.*consensus/i.test(report.summary.executiveSummary)) {
    warnings.push('Executive summary claims consensus solidified while consensusDelta is negative');
    summaryConflict = true;
  }
  if (!summaryConflict) {
    checks.push('Executive summary aligns with underlying distribution and stance trajectories');
  }

  // Persona identity consistency check (when agent records are provided)
  if (agents && agents.length > 0) {
    const agentById = new Map(agents.map((a) => [a.id, a]));
    const nameSet = new Set(agents.map((a) => a.name.trim().toLowerCase()));
    if (nameSet.size !== agents.length) {
      warnings.push(`Duplicate persona names detected (${agents.length - nameSet.size} duplicate(s))`);
    } else {
      checks.push('All persona names are unique');
    }

    const identityMismatches = report.opinionEvolution.mindChangers.filter((mc) => {
      const ref = agentById.get(mc.agentId);
      return !ref || ref.name !== mc.agentName || ref.role !== mc.role || ref.archetype !== mc.archetype;
    });
    const allInfluencers = [
      ...report.influencers.topPersuaders,
      ...report.influencers.bridgeAgents,
      ...report.influencers.communityLeaders,
    ];
    const influencerMismatches = allInfluencers.filter((inf) => {
      const ref = agentById.get(inf.agentId);
      return !ref || ref.name !== inf.agentName || ref.role !== inf.role || ref.archetype !== inf.archetype;
    });
    const agentByName = new Map(agents.map((a) => [a.name, a]));
    const quoteRoleMismatches = report.frictionPoints
      .flatMap((fp) => fp.sampleQuotes)
      .filter((sq) => {
        const ref = agentByName.get(sq.agentName);
        return !ref || ref.role !== sq.role;
      });

    if (identityMismatches.length === 0 && influencerMismatches.length === 0 && quoteRoleMismatches.length === 0) {
      checks.push('Persona identities, roles, and archetypes match across mind changers, influencers, quotes, and agent records');
    } else {
      warnings.push(
        `Persona identity mismatch detected (mindChangers=${identityMismatches.length}, influencers=${influencerMismatches.length}, quotes=${quoteRoleMismatches.length})`
      );
    }
  }

  // Trajectory R0 / Final consistency check
  const trajectories = report.sentimentAnalytics.trajectories;
  if (trajectories.length > 0) {
    const r0 = trajectories[0];
    const last = trajectories[trajectories.length - 1];
    const r0Match = Math.abs(r0.supportivePct - report.sentimentAnalytics.initialDistribution.supportivePct) <= 0.2;
    const lastMatch = Math.abs(last.supportivePct - finalDist.supportivePct) <= 0.2;
    if (r0Match && lastMatch) {
      checks.push('Round trajectories (R0..Final) match initial and final stance distributions');
    } else {
      warnings.push('Round trajectory endpoints diverge from initial/final stance distributions');
    }
  }

  return {
    passed: warnings.length === 0,
    checks,
    warnings,
  };
}
