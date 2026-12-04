'use client';

import React, { useState, useEffect, useCallback, Suspense } from 'react';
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
  ShieldCheck,
  AlertCircle,
  Users,
  Clock,
  RefreshCw,
} from 'lucide-react';
import Header from '@/components/Header';
import { useAppStore } from '@/lib/store';
import { apiFetch } from '@/lib/api-client';
import {
  SimulationStep1Schema,
  SimulationStep2Schema,
  SimulationStep3Schema,
  SimulationFormSchema,
} from '@/lib/validation';

type SimulationType = 'product' | 'policy' | 'market' | 'other';

function CreateSimulationWizardInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, setUser } = useAppStore();

  useEffect(() => {
    async function verifySession() {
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
            hasCustomLlm: res.user.hasCustomLlm ?? false,
            maxAgents: res.user.maxAgents ?? 15,
            maxRounds: res.user.maxRounds ?? 2,
          });
          setPopulationSize((prev) => Math.min(res.user.maxAgents ?? 15, prev));
          setRounds((prev) => Math.min(res.user.maxRounds ?? 2, prev));
        }
      } catch (err: any) {
        if (err?.status === 401 || err?.message?.toLowerCase().includes('unauthorized')) {
          router.replace('/login');
        } else {
          setError(err?.message || 'Unable to verify session. Please refresh and try again.');
        }
      }
    }
    verifySession();
  }, [setUser, router]);

  const [step, setStep] = useState<number>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form State
  const [scenarioPrompt, setScenarioPrompt] = useState('');
  const [additionalDetails, setAdditionalDetails] = useState('');
  const [simulationType, setSimulationType] = useState<SimulationType>('product');
  const [domain, setDomain] = useState('');
  const [audienceDescription, setAudienceDescription] = useState('');
  const maxAllowedAgents = user?.maxAgents ?? 15;
  const maxAllowedRounds = user?.maxRounds ?? 2;
  const hasCustomLlm = Boolean(user?.hasCustomLlm);

  const [populationSize, setPopulationSize] = useState<number>(15);
  const [rounds, setRounds] = useState<number>(2);

  // Dynamic Persona Archetypes state
  const [archetypes, setArchetypes] = useState<string[]>([]);
  const [loadingArchetypes, setLoadingArchetypes] = useState(false);
  const [archetypeSeedKey, setArchetypeSeedKey] = useState('');

  // Read URL query params from template if present (clamped to pre-launch limits)
  useEffect(() => {
    const promptParam = searchParams.get('prompt');
    const domainParam = searchParams.get('domain');
    const agentsParam = searchParams.get('agents');
    const roundsParam = searchParams.get('rounds');
    if (promptParam) setScenarioPrompt(promptParam);
    if (domainParam) setDomain(domainParam);
    if (agentsParam && !isNaN(Number(agentsParam))) {
      setPopulationSize(Math.min(maxAllowedAgents, Math.max(10, Number(agentsParam))));
    }
    if (roundsParam && !isNaN(Number(roundsParam))) {
      setRounds(Math.min(maxAllowedRounds, Math.max(1, Number(roundsParam))));
    }
  }, [searchParams, maxAllowedAgents, maxAllowedRounds]);

  // Pricing: 1st idea simulation is free, then $5 per idea
  const hasFreeIdea = (user?.freeIdeasRemaining ?? 1) > 0;
  const hasPaidPass = (user?.paidPassesAvailable ?? 0) > 0;
  const canLaunchIdea = user ? user.canSimulate : true;
  const simulationPriceLabel = hasFreeIdea ? 'Free ($0)' : '$5 / Idea';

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

  const fetchArchetypes = useCallback(async () => {
    if (!scenarioPrompt.trim()) return;
    setLoadingArchetypes(true);
    try {
      const res = await apiFetch<{ archetypes: string[] }>('/api/simulations/archetypes', {
        method: 'POST',
        body: JSON.stringify({
          scenarioPrompt: scenarioPrompt.trim(),
          simulationType,
          domain: domain.trim(),
          audienceDescription: audienceDescription.trim(),
          additionalDetails: additionalDetails.trim(),
        }),
      });
      if (Array.isArray(res.archetypes) && res.archetypes.length > 0) {
        setArchetypes(res.archetypes);
      }
    } catch (err) {
      console.warn('Archetype generation error:', err);
    } finally {
      setLoadingArchetypes(false);
    }
  }, [scenarioPrompt, simulationType, domain, audienceDescription, additionalDetails]);

  // Automatically fetch idea-specific archetypes when entering Step 2 if inputs changed
  useEffect(() => {
    if (step !== 2 || !scenarioPrompt.trim()) return;
    const currentKey = `${scenarioPrompt.trim()}|${simulationType}|${domain.trim()}|${additionalDetails.trim()}`;
    if (currentKey !== archetypeSeedKey) {
      setArchetypeSeedKey(currentKey);
      fetchArchetypes();
    }
  }, [step, scenarioPrompt, simulationType, domain, additionalDetails, archetypeSeedKey, fetchArchetypes]);

  const buildCombinedScenarioPrompt = () => {
    const parts = [scenarioPrompt.trim()];
    if (additionalDetails.trim()) {
      parts.push(`Additional Details:\n${additionalDetails.trim()}`);
    }
    if (audienceDescription.trim()) {
      parts.push(`Target Audience & Context:\n${audienceDescription.trim()}`);
    }
    return parts.join('\n\n').slice(0, 15000);
  };

  const handleContinue = () => {
    setError(null);
    if (step === 1) {
      const check = SimulationStep1Schema.safeParse({
        scenarioPrompt,
        additionalDetails,
        simulationType,
      });
      if (!check.success) {
        setError(check.error.errors[0].message);
        return;
      }
    } else if (step === 2) {
      const check = SimulationStep2Schema.safeParse({
        domain,
        audienceDescription,
      });
      if (!check.success) {
        setError(check.error.errors[0].message);
        return;
      }
    } else if (step === 3) {
      const check = SimulationStep3Schema.safeParse({
        agentCount: populationSize,
        totalRounds: rounds,
      });
      if (!check.success) {
        setError(check.error.errors[0].message);
        return;
      }
    }
    setStep(step + 1);
  };

  const handleLaunch = async () => {
    setLoading(true);
    setError(null);

    try {
      const formCheck = SimulationFormSchema.safeParse({
        scenarioPrompt,
        additionalDetails,
        simulationType,
        domain,
        audienceDescription,
        agentCount: populationSize,
        totalRounds: rounds,
      });
      if (!formCheck.success) {
        setError(formCheck.error.errors[0].message);
        setLoading(false);
        return;
      }

      const trimmedPrompt = formCheck.data.scenarioPrompt;
      const resolvedDomain = formCheck.data.domain;
      const combinedPrompt = buildCombinedScenarioPrompt();

      const res = await apiFetch<{ simulation: { id: string } }>('/api/simulations', {
        method: 'POST',
        body: JSON.stringify({
          title: trimmedPrompt.slice(0, 48) + (trimmedPrompt.length > 48 ? '...' : ''),
          scenarioPrompt: combinedPrompt,
          domain: resolvedDomain,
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

      await apiFetch(`/api/simulations/${simId}/start`, { method: 'POST' });
      router.push(`/simulations/${simId}`);
    } catch (err: any) {
      const msg = err?.message || 'Failed to launch simulation';
      console.warn('Launch simulation error:', err);
      setError(msg);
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
        {/* Step Progress Bar */}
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
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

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
                  maxLength={2000}
                  value={scenarioPrompt}
                  onChange={(e) => setScenarioPrompt(e.target.value)}
                  placeholder="E.g. A subscription-based AI study companion for college students that builds automated study schedules..."
                  className="w-full p-4 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all resize-none"
                />
                <div className="flex justify-between items-center text-xs text-slate-400">
                  <span>Be specific about features, pricing, or regulations for richer debates (min 10 chars).</span>
                  <span>{scenarioPrompt.length} / 2000</span>
                </div>
              </div>

              {/* Optional Additional Details */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <span>More Details</span>
                  <span className="text-[10px] font-medium normal-case text-slate-400">(Optional — agents will read and factor this in)</span>
                </label>
                <textarea
                  rows={3}
                  maxLength={5000}
                  value={additionalDetails}
                  onChange={(e) => setAdditionalDetails(e.target.value)}
                  placeholder="Optional: Add pricing tiers, target launch region, key competitors, constraints, or specific questions you want agents to debate..."
                  className="w-full p-3.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all resize-none"
                />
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
                  Target Audience &amp; Society
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Specify demographic profiles and societal archetypes for the synthetic agents.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                    Domain &amp; Vertical <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={500}
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    placeholder="E.g. Higher Education, Fintech, Health Tech..."
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                    Demographic Distribution &amp; Context <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    maxLength={3000}
                    value={audienceDescription}
                    onChange={(e) => setAudienceDescription(e.target.value)}
                    className="w-full p-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 resize-none"
                    placeholder="Describe age groups, income levels, professional backgrounds, and cultural leanings (min 10 chars)..."
                  />
                </div>

                {/* Dynamic Idea-Specific Archetype Tags */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                      Key Persona Archetypes Generated
                    </label>
                    <button
                      type="button"
                      onClick={fetchArchetypes}
                      disabled={loadingArchetypes}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:text-emerald-700 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingArchetypes ? 'animate-spin' : ''}`} />
                      <span>{loadingArchetypes ? 'Generating...' : 'Regenerate'}</span>
                    </button>
                  </div>

                  {loadingArchetypes && archetypes.length === 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {Array.from({ length: 6 }).map((_, idx) => (
                        <span
                          key={idx}
                          className="h-7 w-32 rounded-full bg-slate-100 animate-pulse border border-slate-200"
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {archetypes.map((tag) => (
                        <span
                          key={tag}
                          className="text-xs font-medium px-3 py-1 rounded-full bg-emerald-50/70 text-emerald-900 border border-emerald-200"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: SIMULATION SETTINGS & PRICING */}
          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  Simulation Parameters &amp; Pricing
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Configure agent population scale and discussion rounds.
                </p>
              </div>

              <div className="space-y-6">
                {/* Agent Count Slider */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-600" />
                      Agent Population Size
                    </label>
                    <span className="text-sm font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md">
                      {populationSize} Agents
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={maxAllowedAgents}
                    step={5}
                    value={populationSize}
                    onChange={(e) => setPopulationSize(Number(e.target.value))}
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>10 (Fast test)</span>
                    {hasCustomLlm ? (
                      <>
                        <span>50 (Medium)</span>
                        <span>100 (Max custom LLM)</span>
                      </>
                    ) : (
                      <span>15 (Max Beta)</span>
                    )}
                  </div>
                </div>

                {/* Rounds Slider */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-emerald-600" />
                      Debate &amp; Evolution Rounds
                    </label>
                    <span className="text-sm font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-md">
                      {rounds} {rounds === 1 ? 'Round' : 'Rounds'}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={maxAllowedRounds}
                    step={1}
                    value={rounds}
                    onChange={(e) => setRounds(Number(e.target.value))}
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>1 (Quick pulse)</span>
                    <span>2 ({hasCustomLlm ? 'Initial debate' : 'Max Beta'})</span>
                    {hasCustomLlm && <span>3 (Full consensus)</span>}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-center justify-between gap-2.5 text-[11px] text-amber-800">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                    {hasCustomLlm ? (
                      <span>
                        Custom LLM active: unlocked up to <strong>100 AI agents</strong> and <strong>3 simulation rounds</strong>.
                      </span>
                    ) : (
                      <span>
                        Beta limit active: maximum <strong>15 AI agents</strong> and <strong>2 simulation rounds</strong>. Add your own LLM API in Settings for up to <strong>100 agents &amp; 3 rounds</strong>.
                      </span>
                    )}
                  </div>
                  {!hasCustomLlm && (
                    <Link href="/settings" className="font-bold text-amber-900 underline whitespace-nowrap">
                      Settings
                    </Link>
                  )}
                </div>

                {/* Idea Pricing Card */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">Simulation Cost</div>
                      <div className="text-[11px] text-slate-500">
                        {populationSize} agents × {rounds} rounds • Full report included
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="text-base font-bold text-slate-900">
                        {simulationPriceLabel}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {hasFreeIdea
                          ? '1st idea is free'
                          : hasPaidPass
                            ? `${user?.paidPassesAvailable} paid pass(es) available`
                            : 'Payment required ($5)'}
                      </div>
                    </div>
                    <div className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                      canLaunchIdea
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}>
                      {hasFreeIdea ? 'Free Tier' : hasPaidPass ? 'Pass Ready' : '$5 / Idea'}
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
                  Review &amp; Confirm Launch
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
                  {additionalDetails.trim() && (
                    <div className="pt-2 border-t border-slate-200/70">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-0.5">
                        Additional Details
                      </span>
                      <p className="text-xs text-slate-700 whitespace-pre-line">{additionalDetails.trim()}</p>
                    </div>
                  )}
                  {audienceDescription.trim() && (
                    <div className="pt-2 border-t border-slate-200/70">
                      <span className="text-[11px] font-semibold text-slate-500 block mb-0.5">
                        Target Audience
                      </span>
                      <p className="text-xs text-slate-700 whitespace-pre-line">{audienceDescription.trim()}</p>
                    </div>
                  )}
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
                    <span className="text-xs text-slate-500 block">Simulation Price</span>
                    <span className="text-lg font-bold text-emerald-600">{simulationPriceLabel}</span>
                  </div>
                </div>

                {!canLaunchIdea && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-amber-900">
                      You&apos;ve used your 1 free idea simulation. Purchase a <strong>$5 Idea Pass</strong> to simulate this idea.
                    </p>
                    <Link href="/billing" className="btn-primary text-xs py-2 px-3 whitespace-nowrap">
                      Unlock for $5
                    </Link>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    Once launched, synthetic agents will be generated via AI with unique Big Five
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
                onClick={() => {
                  setError(null);
                  setStep(step - 1);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={handleContinue}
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
                disabled={loading || !canLaunchIdea}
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
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <CreateSimulationWizardInner />
    </Suspense>
  );
}
