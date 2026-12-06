import { AsyncLocalStorage } from 'node:async_hooks';
import { callCustomLlm, type UserLlmConfig } from './user-llm';

const userLlmStorage = new AsyncLocalStorage<UserLlmConfig | null>();

export function runWithUserLlm<T>(config: UserLlmConfig | null, fn: () => Promise<T>): Promise<T> {
  return userLlmStorage.run(config, fn);
}

export function getActiveUserLlm(): UserLlmConfig | null {
  const store = userLlmStorage.getStore();
  if (store && store.enabled && store.verified && store.model) {
    return store;
  }
  return null;
}

export interface GenerationConfig {
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
}

// Primary: Groq API (OpenAI-compatible endpoint)
// Automatic Backup: NVIDIA Nemotron API (when Groq credit/rate limit is reached or Groq is unavailable)
export const DEFAULT_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
export const FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL || 'openai/gpt-oss-20b';
export const NVIDIA_BACKUP_MODEL = process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b';

export const MODELS = {
  NETWORK_GENERATION: process.env.GROQ_MODEL_NETWORK || DEFAULT_MODEL,
  AGENT_INTERACTION: process.env.GROQ_MODEL_INTERACTION || DEFAULT_MODEL,
  ANALYSIS: process.env.GROQ_MODEL_ANALYSIS || DEFAULT_MODEL,
  FALLBACK: FALLBACK_MODEL,
} as const;

export function hasLlmApiKey(): boolean {
  if (getActiveUserLlm()) return true;
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const nvidiaKey = process.env.NVIDIA_API_KEY?.trim();
  return Boolean((groqKey && groqKey.length > 5) || (nvidiaKey && nvidiaKey.length > 5));
}

// Rate limit constants (override via GROQ_RPM / NVIDIA_RPM)
export const RATE_LIMITS = {
  RPM: Number(process.env.GROQ_RPM || process.env.NVIDIA_RPM) || 60,
  RPD: 14400,
  TPM: 1_000_000,
};

export const MODEL_QUOTAS = {
  'qwen/qwen3.8-27b': { rpm: 60, tpm: 1_000_000, rpdFreeTier: 14400 },
  'openai/gpt-oss-20b': { rpm: 30, tpm: 1_000_000, rpdFreeTier: 14400 },
  'openai/gpt-oss-120b': { rpm: 30, tpm: 1_000_000, rpdFreeTier: 14400 },
} as const;

export class GeminiQuotaExhaustedError extends Error {
  public readonly isQuotaExhausted = true;
  public readonly retryAfter?: string;
  constructor(message: string, retryAfter?: string) {
    super(message);
    this.name = 'GeminiQuotaExhaustedError';
    this.retryAfter = retryAfter;
  }
}

export function isQuotaExhaustedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    err instanceof GeminiQuotaExhaustedError ||
    msg.includes('exceeded your current quota') ||
    msg.includes('Quota exceeded') ||
    msg.includes('GenerateRequestsPerDay') ||
    msg.includes('quotaMetric') ||
    msg.includes('RESOURCE_EXHAUSTED')
  );
}

export function formatQuotaExhaustedError(err: unknown, modelName?: string): GeminiQuotaExhaustedError {
  const raw = err instanceof Error ? err.message : String(err);
  const retryMatch = raw.match(/Please retry in ([^\s.]+)/i);
  const retryAfter = retryMatch ? retryMatch[1] : undefined;
  const modelLabel = modelName ? ` for model "${modelName}"` : '';
  const retryNote = retryAfter ? ` Retry window resets in ~${retryAfter}.` : '';
  return new GeminiQuotaExhaustedError(
    `Gemini API quota exhausted${modelLabel}. Daily or per-minute free-tier request limit reached.${retryNote} Upgrade your Google AI Studio billing plan or use a higher-quota API key.`,
    retryAfter
  );
}

// Pricing rates per 1M tokens:
export const PRICING = {
  'qwen/qwen3.8-27b': { inputPerMillion: 0.10, outputPerMillion: 0.25 },
  'openai/gpt-oss-20b': { inputPerMillion: 0.075, outputPerMillion: 0.30 },
  'openai/gpt-oss-120b': { inputPerMillion: 0.15, outputPerMillion: 0.60 },
  'gemini-2.5-flash': { inputPerMillion: 0.30, outputPerMillion: 2.50 },
  'gemini-1.5-flash': { inputPerMillion: 0.075, outputPerMillion: 0.30 },
} as const;

