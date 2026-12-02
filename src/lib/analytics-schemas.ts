import { z } from 'zod';

export const FrictionCategoryEnum = z.enum([
  'ECONOMIC_AND_COST',
  'REGULATORY_AND_LEGAL',
  'EQUITY_AND_ACCESSIBILITY',
  'OPERATIONAL_FEASIBILITY',
  'TRUST_AND_TRANSPARENCY',
]);
export type FrictionCategory = z.infer<typeof FrictionCategoryEnum>;

export const SentimentDistributionSchema = z.object({
  supportiveCount: z.number().int().nonnegative(),
  supportivePct: z.number().min(0).max(100),
  neutralCount: z.number().int().nonnegative(),
  neutralPct: z.number().min(0).max(100),
  opposedCount: z.number().int().nonnegative(),
  opposedPct: z.number().min(0).max(100),
  averageSentiment: z.number().min(-1).max(1),
  variance: z.number().nonnegative(),
  standardDeviation: z.number().nonnegative(),
  polarizationIndex: z.number().min(0).max(1), // 0 = unified, 1 = bimodal split
});
export type SentimentDistribution = z.infer<typeof SentimentDistributionSchema>;

export const SentimentTrajectorySchema = z.object({
  roundNumber: z.number().int().nonnegative(),
  averageSentiment: z.number().min(-1).max(1),
  standardDeviation: z.number().nonnegative(),
  supportivePct: z.number().min(0).max(100),
  neutralPct: z.number().min(0).max(100),
  opposedPct: z.number().min(0).max(100),
  consensusScore: z.number().min(0).max(1),
});
export type SentimentTrajectory = z.infer<typeof SentimentTrajectorySchema>;

export const PrecedingInteractionSchema = z.object({
  interactionId: z.string().uuid(),
  roundNumber: z.number().int().min(1),
  senderId: z.string().uuid(),
  senderName: z.string(),
  senderRole: z.string(),
  dialogueAct: z.string(),
  argumentSnippet: z.string(),
  sentimentShiftInduced: z.number(),
});
export type PrecedingInteraction = z.infer<typeof PrecedingInteractionSchema>;

export const OpinionShiftSchema = z.object({
  agentId: z.string().uuid(),
  agentName: z.string(),
  role: z.string(),
  archetype: z.string(),
  initialSentiment: z.number().min(-1).max(1),
  finalSentiment: z.number().min(-1).max(1),
  delta: z.number(),
  shiftedCategory: z.boolean(),
  fromStance: z.string(),
  toStance: z.string(),
  argumentsEncounteredCount: z.number().int().nonnegative().optional(),
  argumentsAcceptedCount: z.number().int().nonnegative().optional(),
  argumentsRejectedCount: z.number().int().nonnegative().optional(),
  changeExplanation: z.string().optional(),
  precedingInteractions: z.array(PrecedingInteractionSchema),
});
export type OpinionShift = z.infer<typeof OpinionShiftSchema>;

export const PersuasionResisterSchema = z.object({
  agentId: z.string().uuid(),
  agentName: z.string(),
  role: z.string(),
  archetype: z.string(),
  stubbornness: z.number().min(0).max(1),
  finalSentiment: z.number().min(-1).max(1),
  challengesFaced: z.number().int().nonnegative(),
  rationale: z.string(),
});
export type PersuasionResister = z.infer<typeof PersuasionResisterSchema>;

export const SampleQuoteSchema = z.object({
  agentName: z.string(),
  role: z.string(),
  quote: z.string(),
  roundNumber: z.number().int().min(1),
  interactionId: z.string().optional(),
  isMultiCategoryOverlap: z.boolean().optional(),
  alsoCitedInCategories: z.array(z.string()).optional(),
});
export type SampleQuote = z.infer<typeof SampleQuoteSchema>;

export const FrictionPointSchema = z.object({
  id: z.string(),
  category: FrictionCategoryEnum,
  topic: z.string(),
  title: z.string(),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  occurrencesCount: z.number().int().nonnegative(),
  independentOccurrencesCount: z.number().int().nonnegative().optional(),
  affectedAgentsCount: z.number().int().nonnegative(),
  sampleQuotes: z.array(SampleQuoteSchema),
});
export type FrictionPoint = z.infer<typeof FrictionPointSchema>;

export const InfluencerMetricSchema = z.object({
  agentId: z.string().uuid(),
  agentName: z.string(),
  role: z.string(),
  archetype: z.string(),
  communityId: z.number().int().optional(),
  networkCentrality: z.number().min(0).max(1),
  inDegree: z.number().int().nonnegative(),
  persuasiveImpactScore: z.number().nonnegative(), // Total shift induced in peers
  shiftsTriggeredCount: z.number().int().nonnegative(),
  isBridgeAgent: z.boolean(),
  topQuotedArgument: z.string().optional(),
});
export type InfluencerMetric = z.infer<typeof InfluencerMetricSchema>;

export const CommunityPolarizationSchema = z.object({
  communityId: z.number().int(),
  clusterType: z.enum(['NETWORK_COMMUNITY', 'OPINION_CLUSTER']).optional(),
  clusterName: z.string().optional(),
  memberCount: z.number().int().positive(),
  dominantArchetype: z.string(),
  averageSentiment: z.number().min(-1).max(1),
  internalConsensus: z.number().min(0).max(1),
  internalConsensusFormula: z.string().optional(),
  ideologicalStance: z.string(),
  sharedPriorities: z.array(z.string()).optional(),
  mainDisagreements: z.array(z.string()).optional(),
  interClusterRelationships: z.array(z.string()).optional(),
});
export type CommunityPolarization = z.infer<typeof CommunityPolarizationSchema>;

