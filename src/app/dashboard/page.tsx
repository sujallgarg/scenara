'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  PlayCircle,
  Clock,
  CheckCircle2,
  MessageSquare,
  ArrowRight,
  Sparkles,
  Layers,
  ArrowUpRight,
  KeyRound,
  X,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import Header from '@/components/Header';
import { apiFetch } from '@/lib/api-client';

interface SimulationItem {
  id: string;
  title: string;
  domain: string;
  agentCount: number;
  totalRounds: number;
  currentRound: number;
  status: string;
  createdAt: string;
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, setUser, simulationsCache, setSimulationsCache } = useAppStore();
  const [simulations, setSimulations] = useState<SimulationItem[]>(simulationsCache || []);
  const [loading, setLoading] = useState(!simulationsCache);
  const [showByoLlmPopup, setShowByoLlmPopup] = useState(false);

  useEffect(() => {
    async function loadDashboardData() {
      try {
        if (!useAppStore.getState().simulationsCache) {
          setLoading(true);
        }

        const [authRes, simRes] = await Promise.all([
          apiFetch<{
            user: {
              id: string;
              email: string;
              name: string;
              plan: string;
              freeIdeasRemaining?: number;
              paidPassesAvailable?: number;
              usedIdeasCount?: number;
              canSimulate?: boolean;
            };
          }>('/api/auth/me'),
          apiFetch<{ simulations: SimulationItem[] }>('/api/simulations'),
        ]);

        if (authRes.user) {
          setUser({
            id: authRes.user.id,
            email: authRes.user.email,
            name: authRes.user.name,
            plan: authRes.user.plan || 'Pro Plan',
            freeIdeasRemaining: authRes.user.freeIdeasRemaining ?? 1,
            paidPassesAvailable: authRes.user.paidPassesAvailable ?? 0,
            usedIdeasCount: authRes.user.usedIdeasCount ?? 0,
            canSimulate: authRes.user.canSimulate ?? true,
          });

          try {
            const tipKey = `scenara_byo_llm_tip_${authRes.user.id}`;
            if (!window.localStorage.getItem(tipKey)) {
              setShowByoLlmPopup(true);
            }
          } catch {
            // Ignore localStorage access errors
          }
        }

        if (simRes.simulations) {
          setSimulations(simRes.simulations);
          setSimulationsCache(simRes.simulations);
        } else {
          setSimulations([]);
        }
      } catch (err: any) {
        if (err?.status === 401 || err?.message?.toLowerCase().includes('unauthorized')) {
          router.replace('/login');
          return;
        }
        console.warn('Dashboard fetch error:', err);
      } finally {
        setLoading(false);
      }
    }

    loadDashboardData();
  }, [setUser, setSimulationsCache, router]);

  const totalCount = simulations.length;
  const inProgressCount = simulations.filter(
    (s) => s.status === 'RUNNING' || s.status === 'GENERATING_NETWORK'
  ).length;
  const completedCount = simulations.filter((s) => s.status === 'COMPLETED').length;
  const totalAgentInteractions = simulations.reduce(
    (acc, s) => acc + s.agentCount * (s.currentRound || 0),
    0
  );

  const dismissByoLlmPopup = (goToSettings: boolean) => {
    try {
      if (user?.id) {
        window.localStorage.setItem(`scenara_byo_llm_tip_${user.id}`, '1');
      }
    } catch {
      // Ignore localStorage access errors
    }
    setShowByoLlmPopup(false);
    if (goToSettings) {
      router.push('/settings');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {showByoLlmPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 relative">
            <button
              type="button"
              onClick={() => dismissByoLlmPopup(false)}
              aria-label="Close"
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-4">
              <KeyRound className="w-5 h-5" />
            </div>

            <h3 className="text-lg font-bold text-slate-900">
              Unlock up to 100 AI Agents
            </h3>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              You can run simulations with up to <strong className="text-slate-900">100 agents and 3 rounds</strong> by adding your own LLM API key (Groq, OpenAI, OpenRouter, Anthropic, or Gemini) in Settings — or continue with 15 agents on Scenara&apos;s default LLM.
            </p>

            <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => dismissByoLlmPopup(true)}
                className="btn-primary flex-1 justify-center text-xs py-2.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Add API Key in Settings</span>
              </button>
              <button
                type="button"
                onClick={() => dismissByoLlmPopup(false)}
                className="btn-secondary justify-center text-xs py-2.5 px-4"
              >
                Maybe Later
              </button>
            </div>
          </div>
        </div>
      )}
      <Header
        title="Dashboard"
        subtitle="Multi-agent social simulation workspace"
        actions={
          <span className="text-xs text-slate-500 font-medium hidden sm:inline">
            {user?.hasCustomLlm ? (
              <>Custom LLM: <span className="text-emerald-600 font-semibold">100 agents • 3 rounds</span></>
            ) : (
              <>Beta limit: <span className="text-emerald-600 font-semibold">15 agents • 2 rounds</span></>
            )}
          </span>
        }
      />

      <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Welcome back, {user?.name ? user.name.split(' ')[0] : 'Founder'}
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Explore, test, and understand ideas in a simulated world.
            </p>
          </div>

          <Link href="/create" className="btn-primary self-start md:self-auto">
            <Plus className="w-4 h-4" />
            <span>New Simulation</span>
          </Link>
        </div>

        {/* 4 Stat Cards (strictly derived from real database records) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="scenara-card p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
              <Layers className="w-6 h-6" />
            </div>
            <div>
              <div className="text-2xl font-bold text-slate-900 tracking-tight">{totalCount}</div>
              <div className="text-xs font-medium text-slate-500">Total Simulations</div>
            </div>
          </div>

          <div className="scenara-card p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center flex-shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <div className="text-2xl font-bold text-slate-900 tracking-tight">{inProgressCount}</div>
              <div className="text-xs font-medium text-slate-500">In Progress</div>
            </div>
          </div>

          <div className="scenara-card p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <div className="text-2xl font-bold text-slate-900 tracking-tight">{completedCount}</div>
              <div className="text-xs font-medium text-slate-500">Completed</div>
            </div>
          </div>

          <div className="scenara-card p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center flex-shrink-0">
              <MessageSquare className="w-6 h-6" />
            </div>
            <div>
              <div className="text-2xl font-bold text-slate-900 tracking-tight">
                {totalAgentInteractions > 1000
                  ? `${(totalAgentInteractions / 1000).toFixed(1)}K`
                  : totalAgentInteractions}
              </div>
              <div className="text-xs font-medium text-slate-500">Agent Interactions</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Recent Simulations
              </h2>
              <Link
                href="/simulations"
                className="text-xs font-medium text-emerald-600 hover:text-emerald-700 flex items-center gap-1 transition-colors"
              >
                <span>View all</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {loading ? (
              <div className="scenara-card p-8 text-center text-xs text-slate-400">
                <span className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block mr-2" />
                Loading your simulations...
              </div>
            ) : simulations.length === 0 ? (
              <div className="scenara-card p-8 text-center space-y-3">
                <h3 className="text-sm font-bold text-slate-900">No simulations yet</h3>
                <p className="text-xs text-slate-500">
                  Your simulation history will appear here. Start your first simulation to see agent insights.
                </p>
                <Link href="/create" className="btn-primary inline-flex">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Start Your First Simulation</span>
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {simulations.slice(0, 4).map((sim) => (
                  <Link
                    key={sim.id}
                    href={`/simulations/${sim.id}`}
                    className="scenara-card scenara-card-hover p-4 flex items-center justify-between group block"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 group-hover:bg-emerald-50 text-slate-500 group-hover:text-emerald-600 flex items-center justify-center flex-shrink-0 transition-colors">
                        <PlayCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 group-hover:text-emerald-600 transition-colors">
                          {sim.title}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {sim.agentCount} agents •{' '}
                          {sim.status === 'RUNNING'
                            ? `Round ${sim.currentRound || 1}/${sim.totalRounds}`
                            : `${sim.totalRounds} rounds`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {sim.status === 'RUNNING' || sim.status === 'GENERATING_NETWORK' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Running
                        </span>
                      ) : sim.status === 'COMPLETED' ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                          Completed
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700">
                          {sim.status}
                        </span>
                      )}
                      <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 transition-colors" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-gradient-to-br from-emerald-600 via-emerald-700 to-slate-900 text-white p-6 flex flex-col justify-between relative overflow-hidden shadow-lg min-h-[260px]">
            <div className="absolute -right-12 -bottom-12 w-64 h-64 rounded-full bg-emerald-400/20 blur-2xl pointer-events-none" />
            <div className="absolute top-0 right-0 p-6 opacity-20 pointer-events-none">
              <Sparkles className="w-24 h-24 text-emerald-200" />
            </div>

            <div className="relative z-10 space-y-2">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/15 backdrop-blur-md text-emerald-100 border border-white/20">
                <Sparkles className="w-3 h-3 text-emerald-300" />
                Scenara Pre-Launch
              </div>
              <h3 className="text-2xl font-bold tracking-tight text-white leading-snug">
                Turn ideas into living simulations.
              </h3>
              <p className="text-xs text-emerald-100/90 leading-relaxed max-w-xs">
                Deploy up to 30 autonomous AI personas across 3 rounds of reactions, debate, and final conclusions.
              </p>
            </div>

            <div className="relative z-10 pt-4">
              <Link
                href="/create"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-emerald-900 font-semibold text-xs hover:bg-emerald-50 transition-colors shadow-sm"
              >
                <span>Launch Wizard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