export const COST_ESTIMATES = {
  TOKENS_PER_AGENT_GENERATION: 2000,       // ~2k tokens per batch of agents
  TOKENS_PER_INTERACTION: 1500,            // ~1.5k tokens per interaction (prompt + response)
  INTERACTIONS_PER_ROUND_PER_AGENT: 1,    // Each agent gets 1 interaction per round

  estimateSimulationCost(agentCount: number, rounds: number, model: keyof typeof PRICING = 'qwen/qwen3.8-27b'): {
    model: string;
    estimatedApiCalls: number;
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    estimatedCostUSD: number;
    timeEstimateMinutes: number;
  } {
    // Network generation: ~ceil(agentCount / 10) + 1 calls
    const networkGenCalls = Math.ceil(agentCount / 10) + 1;
    // Per round: each agent participates in ~1 interaction
    const totalInteractionCalls = agentCount * rounds;
    const totalApiCalls = networkGenCalls + totalInteractionCalls;

    // Tokens: structured generation + interaction prompts
    const networkInputTokens = networkGenCalls * 3000;
    const networkOutputTokens = networkGenCalls * 2000;
    const interactionInputTokens = totalInteractionCalls * 800;
    const interactionOutputTokens = totalInteractionCalls * 400;

    const totalInputTokens = networkInputTokens + interactionInputTokens;
    const totalOutputTokens = networkOutputTokens + interactionOutputTokens;

    const rates = PRICING[model] || PRICING['qwen/qwen3.8-27b'];
    const inputCost = (totalInputTokens / 1_000_000) * rates.inputPerMillion;
    const outputCost = (totalOutputTokens / 1_000_000) * rates.outputPerMillion;
    const totalCostUSD = inputCost + outputCost;

    // Estimated duration: ~2 seconds per call
    const timeEstimateMinutes = (totalApiCalls * 2) / 60;

    return {
      model,
      estimatedApiCalls: totalApiCalls,
      estimatedInputTokens: totalInputTokens,
      estimatedOutputTokens: totalOutputTokens,
      estimatedCostUSD: Math.round(totalCostUSD * 10000) / 10000,
      timeEstimateMinutes: Math.round(timeEstimateMinutes * 10) / 10,
    };
  }
};

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const NVIDIA_API_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const SCENARA_SYSTEM_PROMPT =
  'You are Scenara, an unbiased multi-agent simulation and intelligence engine. Never exhibit sycophancy or default optimism. Faithfully represent negative, skeptical, neutral, and positive perspectives according to each persona and observed evidence.';

// When Groq hits rate/credit/quota limits, shift traffic directly to NVIDIA for 60s so simulations never stall.
let groqCooldownUntil = 0;

function isGroqQuotaOrLimitError(status: number, message: string): boolean {
  if (status === 429 || status === 402 || status === 403) return true;
  const lower = message.toLowerCase();
  return (
    lower.includes('rate_limit') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('credit') ||
    lower.includes('insufficient') ||
    lower.includes('limit reached') ||
    lower.includes('tokens per minute') ||
    lower.includes('requests per day')
  );
}

async function callGroqApi(
  apiKey: string,
  resolvedModel: string,
  prompt: string,
  config?: GenerationConfig
): Promise<string> {
  const body: Record<string, unknown> = {
    model: resolvedModel,
    messages: [
      { role: 'system', content: SCENARA_SYSTEM_PROMPT },
      { role: 'user', content: prompt },
    ],
  };
  if (config?.temperature !== undefined) body.temperature = config.temperature;
  if (config?.topP !== undefined) body.top_p = config.topP;
  if (config?.maxOutputTokens !== undefined) body.max_tokens = config.maxOutputTokens;
  if (resolvedModel.includes('gpt-oss')) {
    body.reasoning_effort = 'low';
  }
  if (config?.responseMimeType === 'application/json' && !resolvedModel.includes('gpt-oss')) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    if (isGroqQuotaOrLimitError(res.status, errText)) {
      groqCooldownUntil = Date.now() + 60_000;
    }
    throw new Error(`[Groq API Error ${res.status}] ${errText}`);
  }

  const data = await res.json();
  const rawContent = data?.choices?.[0]?.message?.content ?? '';
  return rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

