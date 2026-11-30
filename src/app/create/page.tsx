'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Check,
  Package,
  Scale,
  TrendingUp,
  Sliders,
  Coins,
  ShieldCheck,
  AlertCircle,
  Users,
  Clock,
} from 'lucide-react';
import Header from '@/components/Header';
import { useAppStore } from '@/lib/store';
import { apiFetch } from '@/lib/api-client';

type SimulationType = 'product' | 'policy' | 'market' | 'other';

function CreateSimulationWizardInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, setUser } = useAppStore();

  React.useEffect(() => {
    async function verifySession() {
      if (user) return;
      try {
        const res = await apiFetch<{ user: any }>('/api/auth/me');
        if (res.user) {
          setUser({
            id: res.user.id,
            name: res.user.name,
            email: res.user.email,
            plan: res.user.plan || 'Pro Plan',
            credits: res.user.credits ?? 1000,
          });
        }
      } catch {
        router.replace('/login');
      }
    }
    verifySession();
  }, [user, setUser, router]);

  const [step, setStep] = useState<number>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form State (clean empty inputs — no pre-filled demo ideas)
  const [scenarioPrompt, setScenarioPrompt] = useState('');
  const [simulationType, setSimulationType] = useState<SimulationType>('product');
  const [domain, setDomain] = useState('');
  const [audienceDescription, setAudienceDescription] = useState('');
  const [populationSize, setPopulationSize] = useState<number>(30);
  const [rounds, setRounds] = useState<number>(3);

  // Read URL query params from template if present (clamped to pre-launch limits)
  useEffect(() => {
    const promptParam = searchParams.get('prompt');
    const domainParam = searchParams.get('domain');
    const agentsParam = searchParams.get('agents');
    const roundsParam = searchParams.get('rounds');
    if (promptParam) setScenarioPrompt(promptParam);
    if (domainParam) setDomain(domainParam);
    if (agentsParam && !isNaN(Number(agentsParam))) {
      setPopulationSize(Math.min(30, Math.max(10, Number(agentsParam))));
    }
    if (roundsParam && !isNaN(Number(roundsParam))) {
      setRounds(Math.min(3, Math.max(1, Number(roundsParam))));
    }
  }, [searchParams]);

  // Credit calculation: 1 agent * 1 round = 0.1 credit (30 agents * 3 rounds = 9 credits)
  const estimatedCredits = Math.round((populationSize * rounds) / 10);
  const hasSufficientCredits = (user?.credits ?? 0) >= estimatedCredits;

  const simulationTypes = [
    {
      id: 'product' as SimulationType,
      title: 'Product / Startup',
      description: 'Test a product, feature, or pricing model with target consumers.',
      icon: Package,
    },
    {
      id: 'policy' as SimulationType,
      title: 'Policy',
      description: 'Simulate a public policy, civic rule, or organizational regulation.',
      icon: Scale,
    },
    {
      id: 'market' as SimulationType,
      title: 'Market',
      description: 'Test market sentiment, competitive shifts, and commercial demand.',
      icon: TrendingUp,
    },
    {
      id: 'other' as SimulationType,
      title: 'Other',
      description: 'Custom social, cultural, or strategic multi-agent scenario.',
      icon: Sliders,
    },
  ];

  const handleLaunch = async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch<{ simulation: { id: string } }>('/api/simulations', {
        method: 'POST',
        body: JSON.stringify({
          title: scenarioPrompt.slice(0, 48) + (scenarioPrompt.length > 48 ? '...' : ''),
          scenarioPrompt,
          domain,
          agentCount: populationSize,
          totalRounds: rounds,
          parameters: {
            volatility: 0.35,
            clusteringCoefficient: 0.6,
            polarizationThreshold: 0.5,
          },
        }),
      });

      const simId = res.simulation?.id;
      if (!simId) throw new Error('Simulation ID not returned from server');

      // Auto-start the simulation if user confirmed
      try {
        await apiFetch(`/api/simulations/${simId}/start`, { method: 'POST' });
      } catch (startErr) {
        console.warn('Simulation created, start queued via hub:', startErr);
      }

      // Navigate to the newly created simulation hub
      router.push(`/simulations/${simId}`);
    } catch (err: any) {
      console.warn('API creation error:', err);
      setError(err?.message || 'Failed to create simulation');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Create Simulation"
        subtitle="Set up your multi-agent social experiment"
      />

      <div className="p-8 max-w-4xl mx-auto w-full space-y-8">
        {/* Step Progress Bar matching Screen 2 */}
        <div className="flex items-center justify-center gap-3">
          {[
            { num: 1, label: 'Define' },
            { num: 2, label: 'Audience' },
            { num: 3, label: 'Settings' },
            { num: 4, label: 'Review' },
          ].map((item, idx) => (
            <React.Fragment key={item.num}>
              <div className="flex items-center gap-2">
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                    step === item.num
                      ? 'bg-emerald-600 text-white shadow-sm ring-4 ring-emerald-100'
                      : step > item.num
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {step > item.num ? <Check className="w-3.5 h-3.5" /> : item.num}
                </div>
                <span
                  className={`text-xs font-semibold ${
                    step === item.num ? 'text-slate-900' : 'text-slate-500'
                  }`}
                >
                  {item.label}
                </span>
              </div>
              {idx < 3 && <div className="w-10 h-0.5 bg-slate-200" />}
            </React.Fragment>
          ))}
        </div>

        {/* Wizard Step Container */}
        <div className="scenara-card p-8 space-y-6">
          {/* STEP 1: DEFINE SCENARIO */}
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  What do you want to simulate?
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Describe your idea, policy, or decision to test in a simulated society.
                </p>
              </div>

              {/* Scenario Input */}
              <div className="space-y-2">
                <textarea
                  rows={4}
                  maxLength={500}
                  value={scenarioPrompt}
                  onChange={(e) => setScenarioPrompt(e.target.value)}
                  placeholder="E.g. A subscription-based AI study companion for college students that builds automated study schedules..."
                  className="w-full p-4 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all resize-none"
                />
                <div className="flex justify-between items-center text-xs text-slate-400">
                  <span>Be specific about features, pricing, or regulations for richer debates.</span>
                  <span>{scenarioPrompt.length} / 500</span>
                </div>
              </div>

              {/* Simulation Type Selection */}
              <div className="space-y-3 pt-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                  Choose a simulation type
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  {simulationTypes.map((t) => {
                    const Icon = t.icon;
                    const isSelected = simulationType === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSimulationType(t.id)}
                        className={`text-left p-4 rounded-xl border transition-all flex flex-col justify-between ${
                          isSelected
                            ? 'border-emerald-500 bg-emerald-50/50 shadow-sm ring-1 ring-emerald-500'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <Icon
                            className={`w-5 h-5 ${
                              isSelected ? 'text-emerald-600' : 'text-slate-400'
                            }`}
                          />
                          {isSelected && (
                            <div className="w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                              <Check className="w-2.5 h-2.5" />
                            </div>
                          )}
                        </div>
                        <div>
                          <div className="text-xs font-bold text-slate-900">{t.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                            {t.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: AUDIENCE & SOCIETY */}
          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  Target Audience & Society
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Specify demographic profiles and societal archetypes for the synthetic agents.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                    Domain & Vertical
                  </label>
                  <input
                    type="text"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    placeholder="E.g. Higher Education, Fintech, Health Tech..."
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                    Demographic Distribution & Context
                  </label>
                  <textarea
                    rows={3}
                    value={audienceDescription}
                    onChange={(e) => setAudienceDescription(e.target.value)}
                    className="w-full p-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 resize-none"
                    placeholder="Describe age groups, income levels, professional backgrounds, and cultural leanings..."
                  />
                </div>

                {/* Archetype Tags */}
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-2">
                    Key Persona Archetypes Generated
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      'Budget-Conscious Students',
                      'Early Adopters',
                      'Academic Achievers',
                      'Skeptics & Privacy-First',
                      'Convenience Seekers',
                      'Tech-Savvy Innovators',
                    ].map((tag) => (
                      <span
                        key={tag}
                        className="text-xs font-medium px-3 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: SIMULATION SETTINGS & CREDITS */}
          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  Simulation Parameters & Credits
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Configure agent population scale and discussion rounds.
                </p>
              </div>

              <div className="space-y-6">
                {/* Agent Count Slider (Pre-Launch Hard Limit: 30 Agents) */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-600" />
                      Agent Population Size
                    </label>
                    <span className="text-sm font-extrabold text-emerald-600 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
                      {populationSize} Agents
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={30}
                    step={5}
                    value={populationSize}
                    onChange={(e) => setPopulationSize(Math.min(30, Number(e.target.value)))}
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>10 (Focused group)</span>
                    <span>20 (Balanced cohort)</span>
                    <span>30 (Pre-launch max)</span>
                  </div>
                </div>

                {/* Multi-Round Slider (Pre-Launch Hard Limit: 3 Rounds) */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-emerald-600" />
                      Simulation Rounds
                    </label>
                    <span className="text-sm font-extrabold text-emerald-600 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
                      {rounds} Rounds
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={1}
                    value={rounds}
                    onChange={(e) => setRounds(Math.min(3, Number(e.target.value)))}
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>1 round (Initial reactions)</span>
                    <span>2 rounds (+ Debate)</span>
                    <span>3 rounds (Pre-launch max • Full verdict)</span>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-800 font-medium">
                  Pre-launch limit active: maximum <strong>30 AI agents</strong> and <strong>3 simulation rounds</strong> per session.
                </div>

                {/* Credit Cost Estimation Card */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0">
                      <Coins className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">Estimated Cost</div>
                      <div className="text-[11px] text-slate-500">
                        {populationSize} agents × {rounds} rounds
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="text-base font-bold text-slate-900">
                        {estimatedCredits} Credits
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Balance: {user?.credits ?? 0} credits
                      </div>
                    </div>
                    <div className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                      Included
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: REVIEW & CONFIRM */}
          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  Review & Confirm Launch
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Verify simulation parameters before initiating synthetic society generation.
                </p>
              </div>

              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex justify-between items-start">
                    <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      Scenario
                    </span>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 uppercase">
                      {simulationType}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900">{scenarioPrompt}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl border border-slate-200">
                    <span className="text-xs text-slate-500 block">Agent Population</span>
                    <span className="text-lg font-bold text-slate-900">{populationSize} Personas</span>
                  </div>
                  <div className="p-4 rounded-xl border border-slate-200">
                    <span className="text-xs text-slate-500 block">Simulation Rounds</span>
                    <span className="text-lg font-bold text-slate-900">{rounds} Rounds</span>
                  </div>
                  <div className="p-4 rounded-xl border border-slate-200">
                    <span className="text-xs text-slate-500 block">Credit Cost</span>
                    <span className="text-lg font-bold text-emerald-600">{estimatedCredits} Credits</span>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    Once launched, synthetic agents will be generated via Scenara AI with unique Big Five
                    psychometrics, memories, and a sparse social network graph before round execution begins.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-6 border-t border-slate-100">
            {step === 1 ? (
              <Link
                href="/dashboard"
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
              >
                Cancel
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep(step + 1)}
                disabled={!scenarioPrompt.trim()}
                className="btn-primary"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLaunch}
                disabled={loading || !hasSufficientCredits}
                className="btn-primary"
              >
                {loading ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Launching Simulation...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Launch Simulation</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CreateSimulationWizard() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-400">
          <span className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block mr-2" />
          Loading wizard...
        </div>
      }
    >
      <CreateSimulationWizardInner />
    </Suspense>
  );
}

