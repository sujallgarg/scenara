import { z } from 'zod';

export const MemoryCategoryEnum = z.enum([
  'EPISODIC',    // Past interactions and chronological events
  'SOCIAL',      // Personal relationship impressions, trust updates, counterpart evaluations
  'BELIEF',      // Explicit ideological stances, convictions, and opinion changes
  'EXPERIENCE',  // Concrete evidence, arguments, statistics, or lessons learned
  'EVENT',       // Macro simulation events, God-mode injections, round conclusions
]);

export const MemoryTypeEnum = z.enum([
  'INTERACTION',
  'OBSERVATION',
  'REFLECTION',
]);

export const MemoryExtractionSchema = z.object({
  content: z.string().min(5).max(350), // Concise 1-2 sentence memory summary
  category: MemoryCategoryEnum,
  memoryType: MemoryTypeEnum.default('INTERACTION'),
  salience: z.number().min(0.0).max(1.0), // Importance score
  emotionalValence: z.number().min(-1.0).max(1.0).default(0.0), // Negative to positive feeling
  sentimentShift: z.number().min(-1.0).max(1.0).default(0.0), // Shift in opinion triggered
  topic: z.string().min(2).max(100).default('general'),
  counterpartAgentId: z.string().uuid().optional().nullable(),
  isPreserved: z.boolean().default(false), // True for core milestone memories
});

export const MemoryExtractionBatchSchema = z.object({
  memories: z.array(MemoryExtractionSchema).min(1).max(5),
});

export const MemoryRetrievalQuerySchema = z.object({
  agentId: z.string().uuid(),
  simulationId: z.string().uuid(),
  currentRound: z.number().int().min(0),
  contextQuery: z.string().max(500).optional(),
  topic: z.string().max(100).optional(),
  counterpartAgentId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(50).default(6),
  minSalience: z.number().min(0.0).max(1.0).default(0.15),
  categories: z.array(MemoryCategoryEnum).optional(),
});

export type MemoryCategory = z.infer<typeof MemoryCategoryEnum>;
export type MemoryType = z.infer<typeof MemoryTypeEnum>;
export type MemoryExtraction = z.infer<typeof MemoryExtractionSchema>;
export type MemoryRetrievalQuery = z.input<typeof MemoryRetrievalQuerySchema>;
export type MemoryRetrievalParams = z.infer<typeof MemoryRetrievalQuerySchema>;