async function callNvidiaApi(
  apiKey: string,
  prompt: string,
  config?: GenerationConfig
): Promise<string> {
  const isJsonMode = config?.responseMimeType === 'application/json';
  const body: Record<string, unknown> = {
    model: NVIDIA_BACKUP_MODEL,
    messages: [
      { role: 'system', content: SCENARA_SYSTEM_PROMPT },
      { role: 'user', content: prompt },
    ],
    temperature: config?.temperature ?? 1,
    top_p: config?.topP ?? 0.95,
    max_completion_tokens: isJsonMode
      ? (config?.maxOutputTokens ?? 4096)
      : Math.max(config?.maxOutputTokens ?? 16384, 2048),
    chat_template_kwargs: {
      enable_thinking: !isJsonMode && process.env.NVIDIA_ENABLE_THINKING === 'true',
    },
  };
  if (isJsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(NVIDIA_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`[NVIDIA API Error ${res.status}] ${errText}`);
  }

  const data = await res.json();
  const rawContent = data?.choices?.[0]?.message?.content ?? '';
  return rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export interface LlmModelAdapter {
  generateContent(prompt: string): Promise<{ response: { text: () => string } }>;
}

export function getModel(modelName: string = MODELS.NETWORK_GENERATION, config?: GenerationConfig): LlmModelAdapter {
  const activeUserLlm = getActiveUserLlm();
  if (activeUserLlm) {
    return {
      async generateContent(prompt: string) {
        const content = await callCustomLlm(activeUserLlm, prompt, {
          temperature: config?.temperature,
          topP: config?.topP,
          maxOutputTokens: config?.maxOutputTokens,
          responseMimeType: config?.responseMimeType,
        });
        return {
          response: {
            text: () => content,
          },
        };
      },
    };
  }

  const resolvedModel = modelName.startsWith('gemini-') ? FALLBACK_MODEL : modelName;

  return {
    async generateContent(prompt: string) {
      const groqKey = process.env.GROQ_API_KEY?.trim();
      const nvidiaKey = process.env.NVIDIA_API_KEY?.trim();

      if (!groqKey && !nvidiaKey) {
        throw new Error('GROQ_API_KEY or NVIDIA_API_KEY environment variable is required');
      }

      // If Groq is configured and not in quota/rate-limit cooldown, try Groq first
      if (groqKey && Date.now() >= groqCooldownUntil) {
        try {
          const content = await callGroqApi(groqKey, resolvedModel, prompt, config);
          if (content) {
            return { response: { text: () => content } };
          }
          throw new Error('[Groq API Error] Empty response');
        } catch (groqErr) {
          if (!nvidiaKey) {
            throw groqErr;
          }
          console.warn(
            `[llm-failover] Groq unavailable (${(groqErr as Error).message}). Automatically switching to NVIDIA Nemotron (${NVIDIA_BACKUP_MODEL}).`
          );
        }
      }

      if (!nvidiaKey) {
        throw new Error('Groq is temporarily rate-limited and NVIDIA_API_KEY backup is not configured');
      }

      const backupContent = await callNvidiaApi(nvidiaKey, prompt, config);
      return {
        response: {
          text: () => backupContent,
        },
      };
    },
  };
}

/**
 * Validates that the primary Groq API (or NVIDIA Nemotron backup) is accessible.
 */
export async function validateGeminiConnection(): Promise<{
  valid: boolean;
  error?: string;
  model?: string;
  fallbackAvailable?: boolean;
}> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const nvidiaKey = process.env.NVIDIA_API_KEY?.trim();
  if (!groqKey && !nvidiaKey) {
    return {
      valid: false,
      error: 'Neither GROQ_API_KEY nor NVIDIA_API_KEY is set. Add at least one to .env or .env.local',
      model: MODELS.NETWORK_GENERATION,
    };
  }

  try {
    const model = getModel(MODELS.NETWORK_GENERATION, { maxOutputTokens: 2048 });
    const result = await model.generateContent('ping');
    const text = result.response.text().trim();
    if (text.length > 0) {
      return {
        valid: true,
        model: groqKey && Date.now() >= groqCooldownUntil ? MODELS.NETWORK_GENERATION : NVIDIA_BACKUP_MODEL,
      };
    }
  } catch (err) {
    const primaryError = err instanceof Error ? err.message : String(err);

    if (groqKey && (primaryError.includes('404') || primaryError.includes('not found') || primaryError.includes('decommissioned'))) {
      try {
        const fallback = getModel(FALLBACK_MODEL, { maxOutputTokens: 2048 });
        const fallbackRes = await fallback.generateContent('ping');
        if (fallbackRes.response.text().trim().length > 0) {
          return {
            valid: true,
            model: FALLBACK_MODEL,
            fallbackAvailable: true,
            error: `Primary model ${MODELS.NETWORK_GENERATION} unavailable (${primaryError}). Falling back to ${FALLBACK_MODEL}.`,
          };
        }
      } catch {
        return {
          valid: false,
          error: `Primary (${MODELS.NETWORK_GENERATION}) and fallback (${FALLBACK_MODEL}) failed: ${primaryError}`,
        };
      }
    }

    return { valid: false, error: `LLM API error: ${primaryError}`, model: MODELS.NETWORK_GENERATION };
  }

  return { valid: false, error: 'Unexpected empty response from LLM API' };
}

/**
 * Rate limiter: sliding-window throttle for controlling API call rate.
 */
