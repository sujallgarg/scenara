import { z } from 'zod';

export const RegisterSchema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(1, 'Name is required').max(100),
});

export const LoginSchema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(1, 'Password is required'),
});

export const SimulationStep1Schema = z.object({
  scenarioPrompt: z
    .string()
    .trim()
    .min(10, 'Scenario description must be at least 10 characters.')
    .max(2000, 'Scenario description must be at most 2,000 characters.'),
  additionalDetails: z
    .string()
    .trim()
    .max(5000, 'More details must be at most 5,000 characters.')
    .optional()
    .default(''),
  simulationType: z.enum(['product', 'policy', 'startup', 'pricing'], {
    errorMap: () => ({ message: 'Please select a simulation type.' }),
  }),
});

export const SimulationStep2Schema = z.object({
  domain: z
    .string()
    .trim()
    .min(2, 'Domain & Vertical is required (at least 2 characters).')
    .max(500, 'Domain & Vertical must be at most 500 characters.'),
  audienceDescription: z
    .string()
    .trim()
    .min(10, 'Target Audience & Context is required (at least 10 characters).')
    .max(3000, 'Target Audience & Context must be at most 3,000 characters.'),
});

export const SimulationStep3Schema = z.object({
  agentCount: z
    .number()
    .int('Agent count must be a whole number.')
    .min(10, 'Minimum 10 agents required.')
    .max(100, 'Maximum 100 agents allowed.'),
  totalRounds: z
    .number()
    .int('Rounds must be a whole number.')
    .min(1, 'Minimum 1 round required.')
    .max(3, 'Maximum 3 rounds allowed.'),
});

export const SimulationFormSchema = SimulationStep1Schema
  .merge(SimulationStep2Schema)
  .merge(SimulationStep3Schema);

export const SimulationCreateSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(300),
  scenarioPrompt: z
    .string()
    .trim()
    .min(10, 'Scenario must be at least 10 characters')
    .max(15000, 'Scenario prompt must be at most 15,000 characters'),
  domain: z
    .string()
    .trim()
    .min(2, 'Domain is required (at least 2 characters)')
    .max(500, 'Domain must be at most 500 characters'),
  audienceDescription: z
    .string()
    .trim()
    .min(10, 'Audience description must be at least 10 characters')
    .max(3000, 'Audience description must be at most 3,000 characters')
    .optional(),
  additionalDetails: z
    .string()
    .trim()
    .max(5000, 'More details must be at most 5,000 characters')
    .optional(),
  agentCount: z.number().int().min(10, 'Minimum 10 agents required').max(100, 'Maximum 100 agents allowed').default(15),
  totalRounds: z.number().int().min(1, 'Minimum 1 round required').max(3, 'Maximum 3 rounds allowed').default(2),
  parameters: z.object({
    volatility: z.number().min(0.1).max(1.0).default(0.35),
    clusteringCoefficient: z.number().min(0.1).max(1.0).default(0.6),
    polarizationThreshold: z.number().min(0.1).max(1.0).default(0.5),
  }).default({}),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type SimulationCreateInput = z.infer<typeof SimulationCreateSchema>;
