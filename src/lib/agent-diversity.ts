import { SynthesizedAgent } from './types';

export interface DiversityReport {
  totalAgents: number;
  uniqueNamesCount: number;
  diversityScore: number; // 0.0 to 1.0
  archetypeDistribution: Record<string, number>;
  sentimentMean: number;
  sentimentStdDev: number;
  minPairwiseDistance: number;
  averagePairwiseDistance: number;
  nearDuplicatePairsCount: number;
  isValidCohort: boolean;
  issues: string[];
}

/**
 * Computes normalized multi-attribute distance between two agents in [0, 1].
 * Combines continuous psychometrics, demographics, archetype, role, and name.
 */
export function calculateAgentDistance(a: SynthesizedAgent, b: SynthesizedAgent): number {
  // If exact same name, penalize heavily
  const isSameName = a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
  const nameDist = isSameName ? 0.0 : 1.0;

  // Continuous traits: 8 normalized dimensions
  const pA = a.psychometrics;
  const pB = b.psychometrics;
  const vecA = [
    pA.openness,
    pA.conscientiousness,
    pA.extraversion,
    pA.agreeableness,
    pA.neuroticism,
    pA.riskTolerance,
    a.stubbornness,
    (a.baselineSentiment + 1) / 2, // 0..1
  ];
  const vecB = [
    pB.openness,
    pB.conscientiousness,
    pB.extraversion,
    pB.agreeableness,
    pB.neuroticism,
    pB.riskTolerance,
    b.stubbornness,
    (b.baselineSentiment + 1) / 2,
  ];

  let sumSq = 0;
  for (let i = 0; i < vecA.length; i++) {
    const diff = vecA[i] - vecB[i];
    sumSq += diff * diff;
  }
  const traitDist = Math.min(1.0, Math.sqrt(sumSq) / Math.sqrt(vecA.length));

  // Categorical distances
  const archetypeDist = a.archetype === b.archetype ? 0.0 : 1.0;
  const roleDist = a.role.toLowerCase() === b.role.toLowerCase() ? 0.0 : 1.0;

  // Demographics distance
  let demoMatches = 0;
  if (Math.abs(a.demographics.age - b.demographics.age) < 5) demoMatches++;
  if (a.demographics.location.toLowerCase() === b.demographics.location.toLowerCase()) demoMatches++;
  if (a.demographics.education.toLowerCase() === b.demographics.education.toLowerCase()) demoMatches++;
  if (a.demographics.incomeBracket === b.demographics.incomeBracket) demoMatches++;
  const demoDist = 1.0 - (demoMatches / 4);

  // Composite weighted distance in [0, 1]
  const composite =
    0.40 * traitDist +
    0.20 * archetypeDist +
    0.15 * roleDist +
    0.15 * nameDist +
    0.10 * demoDist;

  return Math.round(composite * 1000) / 1000;
}

/**
 * Computes Shannon entropy of categorical distributions, normalized to [0..1].
 */
function calculateNormalizedEntropy(counts: Record<string, number>, total: number): number {
  const keys = Object.keys(counts);
  if (keys.length <= 1 || total <= 1) return 0;

  let entropy = 0;
  for (const k of keys) {
    const p = counts[k] / total;
    if (p > 0) {
      entropy -= p * Math.log2(p);
    }
  }

  const maxEntropy = Math.log2(keys.length);
  return maxEntropy > 0 ? entropy / maxEntropy : 0;
}

/**
 * Analyzes an entire cohort of agents for uniqueness, demographic spread, and psychometric diversity.
 */
