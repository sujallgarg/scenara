import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  encryptLlmConfig,
  decryptLlmConfig,
  sanitizeLlmConfig,
  normalizeBaseUrl,
  type UserLlmConfig,
} from './user-llm';
import { runWithUserLlm, getActiveUserLlm, hasLlmApiKey } from './gemini';

describe('BYO-LLM encryption and context routing', () => {
  it('encrypts, decrypts, and sanitizes user LLM config', () => {
    const config: UserLlmConfig = {
      enabled: true,
      provider: 'openai_compatible',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-test-secret-1234567890',
      model: 'gpt-4o-mini',
      verified: true,
      verifiedAt: '2026-11-30T00:00:00.000Z',
    };

    const encrypted = encryptLlmConfig(config);
    assert.ok(!encrypted.includes('sk-test-secret'));

    const decrypted = decryptLlmConfig(encrypted);
    assert.deepEqual(decrypted, config);

    const sanitized = sanitizeLlmConfig(decrypted);
    assert.equal(sanitized?.hasApiKey, true);
    assert.equal(sanitized?.apiKeyPreview, 'sk-t••••7890');
    assert.equal((sanitized as any).apiKey, undefined);
  });

  it('normalizes provider base URLs safely and blocks SSRF targets', () => {
    assert.equal(normalizeBaseUrl('openai_compatible', ''), 'https://api.openai.com/v1');
    assert.equal(normalizeBaseUrl('anthropic', ''), 'https://api.anthropic.com');
    assert.equal(normalizeBaseUrl('google_gemini', ''), 'https://generativelanguage.googleapis.com');
    assert.equal(normalizeBaseUrl('openai_compatible', 'http://localhost:11434/v1/'), 'http://localhost:11434/v1');
    assert.throws(() => normalizeBaseUrl('openai_compatible', 'http://169.254.169.254/latest/meta-data'));
    assert.throws(() => normalizeBaseUrl('openai_compatible', 'http://10.0.0.1/v1'));
    assert.throws(() => normalizeBaseUrl('openai_compatible', 'ftp://example.com'));
  });

  it('routes getActiveUserLlm and hasLlmApiKey inside runWithUserLlm', async () => {
    const config: UserLlmConfig = {
      enabled: true,
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant-test',
      model: 'claude-3-5-sonnet-latest',
      verified: true,
    };

    assert.equal(getActiveUserLlm(), null);

    await runWithUserLlm(config, async () => {
      assert.equal(getActiveUserLlm()?.model, 'claude-3-5-sonnet-latest');
      assert.equal(hasLlmApiKey(), true);
    });

    assert.equal(getActiveUserLlm(), null);
  });
});
