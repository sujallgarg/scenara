import { z } from 'zod';

export const AgentDemographicsSchema = z.object({
  age: z.number().int().min(18).max(95),
  location: z.string().min(2).max(100),
  education: z.string().min(2).max(100),
  occupation: z.string().min(2).max(100),
  incomeBracket: z.string().min(2).max(100),
});

export const AgentPsychometricsSchema = z.object({
  openness: z.number().min(0.0).max(1.0),
  conscientiousness: z.number().min(0.0).max(1.0),
  extraversion: z.number().min(0.0).max(1.0),
  agreeableness: z.number().min(0.0).max(1.0),
  neuroticism: z.number().min(0.0).max(1.0),
  riskTolerance: z.number().min(0.0).max(1.0),
});

export const ArchetypeEnum = z.enum([
  'EARLY_ADOPTER',
  'SKEPTIC',
  'PRAGMATIST',
  'CONSERVATIVE',
  'INNOVATOR',
  'REGULATOR',
  'DOMAIN_EXPERT',
  'VALUE_OPTIMIZER',
  'RISK_AVOIDANT',
  'COMMUNITY_LEADER',
]);

export const AgentSchema = z.object({
  name: z.string().min(2).max(100),
  avatarSeed: z.string().min(1).max(50),
  role: z.string().min(2).max(120),
  archetype: z.string().min(2).max(50),
  demographics: AgentDemographicsSchema,
  psychometrics: AgentPsychometricsSchema,
  beliefs: z.array(z.string().min(3).max(250)).min(1).max(8),
  motivations: z.array(z.string().min(3).max(200)).min(1).max(6),
  goals: z.array(z.string().min(3).max(200)).min(1).max(6),
  baselineSentiment: z.number().min(-1.0).max(1.0),
  currentSentiment: z.number().min(-1.0).max(1.0),
  currentStance: z.string().min(5).max(300),
  stubbornness: z.number().min(0.0).max(1.0),
  influenceScore: z.number().min(0.0).max(1.0),
});

export const AgentBatchSchema = z.object({
  agents: z.array(AgentSchema).min(1),
});

export type ValidatedAgent = z.infer<typeof AgentSchema>;
export type ValidatedAgentBatch = z.infer<typeof AgentBatchSchema>;

