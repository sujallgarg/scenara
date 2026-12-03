import { z } from 'zod';

export const DialogueActEnum = z.enum([
  'AGREEMENT',
  'DISAGREEMENT',
  'QUESTIONING',
  'DEBATE',
  'EVIDENCE_SHARING',
  'PUBLIC_BROADCAST',
  'INTERNAL_DELIBERATION',
]);
export type DialogueAct = z.infer<typeof DialogueActEnum>;

export const StanceEnum = z.enum([
  'SUPPORTIVE',
  'LEANING_SUPPORTIVE',
  'NEUTRAL',
  'LEANING_OPPOSED',
  'OPPOSED',
]);
export type Stance = z.infer<typeof StanceEnum>;

export const AgentResponseSchema = z.object({
  message: z.string().min(5).max(3000),
  stance: StanceEnum,
  sentiment: z.number().min(-1.0).max(1.0),
  supportingArgument: z.string().min(5).max(1500),
  evidenceOrObjection: z.string().min(5).max(1500),
  targetAgentId: z.string().uuid().nullish().transform((v) => v ?? undefined),
  decisionRationale: z.string().min(5).max(1000), // Concise explanation; never CoT!
  opinionShifted: z.boolean().default(false),
});
export type AgentResponse = z.infer<typeof AgentResponseSchema>;

export const ScheduledInteractionSchema = z.object({
  id: z.string().optional(),
  dialogueAct: DialogueActEnum,
  interactionType: z.enum(['DYADIC_CONVERSATION', 'PUBLIC_BROADCAST', 'INTERNAL_DELIBERATION']),
  senderId: z.string().uuid(),
  recipientId: z.string().uuid().optional(),
  topic: z.string().min(1).max(100),
  relationshipWeight: z.number().min(0).max(1).optional(),
  trustScore: z.number().min(0).max(1).optional(),
  influenceStrength: z.number().min(0).max(1).optional(),
  ideologicalSimilarity: z.number().min(-1).max(1).optional(),
  previousArgument: z.string().max(500).optional(),
});
export type ScheduledInteraction = z.infer<typeof ScheduledInteractionSchema>;

export const RoundAnalyticsSchema = z.object({
  roundNumber: z.number().int().min(1),
  participatingAgentsCount: z.number().int().nonnegative(),
  interactionsCount: z.number().int().nonnegative(),
  averageSentiment: z.number().min(-1).max(1),
  sentimentStdDev: z.number().nonnegative(),
  supportivePercentage: z.number().min(0).max(100),
  neutralPercentage: z.number().min(0).max(100),
  opposedPercentage: z.number().min(0).max(100),
  consensusIndex: z.number().min(0).max(1),
  frictionPoints: z.array(
    z.object({
      topic: z.string(),
      disputeCount: z.number().int().nonnegative(),
      opposingStances: z.array(z.string()),
    })
  ),
});
export type RoundAnalytics = z.infer<typeof RoundAnalyticsSchema>;

export const SimulationExecutionConfigSchema = z.object({
  simulationId: z.string().uuid(),
  maxRounds: z.number().int().min(1).max(20).optional(),
  targetInteractionsPerRound: z.number().int().min(1).optional(),
  concurrencyLimit: z.number().int().min(1).max(25).default(5),
  seed: z.number().int().optional(),
  dryRun: z.boolean().default(false), // Deterministic semantic response mode for test isolation
});
export type SimulationExecutionConfig = z.input<typeof SimulationExecutionConfigSchema>;
export type ParsedSimulationExecutionConfig = z.infer<typeof SimulationExecutionConfigSchema>;

export interface SimulationCostTracker {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalApiCalls: number;
  totalCostUSD: number;
}
