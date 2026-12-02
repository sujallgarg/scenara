import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getAuthFromRequest } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/api-error';
import {
  encryptLlmConfig,
  getUserLlmConfig,
  normalizeBaseUrl,
  sanitizeLlmConfig,
  verifyCustomLlmConnection,
  type CustomLlmProvider,
} from '@/lib/user-llm';

const LlmUpdateSchema = z.object({
  action: z.enum(['verify_and_save', 'disable', 'reset']).default('verify_and_save'),
  provider: z.enum(['openai_compatible', 'anthropic', 'google_gemini']).optional(),
  baseUrl: z.string().optional(),
  apiKey: z.string().optional(),
  model: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  const config = await getUserLlmConfig(auth.userId);
  return apiSuccess({ config: sanitizeLlmConfig(config) });
}

export async function POST(req: NextRequest) {
  const auth = getAuthFromRequest(req);
  if (!auth) return apiError('Unauthorized', 401);

  try {
    const body = await req.json();
    const parsed = LlmUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(parsed.error.errors[0].message, 400);
    }

    const { action } = parsed.data;
    const existing = await getUserLlmConfig(auth.userId);

    if (action === 'reset') {
      await prisma.user.update({
        where: { id: auth.userId },
        data: { llmConfig: null },
      });
      return apiSuccess({ config: null, reset: true });
    }

    if (action === 'disable') {
      if (existing) {
        const disabled = { ...existing, enabled: false };
        await prisma.user.update({
          where: { id: auth.userId },
          data: { llmConfig: encryptLlmConfig(disabled) },
        });
        return apiSuccess({ config: sanitizeLlmConfig(disabled), disabled: true });
      }
      return apiSuccess({ config: null, disabled: true });
    }

    const provider: CustomLlmProvider = parsed.data.provider || existing?.provider || 'openai_compatible';
    const model = (parsed.data.model ?? existing?.model ?? '').trim();
    if (!model) {
      return apiError('Model name is required (e.g. gpt-4o-mini, claude-3-5-sonnet-latest, gemini-2.5-flash, llama3.1).', 400);
    }

    let normalizedUrl: string;
    try {
      normalizedUrl = normalizeBaseUrl(provider, parsed.data.baseUrl ?? existing?.baseUrl);
    } catch (urlErr) {
      return apiError(urlErr instanceof Error ? urlErr.message : 'Invalid Base URL', 400);
    }

    const submittedKey = (parsed.data.apiKey ?? '').trim();
    const resolvedKey = submittedKey || (existing?.provider === provider ? existing.apiKey : '');

    // Verify live connection before enabling
    const verification = await verifyCustomLlmConnection({
      provider,
      baseUrl: normalizedUrl,
      apiKey: resolvedKey,
      model,
    });

    if (!verification.valid) {
      return apiError(verification.error || 'Failed to verify connection to your LLM.', 400);
    }

    const nextConfig = {
      enabled: true,
      provider,
      baseUrl: normalizedUrl,
      apiKey: resolvedKey,
      model,
      verified: true,
      verifiedAt: new Date().toISOString(),
    };

    await prisma.user.update({
      where: { id: auth.userId },
      data: { llmConfig: encryptLlmConfig(nextConfig) },
    });

    return apiSuccess({
      valid: true,
      saved: true,
      latencyMs: verification.latencyMs,
      config: sanitizeLlmConfig(nextConfig),
    });
  } catch (err) {
    console.error('[settings/llm POST]', err);
    return apiError('Internal server error', 500);
  }
}
