'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { useAppStore } from '@/lib/store';
import { Key, Shield, User, Bell, Check, Save } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

export default function SettingsPage() {
  const router = useRouter();
  const { user, setUser } = useAppStore();
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [providerStatus, setProviderStatus] = useState<{ valid: boolean; model?: string; error?: string } | null>(null);
  const [checkingProvider, setCheckingProvider] = useState(false);
  const [saved, setSaved] = useState(false);

  const checkAiProvider = async () => {
    try {
      setCheckingProvider(true);
      const res = await apiFetch<{ valid: boolean; model?: string; error?: string }>('/api/gemini/validate');
      setProviderStatus(res);
    } catch (err: any) {
      setProviderStatus({ valid: false, error: err?.message || 'Connection check failed' });
    } finally {
      setCheckingProvider(false);
    }
  };

  useEffect(() => {
    async function verifySession() {
      if (user) {
        setName(user.name || '');
        setEmail(user.email || '');
        return;
      }
      try {
        const res = await apiFetch<{ user: any }>('/api/auth/me');
        if (res.user) {
          setUser({
            id: res.user.id,
            name: res.user.name,
            email: res.user.email,
            plan: res.user.plan || 'Pro Plan',
            credits: res.user.credits ?? 0,
          });
          setName(res.user.name || '');
          setEmail(res.user.email || '');
        }
      } catch {
        router.replace('/login');
      }
    }
    verifySession();
    checkAiProvider();
  }, [user, setUser, router]);

  const handleSave = () => {
    if (user) {
      setUser({ ...user, name, email });
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Settings"
        subtitle="Manage your profile, API keys, and workspace preferences"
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

        {/* Groq AI Provider Status */}
        <div className="scenara-card p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <Key className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Groq LLM Provider</h2>
                <p className="text-xs text-slate-500">
                  Server-configured Groq inference runtime for multi-agent simulations.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={checkAiProvider}
              disabled={checkingProvider}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              {checkingProvider ? 'Checking...' : 'Verify Connection'}
            </button>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between">
            <div>
              <div className="font-bold text-slate-800">
                Status:{' '}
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
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                providerStatus?.valid
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {providerStatus?.valid ? 'LIVE' : 'ENV MANAGED'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            API credentials are managed securely on the server via environment variables (`GROQ_API_KEY`).
          </p>
        </div>
      </div>
    </div>
  );
}

