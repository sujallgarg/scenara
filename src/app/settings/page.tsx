'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  User,
  Key,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Cpu,
} from 'lucide-react';
import Header from '@/components/Header';
import { useAppStore } from '@/lib/store';
import { apiFetch } from '@/lib/api-client';

type CustomLlmProvider = 'openai_compatible' | 'anthropic' | 'google_gemini';

interface SanitizedLlmConfig {
  enabled: boolean;
  provider: CustomLlmProvider;
  baseUrl: string;
  model: string;
  verified: boolean;
  verifiedAt?: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
}

const LLM_PRESETS: Array<{
  id: string;
  label: string;
  provider: CustomLlmProvider;
  baseUrl: string;
  defaultModel: string;
  hint: string;
}> = [
  {
    id: 'openai',
    label: 'OpenAI',
    provider: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    hint: 'OpenAI API key (sk-...)',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-3-5-sonnet-latest',
    hint: 'Anthropic API key (sk-ant-...)',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    provider: 'google_gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-2.5-flash',
    hint: 'Google AI Studio API key (AIza...)',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    provider: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    hint: 'OpenRouter API key (sk-or-...)',
  },
  {
    id: 'groq',
    label: 'Groq',
    provider: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    hint: 'Groq API key (gsk_...)',
  },
  {
    id: 'custom',
    label: 'Custom / Ollama / Any OpenAI-Compatible',
    provider: 'openai_compatible',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.1',
    hint: 'Any OpenAI-compatible Base URL & model (API key optional for local models)',
  },
];

