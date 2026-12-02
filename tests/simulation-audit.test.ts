import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSentimentMetrics,
  computeConsensusScore,
  analyzeOpinionEvolution,
  analyzeCommunities,
  buildMetricDefinitions,
  buildMarketAnalysis,
  auditReportConsistency,
} from '../src/lib/analytics-engine';
import { generateProceduralAgent } from '../src/lib/agent-generator';
import { analyzeCohortDiversity, enforceCohortDiversity } from '../src/lib/agent-diversity';
import type { IntelligenceReport } from '../src/lib/analytics-schemas';

function makeAgent(
  idx: number,
  baselineSentiment: number,
  currentSentiment: number,
  archetype = 'PRAGMATIST',
  currentStance = 'Evaluates trade-offs carefully.'
) {
  return {
    id: `00000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
    name: `Agent ${idx}`,
    role: 'Buyer',
    archetype,
    baselineSentiment,
    currentSentiment,
    currentStance,
    stubbornness: 0.75,
  };
}

describe('Simulation Intelligence & Report Accuracy Audit', () => {
  it('1. Strong agreement yields high support, high consensus, and low polarization', () => {
    const sentiments = [0.75, 0.8, 0.7, 0.85, 0.65, 0.72, 0.78, 0.82];
    const dist = calculateSentimentMetrics(sentiments);
    const consensus = computeConsensusScore(dist.standardDeviation, dist.supportivePct, dist.opposedPct);

    assert.equal(dist.supportivePct, 100);
    assert.equal(dist.opposedPct, 0);
    assert.equal(dist.polarizationIndex, 0);
    assert.ok(consensus >= 0.85, `Expected high consensus >= 0.85, got ${consensus}`);
  });

  it('2. Strong disagreement yields high opposition, high consensus on opposition, and low polarization', () => {
    const sentiments = [-0.75, -0.8, -0.7, -0.85, -0.65, -0.72, -0.78, -0.82];
    const dist = calculateSentimentMetrics(sentiments);
    const consensus = computeConsensusScore(dist.standardDeviation, dist.supportivePct, dist.opposedPct);

    assert.equal(dist.opposedPct, 100);
    assert.equal(dist.supportivePct, 0);
    assert.equal(dist.polarizationIndex, 0);
    assert.ok(consensus >= 0.85);
  });

  it('3. High polarization (50/50 split) yields high polarizationIndex and low consensus without contradiction', () => {
    const sentiments = [0.85, 0.8, 0.75, 0.9, -0.85, -0.8, -0.75, -0.9];
    const dist = calculateSentimentMetrics(sentiments);
    const consensus = computeConsensusScore(dist.standardDeviation, dist.supportivePct, dist.opposedPct);

    assert.equal(dist.supportivePct, 50);
    assert.equal(dist.opposedPct, 50);
    assert.ok(dist.polarizationIndex >= 0.9, `Expected polarization >= 0.9, got ${dist.polarizationIndex}`);
    assert.ok(consensus <= 0.15, `Expected low consensus <= 0.15 when polarized, got ${consensus}`);
  });

  it('4. Mixed opinions sum to 100% across supportive, neutral, and opposed', () => {
    const sentiments = [0.6, 0.3, 0.0, -0.1, -0.5, -0.7];
    const dist = calculateSentimentMetrics(sentiments);
    assert.equal(dist.supportiveCount, 2);
    assert.equal(dist.neutralCount, 2);
    assert.equal(dist.opposedCount, 2);
    assert.ok(Math.abs(dist.supportivePct + dist.neutralPct + dist.opposedPct - 100) < 0.2);
  });

  it('5. No opinion changes: zero sentiment delta is NEVER counted as a mind changer even with prose currentStance', () => {
    const agents = [
      makeAgent(1, 0.5, 0.5, 'EARLY_ADOPTER', 'Prose sentence that differs from SUPPORTIVE enum'),
      makeAgent(2, -0.4, -0.4, 'SKEPTIC', 'Remains skeptical about pricing'),
      makeAgent(3, 0.0, 0.0, 'PRAGMATIST', 'Undecided on adoption'),
    ];
    const res = analyzeOpinionEvolution(agents, []);
    assert.equal(res.mindChangers.length, 0);
    assert.equal(res.unchangedCount, 3);
  });

  it('6. Genuine opinion changes are tracked with direction, explanation, and unchangedCount', () => {
    const agents = [
      makeAgent(1, -0.35, 0.45, 'SKEPTIC', 'Convinced by ROI breakdown'),
      makeAgent(2, 0.5, 0.5, 'EARLY_ADOPTER', 'Still supportive'),
    ];
    const interactions = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        round: { roundNumber: 2 },
        senderId: agents[1].id,
        sender: { name: agents[1].name, role: agents[1].role },
        recipientId: agents[0].id,
        interactionType: 'DEBATE',
        content: 'Concrete unit economics reduce payback to 2 months.',
        decisionRationale: 'Evidence-based peer rebuttal',
        recipientSentimentDelta: 0.8,
      },
    ];

    const res = analyzeOpinionEvolution(agents, interactions);
    assert.equal(res.mindChangers.length, 1);
    assert.equal(res.unchangedCount, 1);
    assert.equal(res.mindChangers[0].fromStance, 'OPPOSED');
    assert.equal(res.mindChangers[0].toStance, 'SUPPORTIVE');
    assert.equal(res.mindChangers[0].delta, 0.8);
    assert.ok(res.mindChangers[0].changeExplanation?.includes('+0.80'));
  });

  it('7. Missing or incomplete responses mark metrics as insufficientEvidence instead of inventing scores', () => {
    const dist = calculateSentimentMetrics([]);
    const defs = buildMetricDefinitions({
      totalAgents: 2,
      interactionCount: 0,
      finalDist: dist,
      finalConsensus: 0,
      convergenceTrend: 'STABLE',
      interactions: [],
      agents: [],
    });
    assert.ok(defs.every((d) => d.insufficientEvidence === true));
    assert.ok(defs.every((d) => d.value === 'Insufficient evidence'));
  });

  it('8. Community clustering separates diverse agents instead of collapsing into 1 cluster', () => {
    const agents = [
      makeAgent(1, 0.6, 0.7, 'EARLY_ADOPTER'),
      makeAgent(2, 0.5, 0.6, 'INNOVATOR'),
      makeAgent(3, 0.0, 0.05, 'PRAGMATIST'),
      makeAgent(4, -0.1, 0.0, 'VALUE_OPTIMIZER'),
      makeAgent(5, -0.6, -0.7, 'SKEPTIC'),
      makeAgent(6, -0.5, -0.6, 'RISK_AVOIDANT'),
    ];
    // Simulate collapsed label propagation map (all in community 0)
    const collapsed = new Map(agents.map((a) => [a.id, 0]));
    const clusters = analyzeCommunities(agents, collapsed);

    assert.equal(clusters.length, 3);
    assert.equal(clusters.reduce((s, c) => s + c.memberCount, 0), 6);
    assert.ok(clusters.every((c) => Boolean(c.clusterName) && (c.interClusterRelationships?.length ?? 0) === 2));
  });

  it('9. Market analysis distinguishes customer interest from purchase intent across 12 dimensions', () => {
    const dist = calculateSentimentMetrics([0.5, 0.3, -0.4]);
    const analysis = buildMarketAnalysis({
      domain: 'Consumer SaaS',
      finalDist: dist,
      interactions: [
        { content: 'The idea sounds interesting but price is too high to pay monthly.', decisionRationale: 'Cost concern' },
      ],
      frictionPoints: [],
      communities: [],
    });
    assert.equal(analysis.dimensions.length, 12);
    assert.ok(analysis.interestVsPurchaseIntent.includes('must not be conflated'));
  });

  it('10. Duplicate agent profiles are detected and deduplicated', () => {
    const a1 = generateProceduralAgent(0, 'Consumer home design app', 'Consumer Tech', 42);
    const dup = { ...a1 };
    const report = analyzeCohortDiversity([a1, dup]);
    assert.ok(report.nearDuplicatePairsCount >= 1);

    const deduped = enforceCohortDiversity([a1, dup]);
    assert.equal(deduped.length, 2);
    assert.notEqual(deduped[0].name, deduped[1].name);
  });

  it('11. Consumer scenario procedural agents do not inject REGULATOR archetype', () => {
    const agents = Array.from({ length: 12 }, (_, i) =>
      generateProceduralAgent(i, 'An AI 3D home design app for homeowners', 'Consumer Home Design', 100 + i)
    );
    assert.equal(agents.some((a) => a.archetype === 'REGULATOR'), false);
  });

  it('12. Audit detects conflicting executive summary and mismatched percentages/counts', () => {
    const brokenReport: IntelligenceReport = {
      simulationId: '00000000-0000-4000-8000-000000000001',
      title: 'Test',
      domain: 'SaaS',
      scenarioPrompt: 'Test scenario prompt',
      agentCount: 10,
      totalRounds: 3,
      completedRounds: 3,
      generatedAt: new Date().toISOString(),
      summary: {
        headline: 'Broad Consensus',
        executiveSummary: 'The simulation achieved broad consensus in favor.',
        primaryRecommendation: 'Proceed',
        confidenceScore: 0.8,
      },
      sentimentAnalytics: {
        initialDistribution: calculateSentimentMetrics([0.1, 0.2]),
        finalDistribution: {
          supportiveCount: 1,
          supportivePct: 10,
          neutralCount: 1,
          neutralPct: 10,
          opposedCount: 7, // Sums to 9, not 10!
          opposedPct: 70, // Sums to 90%, not 100%, and conflicts with "broad consensus"!
          averageSentiment: -0.5,
          variance: 0.1,
          standardDeviation: 0.3,
          polarizationIndex: 0.2,
        },
        overallSentimentShift: -0.6,
        convergenceTrend: 'STABLE',
        trajectories: [],
      },
      consensusMetrics: {
        initialConsensus: 0.5,
        finalConsensus: 0.6,
        consensusDelta: 0.1,
        polarizationIndex: 0.2,
        polarizationTrend: 'STABLE',
        communities: [
          {
            communityId: 0,
            memberCount: 5, // Sums to 5, not 10!
            dominantArchetype: 'SKEPTIC',
            averageSentiment: -0.5,
            internalConsensus: 0.7,
            ideologicalStance: 'OPPOSED',
          },
        ],
      },
      opinionEvolution: {
        totalMindChangers: 1,
        mindChangers: [
          {
            agentId: '00000000-0000-4000-8000-000000000002',
            agentName: 'Fake Changer',
            role: 'Buyer',
            archetype: 'PRAGMATIST',
            initialSentiment: 0.1,
            finalSentiment: 0.1,
            delta: 0, // Zero delta!
            shiftedCategory: false,
            fromStance: 'NEUTRAL',
            toStance: 'NEUTRAL',
            precedingInteractions: [],
          },
        ],
        persuasionResisters: [],
        mostInfluentialInteractions: [],
      },
      frictionPoints: [],
      influencers: { topPersuaders: [], bridgeAgents: [], communityLeaders: [] },
      opportunitiesAndRisks: [],
      strategicRecommendations: [],
      methodologyAndLimitations: {
        syntheticModelVersion: '1.4',
        populationModel: 'Test',
        limitations: [],
        uncertaintyStatement: 'Test',
      },
    };

    const audit = auditReportConsistency(brokenReport, 10);
    assert.equal(audit.passed, false);
    assert.ok(audit.warnings.length >= 4, `Expected >=4 audit warnings, got ${audit.warnings.length}`);
  });

  it('13. OPPOSED -> OPPOSED sentiment shift is NOT counted as a mind changer', () => {
    const agents = [
      makeAgent(1, -0.20, -0.52, 'SKEPTIC', 'More opposed'),
      makeAgent(2, 0.20, -0.21, 'EARLY_ADOPTER', 'Shifted to opposed'),
    ];
    const res = analyzeOpinionEvolution(agents, []);
    assert.equal(res.mindChangers.length, 1);
    assert.equal(res.mindChangers[0].agentName, 'Agent 2');
    assert.equal(res.withinStanceSentimentShifts.length, 1);
    assert.equal(res.withinStanceSentimentShifts[0].fromStance, 'OPPOSED');
    assert.equal(res.withinStanceSentimentShifts[0].toStance, 'OPPOSED');
  });

  it('14. Community clustering assigns sequential IDs (0..k-1) with no gaps', () => {
    const agents = [
      makeAgent(1, 0.5, 0.6, 'EARLY_ADOPTER'),
      makeAgent(2, 0.4, 0.5, 'INNOVATOR'),
      makeAgent(3, 0.3, 0.4, 'PRAGMATIST'),
      makeAgent(4, 0.3, 0.45, 'VALUE_OPTIMIZER'),
      makeAgent(5, -0.3, -0.4, 'SKEPTIC'),
      makeAgent(6, -0.4, -0.5, 'RISK_AVOIDANT'),
    ];
    const collapsed = new Map(agents.map((a) => [a.id, 0]));
    const clusters = analyzeCommunities(agents, collapsed);
    assert.deepEqual(
      clusters.map((c) => c.communityId),
      [0, 1]
    );
    assert.equal(clusters[0].clusterType, 'OPINION_CLUSTER');
    assert.ok(clusters[0].internalConsensusFormula?.includes('stdDev'));
  });

  it('15. Networking simulation market analysis covers 12 networking dimensions and 4 business models', () => {
    const dist = calculateSentimentMetrics([0.5, 0.3, -0.4]);
    const analysis = buildMarketAnalysis({
      domain: 'Networking',
      scenarioPrompt: 'An Instagram-first AI networking agent for founders and investors',
      finalDist: dist,
      interactions: [
        {
          content: 'LinkedIn already exists, Instagram API limits DMs, and investors hate spam.',
          decisionRationale: 'Platform dependency and trust risk',
        },
      ],
      frictionPoints: [],
      communities: [],
    });
    assert.equal(analysis.dimensions.length, 12);
    assert.ok(analysis.dimensions[0].dimension.includes('Cold-Start'));
    assert.ok(analysis.dimensions[8].dimension.includes('Instagram API'));
    assert.equal(analysis.businessModelComparison?.length, 4);
  });

  it('16. Audit flags hallucinated "converting skeptics" summary when positive mind changers == 0', () => {
    const dist = calculateSentimentMetrics([0.4, 0.4, -0.3]);
    const hallucinatedReport: IntelligenceReport = {
      simulationId: '00000000-0000-4000-8000-000000000001',
      title: 'Instagram AI Agent',
      domain: 'Networking',
      scenarioPrompt: 'Instagram AI networking agent',
      agentCount: 3,
      totalRounds: 2,
      completedRounds: 2,
      generatedAt: new Date().toISOString(),
      summary: {
        headline: 'Solidifying Consensus',
        executiveSummary: 'Targeted trust measures shifted opinion, converting skeptics and solidifying a supportive consensus.',
        primaryRecommendation: 'Proceed',
        confidenceScore: 0.7,
      },
      sentimentAnalytics: {
        initialDistribution: dist,
        finalDistribution: dist,
        overallSentimentShift: -0.1,
        convergenceTrend: 'POLARIZING',
        trajectories: [],
      },
      consensusMetrics: {
        initialConsensus: 0.69,
        finalConsensus: 0.46,
        consensusDelta: -0.23,
        polarizationIndex: 0.64,
        polarizationTrend: 'INCREASING',
        communities: [
          {
            communityId: 0,
            memberCount: 2,
            dominantArchetype: 'EARLY_ADOPTER',
            averageSentiment: 0.4,
            internalConsensus: 1.0,
            ideologicalStance: 'SUPPORTIVE',
          },
          {
            communityId: 2, // Missing ID 1!
            memberCount: 1,
            dominantArchetype: 'SKEPTIC',
            averageSentiment: -0.3,
            internalConsensus: 1.0,
            ideologicalStance: 'OPPOSED',
          },
        ],
      },
      opinionEvolution: {
        totalMindChangers: 0,
        mindChangers: [],
        persuasionResisters: [],
        mostInfluentialInteractions: [],
      },
      frictionPoints: [],
      influencers: { topPersuaders: [], bridgeAgents: [], communityLeaders: [] },
      opportunitiesAndRisks: [],
      strategicRecommendations: [],
      methodologyAndLimitations: {
        syntheticModelVersion: '1.4',
        populationModel: 'Test',
        limitations: [],
        uncertaintyStatement: 'Test',
      },
    };

    const audit = auditReportConsistency(hallucinatedReport, 3);
    assert.equal(audit.passed, false);
    assert.ok(audit.warnings.some((w) => w.includes('Cluster IDs have gaps')));
    assert.ok(audit.warnings.some((w) => w.includes('skeptics were converted')));
    assert.ok(audit.warnings.some((w) => w.includes('consensus solidified')));
  });
});