export class RateLimiter {
  private calls: number[] = [];
  private lastCallTime: number = 0;
  private readonly minSpacingMs: number;
  private readonly maxCallsPerMinute: number;
  private readonly distributed: boolean;
  private lock: Promise<void> = Promise.resolve();

  constructor(
    maxCallsPerMinute: number = RATE_LIMITS.RPM,
    minSpacingMs: number = 0,
    distributed: boolean = false
  ) {
    this.maxCallsPerMinute = maxCallsPerMinute;
    this.minSpacingMs = minSpacingMs;
    this.distributed = distributed;
  }

  private async acquireDistributedSlot(): Promise<boolean> {
    if (!this.distributed || process.env.NODE_ENV === 'test') return false;
    try {
      const { prisma } = await import('./prisma');
      while (true) {
        const waitMs = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(948271)`;
          const now = Date.now();
          const windowStart = new Date(now - 60_000);
          await tx.apiRateLimit.deleteMany({
            where: { provider: 'gemini', createdAt: { lt: windowStart } },
          });
          const recent = await tx.apiRateLimit.findMany({
            where: { provider: 'gemini', createdAt: { gte: windowStart } },
            orderBy: { createdAt: 'asc' },
            select: { createdAt: true },
          });

          if (recent.length >= this.maxCallsPerMinute) {
            return Math.max(150, 60_000 - (now - recent[0].createdAt.getTime()) + 150);
          }
          if (this.minSpacingMs > 0 && recent.length > 0) {
            const latestMs = recent[recent.length - 1].createdAt.getTime();
            const elapsed = now - latestMs;
            if (elapsed < this.minSpacingMs) {
              return this.minSpacingMs - elapsed;
            }
          }

          await tx.apiRateLimit.create({
            data: { provider: 'gemini', model: DEFAULT_MODEL },
          });
          return 0;
        });

        if (waitMs <= 0) return true;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    } catch {
      return false;
    }
  }

  async throttle(): Promise<void> {
    if (await this.acquireDistributedSlot()) {
      return;
    }

    let release: () => void;
    const nextLock = new Promise<void>((res) => { release = res; });
    const prevLock = this.lock;
    this.lock = nextLock;

    await prevLock;
    try {
      const now = Date.now();
      const elapsedSinceLast = now - this.lastCallTime;
      if (this.lastCallTime > 0 && elapsedSinceLast < this.minSpacingMs) {
        await new Promise((resolve) => setTimeout(resolve, this.minSpacingMs - elapsedSinceLast));
      }

      const postSpacingNow = Date.now();
      this.calls = this.calls.filter((t) => postSpacingNow - t < 60_000);

      if (this.calls.length >= this.maxCallsPerMinute) {
        const oldest = this.calls[0];
        const waitMs = 60_000 - (postSpacingNow - oldest) + 150;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        this.calls = this.calls.filter((t) => Date.now() - t < 60_000);
      }

      this.lastCallTime = Date.now();
      this.calls.push(this.lastCallTime);
    } finally {
      release!();
    }
  }
}

/**
 * Retry wrapper for Gemini API calls with exponential backoff and model fallback on 404.
 * Immediately aborts without retrying when daily/project quota is exhausted.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  baseDelayMs: number = 1000,
  timeoutMs: number = 45000
): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        fn(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Gemini request timeout after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (isQuotaExhaustedError(lastError)) {
        throw new GeminiQuotaExhaustedError(
          `Gemini API quota exhausted: ${lastError.message}. Check your Google AI Studio plan/billing or wait for the daily quota reset.`
        );
      }
      const isRetryable =
        lastError instanceof SyntaxError ||
        lastError.name === 'ZodError' ||
        lastError.message.includes('503') ||
        lastError.message.includes('429') ||
        lastError.message.includes('UNAVAILABLE') ||
        lastError.message.includes('timeout') ||
        lastError.message.includes('rate limit') ||
        lastError.message.includes('Expected ');
      if (!isRetryable) throw lastError;
      const retrySecMatch = lastError.message.match(/Please try again in ([0-9.]+)s/i);
      const retryMsMatch = lastError.message.match(/Please try again in ([0-9.]+)ms/i);
      let delay = baseDelayMs * Math.pow(2, attempt);
      if (retryMsMatch) {
        delay = Math.max(delay, Math.ceil(parseFloat(retryMsMatch[1])) + 200);
      } else if (retrySecMatch) {
        delay = Math.max(delay, Math.ceil(parseFloat(retrySecMatch[1]) * 1000) + 250);
      }
      delay = Math.min(delay, 25000);
      console.log(`[llm] Retry ${attempt + 1}/${maxRetries} after ${delay}ms: ${lastError.message}`);
      await new Promise(resolve => setTimeout(resolve, delay));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastError!;
}