export const OpportunityOrRiskSchema = z.object({
  id: z.string(),
  type: z.enum(['OPPORTUNITY', 'RISK', 'UNEXPECTED_FINDING', 'BLIND_SPOT']),
  title: z.string(),
  description: z.string(),
  severityOrPotential: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  affectedAgentsCount: z.number().int().nonnegative().optional(),
  relevantProfiles: z.array(z.string()).optional(),
  sourceRounds: z.array(z.number().int().min(1)).optional(),
  suggestedResponse: z.string().optional(),
  impactedSegment: z.string(),
  supportingEvidence: z.array(z.string()),
});
export type OpportunityOrRisk = z.infer<typeof OpportunityOrRiskSchema>;

export const StrategicRecommendationSchema = z.object({
  id: z.string(),
  action: z.string(),
  rationale: z.string(),
  expectedImpact: z.string(),
  targetAudience: z.string(),
  addressesFrictionId: z.string().optional(),
  priority: z.enum(['HIGH', 'MEDIUM', 'LOW']),
});
export type StrategicRecommendation = z.infer<typeof StrategicRecommendationSchema>;

export const IntelligenceReportSchema = z.object({
  simulationId: z.string().uuid(),
  title: z.string(),
  domain: z.string(),
  scenarioPrompt: z.string(),
  agentCount: z.number().int().positive(),
  totalRounds: z.number().int().positive(),
  completedRounds: z.number().int().nonnegative(),
  generatedAt: z.string().datetime(),

  summary: z.object({
    headline: z.string(),
    executiveSummary: z.string(),
    primaryRecommendation: z.string(),
    confidenceScore: z.number().min(0).max(1),
    confidenceExplanation: z.string().optional(),
  }),

  sentimentAnalytics: z.object({
    initialDistribution: SentimentDistributionSchema,
    finalDistribution: SentimentDistributionSchema,
    overallSentimentShift: z.number(),
    convergenceTrend: z.enum(['CONVERGING', 'POLARIZING', 'STABLE']),
    trajectories: z.array(SentimentTrajectorySchema),
  }),

  consensusMetrics: z.object({
    initialConsensus: z.number().min(0).max(1),
    finalConsensus: z.number().min(0).max(1),
    consensusDelta: z.number(),
    polarizationIndex: z.number().min(0).max(1),
    polarizationTrend: z.enum(['INCREASING', 'DECREASING', 'STABLE']),
    clusterDynamicsNote: z.string().optional(),
    communities: z.array(CommunityPolarizationSchema),
  }),

  opinionEvolution: z.object({
    totalMindChangers: z.number().int().nonnegative(),
    unchangedCount: z.number().int().nonnegative().optional(),
    mindChangers: z.array(OpinionShiftSchema),
    withinStanceSentimentShifts: z.array(OpinionShiftSchema).optional(),
    persuasionResisters: z.array(PersuasionResisterSchema),
    mostInfluentialInteractions: z.array(PrecedingInteractionSchema),
  }),

  frictionPoints: z.array(FrictionPointSchema),

  influencers: z.object({
    topPersuaders: z.array(InfluencerMetricSchema),
    bridgeAgents: z.array(InfluencerMetricSchema),
    communityLeaders: z.array(InfluencerMetricSchema),
  }),

  opportunitiesAndRisks: z.array(OpportunityOrRiskSchema),
  strategicRecommendations: z.array(StrategicRecommendationSchema),

  metricDefinitions: z
    .array(
      z.object({
        metric: z.string(),
        value: z.string(),
        denominator: z.string(),
        scale: z.string(),
        formula: z.string(),
        insufficientEvidence: z.boolean(),
      })
    )
    .optional(),

  marketAnalysis: z
    .object({
      interestVsPurchaseIntent: z.string(),
      evidenceBreakdown: z
        .object({
          businessModelMentions: z.number().int().nonnegative(),
          purchaseIntentSignals: z.number().int().nonnegative(),
          willingnessToPaySignals: z.number().int().nonnegative(),
          actualPaymentCommitments: z.number().int().nonnegative(),
          note: z.string(),
        })
        .optional(),
      dimensions: z.array(
        z.object({
          dimension: z.string(),
          assessment: z.string(),
          evidenceCount: z.number().int().nonnegative(),
          status: z.enum(['EVIDENCE_SUPPORTED', 'MIXED', 'INSUFFICIENT_EVIDENCE']),
        })
      ),
      businessModelComparison: z
        .array(
          z.object({
            model: z.string(),
            viabilityAssessment: z.string(),
            preferredBySegments: z.array(z.string()),
            keyRisks: z.string(),
            evidenceCount: z.number().int().nonnegative(),
            mentionCount: z.number().int().nonnegative().optional(),
            purchaseIntentCount: z.number().int().nonnegative().optional(),
            willingnessToPayCount: z.number().int().nonnegative().optional(),
            paymentCommitmentsCount: z.number().int().nonnegative().optional(),
          })
        )
        .optional(),
    })
    .optional(),

  auditReport: z
    .object({
      passed: z.boolean(),
      checks: z.array(z.string()),
      warnings: z.array(z.string()),
    })
    .optional(),

  methodologyAndLimitations: z.object({
    syntheticModelVersion: z.string(),
    populationModel: z.string(),
    limitations: z.array(z.string()),
    uncertaintyStatement: z.string(),
  }),
});
export type IntelligenceReport = z.infer<typeof IntelligenceReportSchema>;