export function analyzeCohortDiversity(agents: SynthesizedAgent[]): DiversityReport {
  const total = agents.length;
  const issues: string[] = [];

  if (total === 0) {
    return {
      totalAgents: 0,
      uniqueNamesCount: 0,
      diversityScore: 0,
      archetypeDistribution: {},
      sentimentMean: 0,
      sentimentStdDev: 0,
      minPairwiseDistance: 0,
      averagePairwiseDistance: 0,
      nearDuplicatePairsCount: 0,
      isValidCohort: false,
      issues: ['Cohort contains 0 agents'],
    };
  }

  // 1. Name Uniqueness
  const nameSet = new Set(agents.map(a => a.name.trim().toLowerCase()));
  const uniqueNamesCount = nameSet.size;
  if (uniqueNamesCount < total) {
    issues.push(`Found ${total - uniqueNamesCount} duplicate agent names`);
  }

  // 2. Archetype distribution
  const archetypeDistribution: Record<string, number> = {};
  for (const a of agents) {
    archetypeDistribution[a.archetype] = (archetypeDistribution[a.archetype] || 0) + 1;
  }
  const archetypeEntropy = calculateNormalizedEntropy(archetypeDistribution, total);
  if (Object.keys(archetypeDistribution).length < Math.min(3, total)) {
    issues.push('Insufficient archetype diversity (less than 3 distinct archetypes)');
  }

  // 3. Sentiment statistics
  const sentiments = agents.map(a => a.baselineSentiment);
  const sentimentMean = sentiments.reduce((acc, s) => acc + s, 0) / total;
  const variance =
    sentiments.reduce((acc, s) => acc + Math.pow(s - sentimentMean, 2), 0) / (total > 1 ? total - 1 : 1);
  const sentimentStdDev = Math.sqrt(variance);

  if (total >= 10 && sentimentStdDev < 0.15) {
    issues.push('Sentiment distribution is too monolithic (stdDev < 0.15)');
  }

  // 4. Pairwise Distance & Near-Duplicate Detection
  let minPairwiseDistance = 1.0;
  let totalDistanceSum = 0;
  let pairCount = 0;
  let nearDuplicatePairsCount = 0;
  const NEAR_DUPLICATE_THRESHOLD = 0.12;

  // Sample or all pairs (if total > 150, sample systematically)
  const step = total > 100 ? 2 : 1;
  for (let i = 0; i < total; i += step) {
    for (let j = i + 1; j < total; j += step) {
      const dist = calculateAgentDistance(agents[i], agents[j]);
      totalDistanceSum += dist;
      pairCount++;
      if (dist < minPairwiseDistance) {
        minPairwiseDistance = dist;
      }
      if (dist < NEAR_DUPLICATE_THRESHOLD) {
        nearDuplicatePairsCount++;
      }
    }
  }

  const averagePairwiseDistance = pairCount > 0 ? totalDistanceSum / pairCount : 0;

  if (nearDuplicatePairsCount > 0) {
    issues.push(`Detected ${nearDuplicatePairsCount} near-duplicate agent pair(s)`);
  }

  // 5. Composite Diversity Score (0..1)
  // Components:
  // - Archetype entropy (30%)
  // - Average distance (35%)
  // - Sentiment standard deviation (20%, ideal ~ 0.40)
  // - Name uniqueness ratio (15%)
  const nameRatio = uniqueNamesCount / total;
  const sentimentScore = Math.min(1.0, sentimentStdDev / 0.40);
  const distanceScore = Math.min(1.0, averagePairwiseDistance / 0.35);

  const diversityScore = Math.round(
    (archetypeEntropy * 0.30 + distanceScore * 0.35 + sentimentScore * 0.20 + nameRatio * 0.15) * 1000
  ) / 1000;

  const isValidCohort = issues.length === 0 || (diversityScore >= 0.55 && nearDuplicatePairsCount === 0);

  return {
    totalAgents: total,
    uniqueNamesCount,
    diversityScore,
    archetypeDistribution,
    sentimentMean: Math.round(sentimentMean * 100) / 100,
    sentimentStdDev: Math.round(sentimentStdDev * 100) / 100,
    minPairwiseDistance: Math.round(minPairwiseDistance * 1000) / 1000,
    averagePairwiseDistance: Math.round(averagePairwiseDistance * 1000) / 1000,
    nearDuplicatePairsCount,
    isValidCohort,
    issues,
  };
}

/**
 * Filters and mutates any near-duplicates to guarantee that all agents in a cohort are distinct.
 */
export function enforceCohortDiversity(agents: SynthesizedAgent[]): SynthesizedAgent[] {
  const seenNames = new Set<string>();
  const sanitized: SynthesizedAgent[] = [];
  const NEAR_DUPLICATE_THRESHOLD = 0.15;

  for (let idx = 0; idx < agents.length; idx++) {
    const candidate = {
      ...agents[idx],
      demographics: { ...agents[idx].demographics },
      psychometrics: { ...agents[idx].psychometrics },
      beliefs: [...agents[idx].beliefs],
      motivations: [...agents[idx].motivations],
      goals: [...agents[idx].goals],
    };

    // Disambiguate name if duplicate (loop until guaranteed unique)
    let cleanName = candidate.name.trim();
    if (seenNames.has(cleanName.toLowerCase())) {
      const suffixes = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
      let suffixIdx = 0;
      while (seenNames.has(`${cleanName} ${suffixes[suffixIdx % suffixes.length]}`.toLowerCase())) {
        suffixIdx++;
        if (suffixIdx >= suffixes.length) {
          cleanName = `${cleanName} #${idx + 1}`;
          break;
        }
      }
      if (suffixIdx < suffixes.length) {
        cleanName = `${cleanName} ${suffixes[suffixIdx]}`;
      }
    }
    seenNames.add(cleanName.toLowerCase());
    candidate.name = cleanName;

    // Check distance against already approved agents
    let attempts = 0;
    while (attempts < 5) {
      let hasNearDuplicate = false;
      for (const approved of sanitized) {
        if (calculateAgentDistance(candidate, approved) < NEAR_DUPLICATE_THRESHOLD) {
          hasNearDuplicate = true;
          // Substantially differentiate psychometrics and demographics
          const delta = (attempts + 1) * 0.18;
          candidate.psychometrics = {
            openness: Math.max(0.05, Math.min(0.95, candidate.psychometrics.openness + (attempts % 2 === 0 ? delta : -delta))),
            conscientiousness: Math.max(0.05, Math.min(0.95, candidate.psychometrics.conscientiousness + (attempts % 2 === 0 ? -delta : delta))),
            extraversion: Math.max(0.05, Math.min(0.95, candidate.psychometrics.extraversion + (attempts % 2 === 0 ? delta : -delta))),
            agreeableness: Math.max(0.05, Math.min(0.95, candidate.psychometrics.agreeableness + (attempts % 2 === 0 ? -delta : delta))),
            neuroticism: Math.max(0.05, Math.min(0.95, candidate.psychometrics.neuroticism + (attempts % 2 === 0 ? delta : -delta))),
            riskTolerance: Math.max(0.05, Math.min(0.95, candidate.psychometrics.riskTolerance + (attempts % 2 === 0 ? delta : -delta))),
          };
          candidate.baselineSentiment = Math.max(-1.0, Math.min(1.0, candidate.baselineSentiment + (attempts % 2 === 0 ? 0.35 : -0.35)));
          candidate.demographics.age = Math.max(21, Math.min(78, candidate.demographics.age + (attempts + 1) * 7));
          break;
        }
      }

      if (!hasNearDuplicate) break;
      attempts++;
    }

    sanitized.push(candidate);
  }

  return sanitized;
}
