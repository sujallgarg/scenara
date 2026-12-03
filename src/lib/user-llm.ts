import crypto from 'node:crypto';
import { prisma } from './prisma';

export type CustomLlmProvider = 'openai_compatible' | 'anthropic' | 'google_gemini';

export interface UserLlmConfig {
  enabled: boolean;
  provider: CustomLlmProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  verified: boolean;
  verifiedAt?: string;
}

export interface SanitizedUserLlmConfig {
  enabled: boolean;
  provider: CustomLlmProvider;
  baseUrl: string;
  model: string;
  verified: boolean;
  verifiedAt?: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
}

function getEncryptionKey(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET environment variable is required in production.');
    }
    return crypto.createHash('sha256').update('fallback-dev-secret').digest();
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptLlmConfig(config: UserLlmConfig): string {
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(config);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptLlmConfig(payload: string | null | undefined): UserLlmConfig | null {
  if (!payload) return null;
  try {
    const parts = payload.split(':');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted) as UserLlmConfig;
  } catch {
    return null;
  }
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function sanitizeLlmConfig(config: UserLlmConfig | null): SanitizedUserLlmConfig | null {
  if (!config) return null;
  return {
    enabled: config.enabled,
    provider: config.provider,
    baseUrl: config.baseUrl,
    model: config.model,
    verified: config.verified,
    verifiedAt: config.verifiedAt,
    hasApiKey: Boolean(config.apiKey && config.apiKey.trim().length > 0),
    apiKeyPreview: maskApiKey(config.apiKey || ''),
  };
}

export async function getUserLlmConfig(userId: string): Promise<UserLlmConfig | null> {
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { llmConfig: true },
  });
  return decryptLlmConfig(user?.llmConfig);
}

export function normalizeBaseUrl(provider: CustomLlmProvider, baseUrl?: string): string {
  const trimmed = (baseUrl || '').trim().replace(/\/+$/, '');
  if (trimmed) {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Base URL must use http:// or https://');
    }
    const host = parsed.hostname.toLowerCase();
    // Block cloud metadata and private/internal network SSRF targets
    const isPrivateOrMetadata =
      host === 'metadata.google.internal' ||
      host.endsWith('.internal') ||
      /^169\.254\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^0\./.test(host);
    const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
    if (isPrivateOrMetadata || (process.env.NODE_ENV === 'production' && isLoopback)) {
      throw new Error('Base URL cannot target private, loopback, or internal metadata addresses.');
    }
    return trimmed;
  }
  if (provider === 'anthropic') return 'https://api.anthropic.com';
  if (provider === 'google_gemini') return 'https://generativelanguage.googleapis.com';
  return 'https://api.openai.com/v1';
}

/**
 * Calls any configured LLM provider (OpenAI-compatible, Anthropic, or Google Gemini)
 * and returns the generated text.
 */
export async function callCustomLlm(
  config: Pick<UserLlmConfig, 'provider' | 'baseUrl' | 'apiKey' | 'model'>,
  prompt: string,
  options?: {
    temperature?: number;
    topP?: number;
    maxOutputTokens?: number;
    responseMimeType?: string;
  }
): Promise<string> {
  const baseUrl = normalizeBaseUrl(config.provider, config.baseUrl);
  const model = config.model.trim();
  const apiKey = (config.apiKey || '').trim();

  if (!model) {
    throw new Error('Model name is required.');
  }

  if (config.provider === 'anthropic') {
    if (!apiKey) throw new Error('Anthropic API key is required.');
    const endpoint = baseUrl.endsWith('/v1') ? `${baseUrl}/messages` : `${baseUrl}/v1/messages`;
    const body: Record<string, unknown> = {
      model,
      max_tokens: options?.maxOutputTokens ?? 2048,
      messages: [{ role: 'user', content: prompt }],
    };
    if (options?.temperature !== undefined) body.temperature = options.temperature;
    if (options?.topP !== undefined) body.top_p = options.topP;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`[Anthropic API Error ${res.status}] ${errText}`);
    }

    const data = await res.json();
    const blocks = Array.isArray(data?.content) ? data.content : [];
    const text = blocks
      .filter((b: any) => b?.type === 'text' && typeof b?.text === 'string')
      .map((b: any) => b.text)
      .join('\n')
      .trim();
    return text;
  }

  if (config.provider === 'google_gemini') {
    if (!apiKey) throw new Error('Google Gemini API key is required.');
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const generationConfig: Record<string, unknown> = {};
    if (options?.temperature !== undefined) generationConfig.temperature = options.temperature;
    if (options?.topP !== undefined) generationConfig.topP = options.topP;
    if (options?.maxOutputTokens !== undefined) generationConfig.maxOutputTokens = options.maxOutputTokens;
    if (options?.responseMimeType) generationConfig.responseMimeType = options.responseMimeType;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`[Gemini API Error ${res.status}] ${errText}`);
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(parts)
      ? parts.map((p: any) => p?.text || '').join('').trim()
      : '';
    return text;
  }

  // OpenAI & any OpenAI-compatible provider (OpenRouter, Groq, Together, DeepSeek, Ollama, LM Studio, etc.)
  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const body: Record<string, unknown> = {
    model,
    messages: [{ role: 'user', content: prompt }],
  };
  if (options?.temperature !== undefined) body.temperature = options.temperature;
  if (options?.topP !== undefined) body.top_p = options.topP;
  if (options?.maxOutputTokens !== undefined) body.max_tokens = options.maxOutputTokens;
  if (options?.responseMimeType === 'application/json' && !model.includes('gpt-oss')) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`[LLM API Error ${res.status}] ${errText}`);
  }

  const data = await res.json();
  const rawContent = data?.choices?.[0]?.message?.content ?? '';
  return String(rawContent).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

/**
 * Verifies that the user's custom LLM responds to a live completion request.
 */
export async function verifyCustomLlmConnection(
  config: Pick<UserLlmConfig, 'provider' | 'baseUrl' | 'apiKey' | 'model'>
): Promise<{ valid: boolean; model: string; latencyMs?: number; error?: string }> {
  const start = Date.now();
  try {
    const text = await callCustomLlm(config, 'Reply with the word OK.', {
      maxOutputTokens: 32,
      temperature: 0,
    });
    if (!text || text.trim().length === 0) {
      return {
        valid: false,
        model: config.model,
        error: 'LLM returned an empty response.',
      };
    }
    return {
      valid: true,
      model: config.model,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      valid: false,
      model: config.model,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
