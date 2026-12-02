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

export const SimulationCreateSchema = z.object({
  title: z.string().min(1).max(300),
  scenarioPrompt: z.string().min(10, 'Scenario must be at least 10 characters').max(15000, 'Scenario prompt must be at most 15,000 characters'),
  domain: z.string().min(1, 'Domain is required').max(500, 'Domain must be at most 500 characters'),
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