export default function SettingsPage() {
  const router = useRouter();
  const { user, setUser } = useAppStore();

  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');

  // Scenara default server LLM status
  const [providerStatus, setProviderStatus] = useState<{ valid: boolean; model?: string; error?: string } | null>(null);
  const [checkingProvider, setCheckingProvider] = useState(false);

  // User's Custom BYO-LLM state
  const [useCustomLlm, setUseCustomLlm] = useState(false);
  const [provider, setProvider] = useState<CustomLlmProvider>('openai_compatible');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');
  const [savedConfig, setSavedConfig] = useState<SanitizedLlmConfig | null>(null);
  const [verifyingCustom, setVerifyingCustom] = useState(false);
  const [customMessage, setCustomMessage] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);

  const checkAiProvider = async () => {
    setCheckingProvider(true);
    try {
      const res = await apiFetch<{ valid: boolean; model?: string; error?: string }>('/api/gemini/validate');
      setProviderStatus(res);
    } catch {
      setProviderStatus({ valid: false, error: 'Unable to reach AI validation endpoint.' });
    } finally {
      setCheckingProvider(false);
    }
  };

  const loadCustomLlmConfig = async () => {
    try {
      const res = await apiFetch<{ config: SanitizedLlmConfig | null }>('/api/settings/llm');
      if (res.config) {
        setSavedConfig(res.config);
        setUseCustomLlm(res.config.enabled);
        setProvider(res.config.provider);
        setBaseUrl(res.config.baseUrl);
        setModel(res.config.model);
      }
    } catch {
      // ignore if unauthenticated
    }
  };

  useEffect(() => {
    async function verifySession() {
      if (user) {
        setName(user.name || '');
        setEmail(user.email || '');
      } else {
        try {
          const res = await apiFetch<{ user: any }>('/api/auth/me');
          if (res.user) {
            setUser({
              id: res.user.id,
              name: res.user.name,
              email: res.user.email,
              plan: res.user.plan || 'Pro Plan',
              freeIdeasRemaining: res.user.freeIdeasRemaining ?? 1,
              paidPassesAvailable: res.user.paidPassesAvailable ?? 0,
              usedIdeasCount: res.user.usedIdeasCount ?? 0,
              canSimulate: res.user.canSimulate ?? true,
            });
            setName(res.user.name || '');
            setEmail(res.user.email || '');
          }
        } catch {
          router.replace('/login');
          return;
        }
      }
      loadCustomLlmConfig();
      checkAiProvider();
    }
    verifySession();
  }, [user, setUser, router]);

  const handleSelectPreset = (presetId: string) => {
    const preset = LLM_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setProvider(preset.provider);
    setBaseUrl(preset.baseUrl);
    setModel(preset.defaultModel);
    setCustomError(null);
    setCustomMessage(null);
  };

  const handleVerifyAndEnableCustomLlm = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyingCustom(true);
    setCustomError(null);
    setCustomMessage(null);

    try {
      const res = await apiFetch<{
        valid: boolean;
        saved: boolean;
        latencyMs?: number;
        config: SanitizedLlmConfig;
      }>('/api/settings/llm', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify_and_save',
          provider,
          baseUrl,
          apiKey,
          model,
        }),
      });
      setSavedConfig(res.config);
      setUseCustomLlm(true);
      setApiKey('');
      setCustomMessage(
        `Verified and enabled ${res.config.model}${res.latencyMs ? ` (${res.latencyMs}ms)` : ''}. Simulations will now use your LLM instead of Scenara's.`
      );
    } catch (err: any) {
      setCustomError(err?.message || 'Failed to verify connection to your LLM.');
    } finally {
      setVerifyingCustom(false);
    }
  };

  const handleToggleMode = async (enableCustom: boolean) => {
    setUseCustomLlm(enableCustom);
    setCustomError(null);
    setCustomMessage(null);

    if (!enableCustom && savedConfig?.enabled) {
      try {
        const res = await apiFetch<{ config: SanitizedLlmConfig | null }>('/api/settings/llm', {
          method: 'POST',
          body: JSON.stringify({ action: 'disable' }),
        });
        setSavedConfig(res.config);
        setCustomMessage('Switched back to Scenara Default LLM.');
      } catch (err: any) {
        setCustomError(err?.message || 'Failed to switch LLM mode.');
      }
    }
  };

  const handleResetCustomLlm = async () => {
    setCustomError(null);
    setCustomMessage(null);
    try {
      await apiFetch('/api/settings/llm', {
        method: 'POST',
        body: JSON.stringify({ action: 'reset' }),
      });
      setSavedConfig(null);
      setUseCustomLlm(false);
      setApiKey('');
      setCustomMessage('Removed custom LLM configuration. Using Scenara Default LLM.');
    } catch (err: any) {
      setCustomError(err?.message || 'Failed to clear custom LLM.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Settings"
        subtitle="Manage your profile and choose between Scenara AI or your own LLM"
      />

      <div className="p-8 max-w-4xl mx-auto w-full space-y-8">
        {/* Profile Settings */}
        <div className="scenara-card p-6 space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">User Profile</h2>
              <p className="text-xs text-slate-500">Your personal details and workspace access.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1.5">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1.5">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* LLM Engine Selection (Any LLM / BYO-LLM) */}
        <div className="scenara-card p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Cpu className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Simulation LLM Engine</h2>
                <p className="text-xs text-slate-500">
                  Use Scenara&apos;s built-in LLM or connect any LLM of your choice (OpenAI, Claude, Gemini, OpenRouter, Ollama, or custom).
                </p>
              </div>
            </div>
            {savedConfig?.enabled && savedConfig?.verified ? (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 whitespace-nowrap">
                USING YOUR LLM ({savedConfig.model})
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 whitespace-nowrap">
                USING SCENARA LLM
              </span>
            )}
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleToggleMode(false)}
              className={`p-4 rounded-xl border text-left transition-all ${
                !useCustomLlm
                  ? 'border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500/20'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>Scenara Default LLM</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Managed server inference ({providerStatus?.model || 'Groq + NVIDIA Backup'}). No API key needed.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleToggleMode(true)}
              className={`p-4 rounded-xl border text-left transition-all ${
                useCustomLlm
                  ? 'border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500/20'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Key className="w-4 h-4 text-emerald-600" />
                <span>Use My Own LLM (Any Provider)</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Verified connection runs all simulations &amp; reports on your LLM instead of ours.
              </p>
            </button>
          </div>

          {customMessage && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>{customMessage}</span>
            </div>
          )}

          {customError && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
              <span>{customError}</span>
            </div>
          )}

          {useCustomLlm ? (
            <form onSubmit={handleVerifyAndEnableCustomLlm} className="space-y-4 pt-2 border-t border-slate-100">
              {/* Quick Presets */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 block">Quick Provider Presets</label>
                <div className="flex flex-wrap gap-2">
                  {LLM_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1.5">API Protocol</label>
                  <select
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as CustomLlmProvider)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  >
                    <option value="openai_compatible">OpenAI / OpenAI-Compatible (OpenRouter, Groq, Ollama, etc.)</option>
                    <option value="anthropic">Anthropic (Claude Messages API)</option>
                    <option value="google_gemini">Google Gemini API</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1.5">Model Name</label>
                  <input
                    type="text"
                    required
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="e.g. gpt-4o-mini, claude-3-5-sonnet-latest, llama3.1"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">Base URL / Endpoint</label>
                <input
                  type="url"
                  required
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">
                  API Key{' '}
                  {savedConfig?.hasApiKey && (
                    <span className="font-normal text-slate-500">
                      (Saved: {savedConfig.apiKeyPreview} — leave blank to keep existing)
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={savedConfig?.hasApiKey ? '••••••••••••••••' : 'Paste your API key (optional for local Ollama)'}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={verifyingCustom}
                    className="btn-primary text-xs py-2.5 px-4"
                  >
                    {verifyingCustom ? 'Verifying Connection...' : 'Verify Connection & Use My LLM'}
                  </button>
                  {savedConfig && (
                    <button
                      type="button"
                      onClick={handleResetCustomLlm}
                      className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600"
                    >
                      Remove Custom LLM
                    </button>
                  )}
                </div>
                {savedConfig?.verifiedAt && (
                  <span className="text-[11px] text-slate-400">
                    Last verified: {new Date(savedConfig.verifiedAt).toLocaleString()}
                  </span>
                )}
              </div>
            </form>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between">
              <div>
                <div className="font-bold text-slate-800">
                  Server LLM Status:{' '}
                  {providerStatus === null
                    ? 'Checking...'
                    : providerStatus.valid
                    ? `Connected (${providerStatus.model})`
                    : 'Disconnected'}
                </div>
                {providerStatus?.error && (
                  <p className="text-rose-600 mt-1">{providerStatus.error}</p>
                )}
              </div>
              <button
                type="button"
                onClick={checkAiProvider}
                disabled={checkingProvider}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                {checkingProvider ? 'Checking...' : 'Verify Server LLM'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
