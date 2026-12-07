'use client';

import React, { useState, useEffect, use, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Play,
  Pause,
  RotateCcw,
  Users,
  Share2,
  FileText,
  BarChart3,
  Download,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Layers,
  Sparkles,
  Info,
  ExternalLink,
  MessageSquare,
  ShieldCheck,
  AlertCircle,
  Award,
  Activity,
  Flame,
  Check,
  HelpCircle,
  GitCommit,
  Coins,
  RefreshCw,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Header from '@/components/Header';
const NetworkGraph = dynamic(() => import('@/components/NetworkGraph'), {
  ssr: false,
  loading: () => (
    <div className="h-[460px] flex items-center justify-center text-xs text-slate-400">
      Loading social network graph...
    </div>
  ),
});
const OpinionEvolutionChart = dynamic(() => import('@/components/OpinionEvolutionChart'), {
  ssr: false,
  loading: () => (
    <div className="h-[220px] flex items-center justify-center text-xs text-slate-400">
      Loading opinion trajectory chart...
    </div>
  ),
});
import { useAppStore, SelectedAgent } from '@/lib/store';
import { subscribeToSimulationSSE, apiFetch } from '@/lib/api-client';
import { computeStanceBreakdown } from '@/lib/sentiment-utils';

type TabType = 'cockpit' | 'population' | 'network' | 'analytics' | 'report';

interface MessageFeedItem {
  id: string;
  agentId: string;
  agentName: string;
  archetype: string;
  avatarSeed: string;
  roundNumber: number;
  timeAgo: string;
  sentimentDelta?: number;
  content: string;
  targetAgentName?: string;
}

function SimulationHubInner({ simulationId }: { simulationId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const tabParamInitial = searchParams.get('tab') as TabType | null;
  const initialTab: TabType =
    tabParamInitial && ['cockpit', 'population', 'network', 'analytics', 'report'].includes(tabParamInitial)
      ? tabParamInitial
      : 'cockpit';

  const { setInspectingAgent, setActiveSimulationId } = useAppStore();
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [agentsTyping, setAgentsTyping] = useState<number>(0);
  const [simTitle, setSimTitle] = useState('Simulation');
  const [simStatus, setSimStatus] = useState<string>('DRAFT');
  const [totalRounds, setTotalRounds] = useState<number>(0);
  const [currentRound, setCurrentRound] = useState<number>(0);
  const [agentsList, setAgentsList] = useState<SelectedAgent[]>([]);
  const [relationshipList, setRelationshipList] = useState<any[]>([]);
  const [reportResult, setReportResult] = useState<any>(null);
  const [messages, setMessages] = useState<MessageFeedItem[]>([]);
  const [rawRounds, setRawRounds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [discussionFilter, setDiscussionFilter] = useState<'all' | 'disagreements' | 'agreements'>('all');
  const [roundFilter, setRoundFilter] = useState<'all' | number>('all');
  const [livePhase, setLivePhase] = useState<string>('');
  const [targetAgents, setTargetAgents] = useState<number>(30);
  const [agentsInitialized, setAgentsInitialized] = useState<number>(0);
  const [activeRoundNumber, setActiveRoundNumber] = useState<number>(1);
  const [interactionsCompleted, setInteractionsCompleted] = useState<number>(0);
  const [totalInteractionsExpected, setTotalInteractionsExpected] = useState<number>(30);
  const [lastError, setLastError] = useState<string | null>(null);
  const [rerunCount, setRerunCount] = useState<number>(0);
  const [rerunning, setRerunning] = useState<boolean>(false);
  const [rerunError, setRerunError] = useState<string | null>(null);

  // Synchronize active tab from URL search parameters if provided (?tab=report, ?tab=analytics, etc.)
  useEffect(() => {
    const tabParam = searchParams.get('tab') as TabType | null;
    if (tabParam && ['cockpit', 'population', 'network', 'analytics', 'report'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  const handleTabChange = (newTab: TabType) => {
    setActiveTab(newTab);
    router.replace(`/simulations/${simulationId}?tab=${newTab}`, { scroll: false });
  };

  // Helper to load simulation data from API
  const fetchSimulation = React.useCallback(async (silent = false, lite = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await apiFetch<{ simulation: any }>(
        `/api/simulations/${simulationId}${lite ? '?lite=1' : ''}`
      );
      if (res.simulation) {
        const sim = res.simulation;
        setSimTitle(sim.title);
        setSimStatus(sim.status);
        setIsRunning(sim.status === 'RUNNING' || sim.status === 'GENERATING_NETWORK');
        setTotalRounds(sim.totalRounds || 0);
        setCurrentRound(sim.currentRound || 0);
        setTargetAgents(sim.agentCount || 30);
        setAgentsInitialized(sim.agents?.length || 0);
        setRerunCount(sim.rerunCount ?? 0);
        setLastError(sim.workerJob?.lastError || null);
        setRawRounds(sim.rounds || []);
        const latestR = sim.rounds?.[sim.rounds.length - 1];
        if (latestR) {
          setActiveRoundNumber(latestR.roundNumber);
          setInteractionsCompleted(latestR.interactions?.length || 0);
          setTotalInteractionsExpected(sim.agentCount || 30);
        }

        let parsedAgents: SelectedAgent[] = [];
        const rels = sim.relationships || [];
        const connCounts = new Map<string, number>();
        for (const r of rels) {
          connCounts.set(r.sourceAgentId, (connCounts.get(r.sourceAgentId) || 0) + 1);
          connCounts.set(r.targetAgentId, (connCounts.get(r.targetAgentId) || 0) + 1);
        }

        if (sim.agents && sim.agents.length > 0) {
          const rawNameById = new Map<string, string>(sim.agents.map((a: any) => [a.id, a.name]));
          const agentIntersMap = new Map<string, NonNullable<SelectedAgent['interactions']>>();
          for (const rnd of sim.rounds || []) {
            for (const inter of rnd.interactions || []) {
              const list = agentIntersMap.get(inter.senderId) || [];
              list.push({
                id: inter.id,
                roundNumber: rnd.roundNumber,
                interactionType: inter.interactionType || 'DELIBERATION',
                content: inter.content || inter.message || '',
                decisionRationale: inter.decisionRationale || '',
                sentimentDelta: inter.senderSentimentDelta || inter.recipientSentimentDelta || 0,
                targetAgentName: inter.recipientId ? rawNameById.get(inter.recipientId) : undefined,
              });
              agentIntersMap.set(inter.senderId, list);
            }
          }

          parsedAgents = sim.agents.map((a: any) => ({
            id: a.id,
            name: a.name,
            role: a.role,
            archetype: a.archetype,
            avatarSeed: a.avatarSeed || a.name.toLowerCase(),
            demographics: typeof a.demographics === 'string' ? JSON.parse(a.demographics || '{}') : a.demographics || {},
            psychometrics: typeof a.psychometrics === 'string' ? JSON.parse(a.psychometrics || '{}') : a.psychometrics || {},
            beliefs: typeof a.beliefs === 'string' ? JSON.parse(a.beliefs || '[]') : a.beliefs || [],
            motivations: typeof a.motivations === 'string' ? JSON.parse(a.motivations || '[]') : a.motivations || [],
            goals: typeof a.goals === 'string' ? JSON.parse(a.goals || '[]') : a.goals || [],
            baselineSentiment: a.baselineSentiment ?? 0,
            currentSentiment: a.currentSentiment ?? 0,
            currentStance: a.currentStance || 'Neutral',
            stubbornness: a.stubbornness ?? 0.5,
            influenceScore: a.influenceScore ?? 0.5,
            connectionCount: connCounts.get(a.id) || 0,
            memories: a.memories || [],
            interactions: agentIntersMap.get(a.id) || [],
          }));
          setAgentsList(parsedAgents);
        } else {
          setAgentsList([]);
        }

        if (sim.relationships && sim.relationships.length > 0) {
          setRelationshipList(sim.relationships);
        } else {
          setRelationshipList([]);
        }

        // Extract real messages from completed/active simulation rounds
        if (sim.rounds && sim.rounds.length > 0) {
          const agentMap = new Map(parsedAgents.map((a) => [a.id, a]));
          const allInteractions: MessageFeedItem[] = [];

          for (const round of sim.rounds) {
            if (round.interactions && round.interactions.length > 0) {
              for (const inter of round.interactions) {
                const sender = agentMap.get(inter.senderId);
                const recipient = inter.recipientId ? agentMap.get(inter.recipientId) : undefined;
                allInteractions.push({
                  id: inter.id,
                  agentId: inter.senderId,
                  agentName: sender ? sender.name : 'Agent',
                  archetype: sender ? sender.archetype : 'Persona',
                  avatarSeed: sender ? sender.avatarSeed : 'agent',
                  roundNumber: round.roundNumber,
                  timeAgo: `Round ${round.roundNumber}`,
                  content: inter.content || inter.message || '',
                  sentimentDelta: inter.recipientSentimentDelta || inter.senderSentimentDelta || 0,
                  targetAgentName: recipient ? recipient.name : undefined,
                });
              }
            }
          }

          setMessages(allInteractions.reverse()); // latest first
        } else {
          setMessages([]);
        }

        if (sim.result) {
          let parsedFull: any = null;
          if (sim.result.fullReport) {
            try {
              parsedFull = typeof sim.result.fullReport === 'string' ? JSON.parse(sim.result.fullReport) : sim.result.fullReport;
            } catch (e) {
              console.warn('Failed to parse fullReport JSON:', e);
            }
          }

          const rawFriction = typeof sim.result.keyFrictionPoints === 'string' ? JSON.parse(sim.result.keyFrictionPoints) : sim.result.keyFrictionPoints;
          const rawRecs = typeof sim.result.strategicRecommendations === 'string' ? JSON.parse(sim.result.strategicRecommendations) : sim.result.strategicRecommendations;
          const rawFindings = typeof sim.result.unexpectedFindings === 'string' ? JSON.parse(sim.result.unexpectedFindings || '[]') : sim.result.unexpectedFindings || [];

          const rawInfluencers = parsedFull?.influencers;
          const influencerList = Array.isArray(rawInfluencers)
            ? rawInfluencers
            : [
                ...(rawInfluencers?.topPersuaders || []),
                ...(rawInfluencers?.bridgeAgents || []),
                ...(rawInfluencers?.communityLeaders || []),
              ];

          setReportResult({
            executiveSummary: parsedFull?.summary?.executiveSummary || sim.result.executiveSummary,
            headline: parsedFull?.summary?.headline,
            primaryRecommendation: parsedFull?.summary?.primaryRecommendation,
            confidenceScore: parsedFull?.summary?.confidenceScore ?? 0.85,
            sentimentBreakdown: typeof sim.result.sentimentBreakdown === 'string' ? JSON.parse(sim.result.sentimentBreakdown) : sim.result.sentimentBreakdown,
            keyFrictionPoints: parsedFull?.frictionPoints || rawFriction || [],
            strategicRecommendations: parsedFull?.strategicRecommendations || rawRecs || [],
            unexpectedFindings: rawFindings,
            opportunitiesAndRisks: parsedFull?.opportunitiesAndRisks || [],
            influencers: influencerList,
            opinionEvolution: parsedFull?.opinionEvolution || null,
            consensusMetrics: parsedFull?.consensusMetrics || null,
            sentimentAnalytics: parsedFull?.sentimentAnalytics || null,
            methodologyAndLimitations: parsedFull?.methodologyAndLimitations || null,
            fullReport: parsedFull,
          });
        } else if (sim.status === 'COMPLETED') {
          // Auto-fetch report on completion if not included in the main simulation response
          apiFetch<{ report: any }>(`/api/simulations/${simulationId}/report`)
            .then((repRes) => {
              if (repRes.report) {
                const r = repRes.report;
                const rInfluencers = Array.isArray(r.influencers)
                  ? r.influencers
                  : [
                      ...(r.influencers?.topPersuaders || []),
                      ...(r.influencers?.bridgeAgents || []),
                      ...(r.influencers?.communityLeaders || []),
                    ];

                setReportResult({
                  executiveSummary: r.summary?.executiveSummary,
                  headline: r.summary?.headline,
                  primaryRecommendation: r.summary?.primaryRecommendation,
                  confidenceScore: r.summary?.confidenceScore ?? 0.85,
                  sentimentBreakdown: {
                    initialAvg: r.sentimentAnalytics?.initialDistribution?.averageSentiment,
                    finalAvg: r.sentimentAnalytics?.finalDistribution?.averageSentiment,
                    positivePct: r.sentimentAnalytics?.finalDistribution?.supportivePct,
                    neutralPct: r.sentimentAnalytics?.finalDistribution?.neutralPct,
                    negativePct: r.sentimentAnalytics?.finalDistribution?.opposedPct,
                  },
                  keyFrictionPoints: r.frictionPoints || [],
                  strategicRecommendations: r.strategicRecommendations || [],
                  unexpectedFindings: r.opportunitiesAndRisks || [],
                  opportunitiesAndRisks: r.opportunitiesAndRisks || [],
                  influencers: rInfluencers,
                  opinionEvolution: r.opinionEvolution || null,
                  consensusMetrics: r.consensusMetrics || null,
                  sentimentAnalytics: r.sentimentAnalytics || null,
                  methodologyAndLimitations: r.methodologyAndLimitations || null,
                  fullReport: r,
                });
              }
            })
            .catch(() => {});
        } else {
          setReportResult(null);
        }
      }
    } catch (err: any) {
      if (err?.message?.includes('401') || err?.message?.toLowerCase().includes('unauthorized')) {
        router.replace('/login');
        return;
      }
      console.warn('Simulation API fetch error:', err);
      if (!silent) {
        setAgentsList([]);
        setRelationshipList([]);
        setMessages([]);
        setReportResult(null);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [simulationId, router]);

  // Initial load
  useEffect(() => {
    fetchSimulation();
  }, [fetchSimulation]);

  const activeAgents = agentsList;
  const activeRelationships = relationshipList;

  // Completed rounds with saved snapshots (only show stance % after a round completes)
  const completedSnapshotRounds = (rawRounds || [])
    .filter((r: any) => Array.isArray(r.snapshots) && r.snapshots.length > 0)
    .sort((a: any, b: any) => a.roundNumber - b.roundNumber);
  const latestCompletedRound = completedSnapshotRounds[completedSnapshotRounds.length - 1];
  const latestCompletedRoundNumber = latestCompletedRound?.roundNumber ?? currentRound;
  const hasCompletedRound = completedSnapshotRounds.length > 0 || simStatus === 'COMPLETED';

  // Source sentiments from the latest completed round's snapshots (or final agents on COMPLETED)
  const completedSentiments: number[] = !hasCompletedRound
    ? []
    : simStatus === 'COMPLETED' && activeAgents.length > 0
      ? activeAgents.map((a) => a.currentSentiment)
      : latestCompletedRound?.snapshots
        ? latestCompletedRound.snapshots.map((s: any) => s.sentimentScore ?? s.sentiment ?? 0)
        : activeAgents.map((a) => a.currentSentiment);

  const {
    supportCount,
    neutralCount,
    opposeCount,
    supportPct,
    neutralPct,
    opposePct,
  } = computeStanceBreakdown(completedSentiments);
  const totalAgents = Math.max(1, activeAgents.length);

  // Real age distribution
  const age18_24 = activeAgents.filter((a) => (a.demographics?.age ?? 0) >= 18 && (a.demographics?.age ?? 0) <= 24).length;
  const age25_34 = activeAgents.filter((a) => (a.demographics?.age ?? 0) >= 25 && (a.demographics?.age ?? 0) <= 34).length;
  const p18_24 = activeAgents.length > 0 ? Math.round((age18_24 / totalAgents) * 100) : 0;
  const p25_34 = activeAgents.length > 0 ? Math.round((age25_34 / totalAgents) * 100) : 0;
  const p35_plus = activeAgents.length > 0 ? Math.max(0, 100 - p18_24 - p25_34) : 0;

  // Real top archetypes
  const archetypeCounts: Record<string, number> = {};
  activeAgents.forEach((a) => {
    if (a.archetype) {
      archetypeCounts[a.archetype] = (archetypeCounts[a.archetype] || 0) + 1;
    }
  });
  const topArchetypes = Object.entries(archetypeCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, count]) => ({
      label,
      pct: `${Math.round((count / totalAgents) * 100)}%`,
    }));

  // Real round evolution points from R0 baseline + completed round snapshots (aligned with +/-0.20 analytics-engine thresholds)
  const baselineBreakdown = activeAgents.length > 0
    ? computeStanceBreakdown(activeAgents.map((a) => a.baselineSentiment ?? 0))
    : null;
  const roundEvolutionPoints = completedSnapshotRounds.map((r: any) => {
    const breakdown = computeStanceBreakdown(
      r.snapshots.map((s: any) => s.sentimentScore ?? s.sentiment ?? 0)
    );
    return {
      round: `R${r.roundNumber}`,
      supportive: breakdown.supportPct,
      neutral: breakdown.neutralPct,
      opposed: breakdown.opposePct,
    };
  });
  const evolutionPoints = [
    ...(baselineBreakdown && roundEvolutionPoints.length > 0
      ? [{
          round: 'R0',
          supportive: baselineBreakdown.supportPct,
          neutral: baselineBreakdown.neutralPct,
          opposed: baselineBreakdown.opposePct,
        }]
      : []),
    ...roundEvolutionPoints,
  ];
  const reportTrajectoryPoints = Array.isArray(reportResult?.fullReport?.sentimentAnalytics?.trajectories) &&
    reportResult.fullReport.sentimentAnalytics.trajectories.length > 0
    ? reportResult.fullReport.sentimentAnalytics.trajectories.map((t: any) => ({
        round: `R${t.roundNumber}`,
        supportive: t.supportivePct,
        neutral: t.neutralPct,
        opposed: t.opposedPct,
      }))
    : evolutionPoints;

  // Real Net Shift between initial and final round
  const netShift = evolutionPoints.length >= 2
    ? evolutionPoints[evolutionPoints.length - 1].supportive - evolutionPoints[0].supportive
    : 0;

  // Filter messages according to selected sub-tab & round in Cockpit
  const filteredMessages = messages.filter((m) => {
    if (roundFilter !== 'all' && m.roundNumber !== roundFilter) return false;
    if (discussionFilter === 'disagreements') {
      return (m.sentimentDelta !== undefined && m.sentimentDelta < 0) ||
        m.content.toLowerCase().includes('disagree') ||
        m.content.toLowerCase().includes('concern') ||
        m.content.toLowerCase().includes('risk') ||
        m.content.toLowerCase().includes('objection');
    }
    if (discussionFilter === 'agreements') {
      return (m.sentimentDelta !== undefined && m.sentimentDelta >= 0) ||
        m.content.toLowerCase().includes('agree') ||
        m.content.toLowerCase().includes('support');
    }
    return true;
  });

  // Connect SSE for real-time stream
  useEffect(() => {
    let prevInteractions = -1;
    let prevRound = -1;
    let lastFetchAt = 0;
    const unsubscribe = subscribeToSimulationSSE(simulationId, {
      onConnected: (data) => {
        if (data.currentRound !== undefined) {
          setCurrentRound(data.currentRound);
          prevRound = data.currentRound;
        }
        if (data.totalRounds !== undefined) setTotalRounds(data.totalRounds);
        if (data.agentsInitialized !== undefined) setAgentsInitialized(data.agentsInitialized);
        if (data.targetAgents !== undefined) setTargetAgents(data.targetAgents);
        if (data.status) {
          setSimStatus(data.status);
          setIsRunning(data.status === 'RUNNING' || data.status === 'GENERATING_NETWORK');
        }
      },
      onUpdate: (data) => {
        if (data.currentRound !== undefined) setCurrentRound(data.currentRound);
        if (data.totalRounds !== undefined) setTotalRounds(data.totalRounds);
        if (data.activeRoundNumber !== undefined) setActiveRoundNumber(data.activeRoundNumber);
        if (data.agentsInitialized !== undefined) setAgentsInitialized(data.agentsInitialized);
        if (data.targetAgents !== undefined) setTargetAgents(data.targetAgents);
        if (data.interactionsCompleted !== undefined) setInteractionsCompleted(data.interactionsCompleted);
        if (data.totalInteractionsExpected !== undefined) setTotalInteractionsExpected(data.totalInteractionsExpected);
        if (data.phase) setLivePhase(data.phase);
        if (data.lastError !== undefined) setLastError(data.lastError);
        if (data.status) {
          setSimStatus(data.status);
          setIsRunning(data.status === 'RUNNING' || data.status === 'GENERATING_NETWORK');
        }
        const currTotal = data.totalInteractions ?? 0;
        const roundChanged = data.currentRound !== undefined && data.currentRound !== prevRound;
        if (roundChanged) {
          prevRound = data.currentRound;
        }
        const now = Date.now();
        if (data.status === 'COMPLETED' || data.status === 'FAILED') {
          setIsRunning(false);
          lastFetchAt = now;
          fetchSimulation(true, false);
        } else if (roundChanged || (currTotal !== prevInteractions && currTotal > 0 && now - lastFetchAt >= 3500)) {
          prevInteractions = currTotal;
          lastFetchAt = now;
          fetchSimulation(true, true);
        }
      },
      onDone: (data) => {
        setIsRunning(false);
        setSimStatus(data?.status || 'COMPLETED');
        setLivePhase(data?.status === 'FAILED' ? 'FAILED' : 'COMPLETED');
        fetchSimulation(true);
      },
      onError: () => {
        // Fallback silent poll so progress is preserved on SSE reconnect
        fetchSimulation(true);
      },
    });

    return () => unsubscribe();
  }, [simulationId, fetchSimulation]);

  const toggleSimulation = async () => {
    try {
      if (isRunning) {
        setIsRunning(false);
        setSimStatus('PAUSED');
        await apiFetch(`/api/simulations/${simulationId}/pause`, { method: 'POST' });
      } else {
        setIsRunning(true);
        setSimStatus('RUNNING');
        await apiFetch(`/api/simulations/${simulationId}/start`, { method: 'POST' });
      }
      // Refresh state after toggle
      setTimeout(fetchSimulation, 1000);
    } catch (err) {
      console.warn('Simulation toggle local update:', err);
    }
  };

  const handleRerun = async () => {
    setRerunning(true);
    setRerunError(null);
    try {
      const res = await apiFetch<{
        restarted: boolean;
        rerunCount: number;
      }>(`/api/simulations/${simulationId}/rerun`, { method: 'POST' });

      setRerunCount(res.rerunCount ?? rerunCount + 1);
      setMessages([]);
      setReportResult(null);
      setRawRounds([]);
      setCurrentRound(0);
      setInteractionsCompleted(0);
      setIsRunning(true);
      setSimStatus('RUNNING');
      setTimeout(() => fetchSimulation(true, false), 1000);
    } catch (err: any) {
      setRerunError(err?.message || 'Failed to re-run simulation');
    } finally {
      setRerunning(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-medium text-slate-500">Loading simulation...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 print:bg-white flex flex-col">
      {activeTab !== 'report' && (
        <div className="print:hidden">
          {/* Top Header */}
          <Header
            title={simTitle}
            badge={{
              text: isRunning ? 'Running' : simStatus,
              variant: isRunning ? 'success' : 'warning',
            }}
            subtitle={`Simulation #${simulationId.slice(0, 8)} • Round ${currentRound} of ${totalRounds}`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {!isRunning && ['COMPLETED', 'FAILED', 'PAUSED'].includes(simStatus) && (
                  <button
                    type="button"
                    onClick={handleRerun}
                    disabled={rerunning}
                    title={
                      rerunCount === 0
                        ? '1 free re-run available for this simulation'
                        : 'Free re-run already used — requires 1 Idea Pass ($5)'
                    }
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors bg-white text-slate-700 hover:bg-slate-100 border border-slate-200 disabled:opacity-50"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${rerunning ? 'animate-spin' : ''}`} />
                    <span>
                      {rerunning
                        ? 'Re-running...'
                        : rerunCount === 0
                          ? 'Re-run (1 Free)'
                          : 'Re-run ($5 Pass)'}
                    </span>
                  </button>
                )}
                <button
                  onClick={toggleSimulation}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    isRunning
                      ? 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isRunning ? 'Pause' : simStatus === 'DRAFT' || simStatus === 'READY' ? 'Start Simulation' : 'Resume'}</span>
                </button>
              </div>
            }
          />

          {rerunError && (
            <div className="mx-8 mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3 text-xs text-rose-800">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                <span>{rerunError}</span>
              </div>
              <Link href="/billing" className="font-bold text-rose-900 underline whitespace-nowrap">
                Buy Idea Pass ($5)
              </Link>
            </div>
          )}

          {/* Tab Navigation matching approved UI */}
          <div className="bg-white border-b border-slate-200 px-4 sm:px-8 overflow-x-auto">
            <nav className="flex space-x-5 sm:space-x-8 min-w-max">
              {[
                { id: 'cockpit' as TabType, label: 'Live Cockpit', icon: Play },
                { id: 'population' as TabType, label: 'Agent Population', icon: Users },
                { id: 'network' as TabType, label: 'Social Network', icon: Share2 },
                { id: 'analytics' as TabType, label: 'Intelligence Dashboard', icon: BarChart3 },
                { id: 'report' as TabType, label: 'Simulation Report', icon: FileText },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => handleTabChange(tab.id)}
                    className={`py-3 sm:py-3.5 px-1 border-b-2 font-semibold text-xs flex items-center gap-2 whitespace-nowrap transition-colors ${
                      isActive
                        ? 'border-emerald-600 text-emerald-600'
                        : 'border-transparent text-slate-500 hover:text-slate-900 hover:border-slate-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Hub Body */}
      <div className="p-4 sm:p-8 max-w-7xl mx-auto w-full flex-1">
        {/* Live Progress / Error Banner reflecting actual backend execution */}
        {(isRunning || simStatus === 'FAILED') && (
          <div className={`mb-6 rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            simStatus === 'FAILED'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-emerald-50/70 border-emerald-200 text-slate-900'
          }`}>
            <div className="space-y-1 flex-1">
              <div className="flex items-center gap-2 text-xs font-bold">
                <span className={`w-2 h-2 rounded-full ${simStatus === 'FAILED' ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse'}`} />
                <span>
                  {simStatus === 'FAILED'
                    ? 'Simulation execution failed'
                    : livePhase === 'INITIALIZING_AGENTS' || (simStatus === 'GENERATING_NETWORK' && agentsInitialized < targetAgents)
                    ? `Initializing ${targetAgents} agents (${agentsInitialized}/${targetAgents})...`
                    : livePhase === 'BUILDING_NETWORK' || simStatus === 'GENERATING_NETWORK'
                    ? `Agents initialized (${agentsInitialized}/${targetAgents}) • Building social network...`
                    : livePhase === 'GENERATING_REPORT' || (currentRound >= totalRounds && totalRounds > 0)
                    ? `All ${totalRounds} rounds complete • Generating final intelligence report...`
                    : `Round ${Math.max(1, activeRoundNumber)} of ${totalRounds || 3} • Processing agents (${interactionsCompleted}/${totalInteractionsExpected})...`}
                </span>
              </div>
              {simStatus === 'FAILED' ? (
                <p className="text-xs text-rose-700">
                  {lastError || 'Execution interrupted before completion. Any completed rounds have been preserved.'}
                </p>
              ) : (
                <div className="w-full max-w-md bg-white/80 h-2 rounded-full overflow-hidden border border-emerald-200/60 mt-1.5">
                  <div
                    className="bg-emerald-600 h-full transition-all duration-500"
                    style={{
                      width: `${Math.min(
                        98,
                        Math.max(
                          6,
                          simStatus === 'GENERATING_NETWORK'
                            ? Math.round((agentsInitialized / Math.max(1, targetAgents)) * 20)
                            : Math.round(
                                20 +
                                  (((Math.max(0, activeRoundNumber - 1) +
                                    interactionsCompleted / Math.max(1, totalInteractionsExpected)) /
                                    Math.max(1, totalRounds || 3)) *
                                    75)
                              )
                        )
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>
            {simStatus === 'FAILED' && (
              <button
                onClick={toggleSimulation}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0"
              >
                Retry Simulation
              </button>
            )}
          </div>
        )}

        {/* ==================================================================== */}
        {/* TAB 1: LIVE SIMULATION COCKPIT (Screen 5) */}
        {/* ==================================================================== */}
        {activeTab === 'cockpit' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Deliberation Status & Emerging Themes (Screen 5 Left) */}
            <div className="lg:col-span-3 space-y-5">
              {/* Telemetry Card */}
              <div className="scenara-card p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Deliberation Status
                  </h3>
                  <span className={`w-2 h-2 rounded-full ${isRunning ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                </div>

                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Engine State</span>
                    <span className="font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded text-[11px]">{simStatus}</span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Active Personas</span>
                    <span className="font-bold text-slate-900">{activeAgents.length}</span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Social Connections</span>
                    <span className="font-bold text-slate-900">{activeRelationships.length}</span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Recorded Deliberations</span>
                    <span className="font-bold text-emerald-600">{messages.length}</span>
                  </div>
                </div>

                {/* Stance Distribution Bar */}
                <div className="pt-3 border-t border-slate-100 space-y-1.5">
                  <div className="flex justify-between text-[11px] font-semibold text-slate-600">
                    <span>Population Stance</span>
                    {hasCompletedRound ? (
                      <span className="text-emerald-700">
                        {supportPct}% Support {simStatus === 'COMPLETED' ? '(Final)' : `(R${latestCompletedRoundNumber})`}
                      </span>
                    ) : (
                      <span className="text-slate-400">After Round 1</span>
                    )}
                  </div>
                  {hasCompletedRound ? (
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden flex">
                      <div className="bg-emerald-500 h-full" style={{ width: `${supportPct}%` }} title={`Support: ${supportPct}%`} />
                      <div className="bg-slate-400 h-full" style={{ width: `${neutralPct}%` }} title={`Neutral: ${neutralPct}%`} />
                      <div className="bg-rose-500 h-full" style={{ width: `${opposePct}%` }} title={`Oppose: ${opposePct}%`} />
                    </div>
                  ) : (
                    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden" title="Stance percentages appear once Round 1 completes" />
                  )}
                </div>
              </div>

              {/* Emerging Themes & Friction Card */}
              <div className="scenara-card p-5 space-y-3">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Flame className="w-4 h-4 text-amber-500" />
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Discussion Themes
                  </h3>
                </div>

                {reportResult?.keyFrictionPoints && reportResult.keyFrictionPoints.length > 0 ? (
                  <div className="space-y-2">
                    {reportResult.keyFrictionPoints.slice(0, 4).map((f: any, idx: number) => (
                      <div key={idx} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-800 capitalize truncate max-w-[130px]">
                            {f.topic?.replace(/_/g, ' ') || 'Discussion Friction'}
                          </span>
                          <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                            f.severity === 'CRITICAL' ? 'bg-rose-100 text-rose-800' :
                            f.severity === 'HIGH' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                          }`}>
                            {f.severity || 'ACTIVE'}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500">
                          {f.affectedAgentsCount || f.agentCount || 1} agents affected
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 py-3 text-center">
                    Discussion themes and objections will populate here as rounds progress.
                  </p>
                )}
              </div>
            </div>

            {/* Center Live Discussion Feed (Screen 5 Center) */}
            <div className="lg:col-span-6 scenara-card p-5 flex flex-col">
              <div className="flex flex-wrap items-center justify-between pb-3 border-b border-slate-100 mb-4 gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <button
                    onClick={() => setDiscussionFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      discussionFilter === 'all'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    All ({messages.length})
                  </button>
                  <button
                    onClick={() => setDiscussionFilter('disagreements')}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      discussionFilter === 'disagreements'
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Debates
                  </button>
                  <button
                    onClick={() => setDiscussionFilter('agreements')}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      discussionFilter === 'agreements'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Alignments
                  </button>
                </div>

                <span className="text-[11px] text-slate-400 font-medium">
                  Round {currentRound} of {totalRounds || 3} Feed
                </span>
              </div>

              {/* Round Filter & Progression Pills */}
              <div className="flex flex-wrap items-center gap-1.5 pb-3 mb-3 border-b border-slate-100 text-[11px]">
                <button
                  onClick={() => setRoundFilter('all')}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                    roundFilter === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  All Rounds
                </button>
                {[1, 2, 3].slice(0, Math.max(1, totalRounds || 3)).map((rNum) => {
                  const rObj = rawRounds.find((r: any) => r.roundNumber === rNum);
                  const rDone = rObj?.status === 'COMPLETED' || currentRound >= rNum;
                  const rActive = isRunning && activeRoundNumber === rNum && !rDone;
                  return (
                    <button
                      key={rNum}
                      onClick={() => setRoundFilter(rNum)}
                      className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 transition-colors ${
                        roundFilter === rNum
                          ? 'bg-emerald-600 text-white'
                          : rDone
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : rActive
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-slate-50 text-slate-400 border border-slate-200'
                      }`}
                    >
                      <span>
                        R{rNum}: {rNum === 1 ? 'Reactions' : rNum === 2 ? 'Debate' : 'Verdict'}
                      </span>
                      {rDone && <Check className="w-3 h-3" />}
                    </button>
                  );
                })}
              </div>

              {/* Feed Messages */}
              <div className="space-y-4 flex-1 overflow-y-auto pr-1 max-h-[480px]">
                {filteredMessages.length === 0 ? (
                  <div className="h-48 flex flex-col items-center justify-center text-center text-slate-400 space-y-2 p-6">
                    <MessageSquare className="w-8 h-8 text-slate-300" />
                    <p className="text-xs font-semibold text-slate-700">No agent interactions match filter</p>
                    <p className="text-[11px] text-slate-400 max-w-xs">
                      {simStatus === 'DRAFT' || simStatus === 'READY'
                        ? 'Click Start Simulation to begin round execution and watch agents interact in real time.'
                        : 'Agents are deliberating. Live discussion messages will stream here as rounds execute.'}
                    </p>
                  </div>
                ) : (
                  filteredMessages.map((msg) => (
                    <div key={msg.id} className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-100 hover:border-slate-200 transition-colors">
                      {/* Avatar */}
                      <div
                        onClick={() => {
                          const target = activeAgents.find((a) => a.id === msg.agentId) || activeAgents[0];
                          if (target) setInspectingAgent(target);
                        }}
                        className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center flex-shrink-0 cursor-pointer hover:ring-2 ring-emerald-400"
                        title="Click to inspect persona psychometrics"
                      >
                        {msg.agentName[0]}
                      </div>

                      <div className="flex-1 space-y-1">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => {
                                const target = activeAgents.find((a) => a.id === msg.agentId) || activeAgents[0];
                                if (target) setInspectingAgent(target);
                              }}
                              className="text-xs font-bold text-slate-900 hover:text-emerald-600 transition-colors text-left"
                            >
                              {msg.agentName}
                            </button>
                            <span className="text-[10px] text-slate-400">({msg.archetype})</span>
                            {msg.targetAgentName && (
                              <span className="text-[10px] text-slate-400">&rarr; {msg.targetAgentName}</span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {msg.sentimentDelta !== undefined && (
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                  msg.sentimentDelta > 0
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : msg.sentimentDelta < 0
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {msg.sentimentDelta > 0 ? `+${msg.sentimentDelta.toFixed(2)}` : msg.sentimentDelta.toFixed(2)}
                              </span>
                            )}
                            <span className="text-[10px] text-slate-400">{msg.timeAgo}</span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">{msg.content}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Status indicator */}
              <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-400">
                {isRunning ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Agents actively deliberating round {currentRound || 1}...</span>
                  </>
                ) : (
                  <span>Status: <strong className="text-slate-600">{simStatus}</strong> • {messages.length} interactions recorded</span>
                )}
              </div>
            </div>

            {/* Right Status Panel: Round Progress & Live Sentiment (Screen 5 Right) */}
            <div className="lg:col-span-3 space-y-5">
              {/* Round Progress Card */}
              <div className="scenara-card p-5 space-y-3">
                <div className="flex justify-between items-center">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Round Progress
                  </h3>
                  <span className="text-xs font-extrabold text-emerald-600">
                    {currentRound} / {totalRounds}
                  </span>
                </div>

                <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                    style={{ width: `${totalRounds > 0 ? (currentRound / totalRounds) * 100 : 0}%` }}
                  />
                </div>
              </div>

              {/* Live Sentiment Radial Gauge Card */}
              <div className="scenara-card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    What Agents Think
                  </h3>
                  {hasCompletedRound && (
                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                      {simStatus === 'COMPLETED' ? 'Final' : `After R${latestCompletedRoundNumber}`}
                    </span>
                  )}
                </div>

                {hasCompletedRound ? (
                  <>
                    <div className="flex flex-col items-center justify-center my-2">
                      <div className="relative w-28 h-28 flex items-center justify-center">
                        <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                          <path
                            className="text-slate-100"
                            strokeWidth="3.5"
                            stroke="currentColor"
                            fill="none"
                            d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          />
                          <path
                            className="text-emerald-500"
                            strokeDasharray={`${supportPct}, 100`}
                            strokeWidth="3.5"
                            strokeLinecap="round"
                            stroke="currentColor"
                            fill="none"
                            d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                          />
                        </svg>
                        <div className="absolute flex flex-col items-center justify-center text-center">
                          <span className="text-xl font-extrabold text-slate-900">{supportPct}%</span>
                          <span className="text-[10px] text-slate-500 font-medium">Support</span>
                        </div>
                      </div>
                    </div>

                    {/* Sentiment Breakdown */}
                    <div className="space-y-2 text-xs font-medium pt-2 border-t border-slate-100">
                      <div className="flex justify-between items-center text-slate-600">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                          Support ({supportCount})
                        </span>
                        <span className="font-bold text-slate-900">{supportPct}%</span>
                      </div>
                      <div className="flex justify-between items-center text-slate-600">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-slate-400" />
                          Neutral ({neutralCount})
                        </span>
                        <span className="font-bold text-slate-900">{neutralPct}%</span>
                      </div>
                      <div className="flex justify-between items-center text-slate-600">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-rose-500" />
                          Oppose ({opposeCount})
                        </span>
                        <span className="font-bold text-slate-900">{opposePct}%</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-6 text-center space-y-2">
                    <div className="w-16 h-16 mx-auto rounded-full border-4 border-slate-100 flex items-center justify-center text-xs font-bold text-slate-400">
                      --%
                    </div>
                    <p className="text-xs font-semibold text-slate-700">
                      {isRunning ? 'Round 1 in progress' : 'Waiting for Round 1'}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Agent stance percentages will appear once Round 1 finishes.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================================================================== */}
        {/* TAB 2: AGENT POPULATION (Screen 3) */}
        {/* ==================================================================== */}
        {activeTab === 'population' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  {activeAgents.length} Agents Generated
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  A diverse, realistic population that represents your target audience.
                </p>
              </div>
            </div>

            {activeAgents.length === 0 ? (
              <div className="scenara-card p-12 text-center space-y-3">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-900">No agents generated yet</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Click &quot;Start Simulation&quot; in the header to generate the agent cohort and establish their psychometric profiles.
                </p>
              </div>
            ) : (
              <>
                {/* Demographics & Archetypes Overview */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Population Breakdown by Age */}
                  <div className="scenara-card p-5 space-y-3">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Population Breakdown (Age)
                    </h3>
                    <div className="space-y-2 text-xs">
                      <div>
                        <div className="flex justify-between text-slate-600 mb-1">
                          <span>18–24</span>
                          <span className="font-bold text-slate-900">{p18_24}%</span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${p18_24}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-slate-600 mb-1">
                          <span>25–34</span>
                          <span className="font-bold text-slate-900">{p25_34}%</span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${p25_34}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-slate-600 mb-1">
                          <span>35+</span>
                          <span className="font-bold text-slate-900">{p35_plus}%</span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${p35_plus}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Top Archetypes */}
                  <div className="scenara-card p-5 space-y-3">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Top Archetypes
                    </h3>
                    <div className="space-y-2 text-xs">
                      {topArchetypes.length > 0 ? (
                        topArchetypes.map((arch) => (
                          <div key={arch.label} className="flex justify-between items-center text-slate-600">
                            <span>{arch.label}</span>
                            <span className="font-bold text-slate-900">{arch.pct}</span>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-slate-400">No archetypes available</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Generated Agents Grid */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    All Agent Personas ({activeAgents.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                {activeAgents.map((agent) => (
                  <button
                    key={agent.id}
                    onClick={() => setInspectingAgent(agent)}
                    className="scenara-card scenara-card-hover p-4 text-left flex flex-col justify-between group cursor-pointer"
                  >
                    <div className="space-y-3">
                      <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 font-bold text-base flex items-center justify-center group-hover:ring-2 ring-emerald-500 transition-all">
                        {agent.name[0]}
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
                          {agent.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 truncate">{agent.role}</p>
                      </div>
                    </div>

                    <div className="pt-3 mt-3 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {agent.archetype}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-600">
                        {agent.currentStance.split(' ')[0]}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    )}

        {/* ==================================================================== */}
        {/* TAB 3: SOCIAL NETWORK EXPLORER (Screen 4) */}
        {/* ==================================================================== */}
        {activeTab === 'network' && (
          activeRelationships.length === 0 ? (
            <div className="scenara-card p-12 text-center space-y-3">
              <Share2 className="w-8 h-8 text-slate-300 mx-auto" />
              <h3 className="text-sm font-bold text-slate-900">No social network generated yet</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Agent relationships, influence links, and ideological ties will appear here once the simulation is launched and agents are synthesized.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Interactive 2D Graph (Screen 4 Left) */}
              <div className="lg:col-span-8 h-[600px] scenara-card overflow-hidden">
                <NetworkGraph agents={activeAgents} relationships={activeRelationships} />
              </div>

              {/* Network Insights & Top Influencers (Screen 4 Right) */}
              <div className="lg:col-span-4 space-y-5">
                {/* Insights Card */}
                <div className="scenara-card p-5 space-y-4">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Network Insights
                  </h3>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-slate-400 block text-[11px]">Total Agents</span>
                      <span className="text-base font-bold text-slate-900">{activeAgents.length} Agents</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-slate-400 block text-[11px]">Connections</span>
                      <span className="text-base font-bold text-slate-900">{activeRelationships.length} Links</span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-slate-400 block text-[11px]">Avg. Degree</span>
                      <span className="text-base font-bold text-slate-900">
                        {(activeRelationships.length / Math.max(1, activeAgents.length)).toFixed(1)} Degree
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-slate-400 block text-[11px]">Communities</span>
                      <span className="text-base font-bold text-emerald-600">Active</span>
                    </div>
                  </div>
                </div>

                {/* Top Influencers */}
                <div className="scenara-card p-5 space-y-3">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Top Influencers
                  </h3>
                  <div className="space-y-3">
                    {activeAgents
                      .slice()
                      .sort((a, b) => (b.influenceScore ?? 0) - (a.influenceScore ?? 0))
                      .slice(0, 3)
                      .map((agent) => (
                        <div
                          key={agent.id}
                          onClick={() => setInspectingAgent(agent)}
                          className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center">
                              {agent.name[0]}
                            </div>
                            <div>
                              <span className="text-xs font-bold text-slate-900 block">{agent.name}</span>
                              <span className="text-[10px] text-slate-500">{agent.archetype}</span>
                            </div>
                          </div>
                          <span className="text-xs font-extrabold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-100">
                            {agent.influenceScore}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          )
        )}

        {/* ==================================================================== */}
        {/* TAB 4: INTELLIGENCE DASHBOARD (Screen 6) */}
        {/* ==================================================================== */}
        {activeTab === 'analytics' && (
          <div className="space-y-6">
            {/* 4 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="scenara-card p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Support
                </span>
                <div className="text-3xl font-extrabold text-emerald-600 mt-1">
                  {hasCompletedRound ? `${supportPct}%` : '--'}
                </div>
                <span className="text-[11px] text-emerald-700 font-medium">
                  {hasCompletedRound ? `${supportCount} agents supportive` : 'Available after Round 1'}
                </span>
              </div>

              <div className="scenara-card p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Neutral
                </span>
                <div className="text-3xl font-extrabold text-slate-700 mt-1">
                  {hasCompletedRound ? `${neutralPct}%` : '--'}
                </div>
                <span className="text-[11px] text-slate-500 font-medium">
                  {hasCompletedRound ? `${neutralCount} agents undecided` : 'Available after Round 1'}
                </span>
              </div>

              <div className="scenara-card p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Oppose
                </span>
                <div className="text-3xl font-extrabold text-rose-600 mt-1">
                  {hasCompletedRound ? `${opposePct}%` : '--'}
                </div>
                <span className="text-[11px] text-rose-700 font-medium">
                  {hasCompletedRound ? `${opposeCount} agents opposed` : 'Available after Round 1'}
                </span>
              </div>

              <div className="scenara-card p-5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Net Shift
                </span>
                <div className="text-3xl font-extrabold text-emerald-600 mt-1">
                  {evolutionPoints.length >= 2 ? (netShift > 0 ? `+${netShift}%` : `${netShift}%`) : '--'}
                </div>
                <span className="text-[11px] text-emerald-700 font-medium">
                  {evolutionPoints.length >= 2 ? 'Trajectory from R1' : 'Needs 2+ completed rounds'}
                </span>
              </div>
            </div>

            {/* Opinion Evolution Line Chart & Key Takeaways */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Chart (8 cols) */}
              <div className="lg:col-span-8 scenara-card p-6 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                  Opinion Evolution (Rounds 1–{Math.max(1, currentRound)})
                </h3>
                <OpinionEvolutionChart data={evolutionPoints} />
              </div>

              {/* Key Takeaways (4 cols) */}
              <div className="lg:col-span-4 scenara-card p-6 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 tracking-tight">Key Takeaways</h3>
                <ul className="space-y-3 text-xs text-slate-700 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 flex-shrink-0" />
                    <span>
                      {hasCompletedRound
                        ? `After Round ${latestCompletedRoundNumber}, support sits at ${supportPct}% (${supportCount} of ${completedSentiments.length} agents).`
                        : 'Agent stance percentages will appear once Round 1 completes.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-1.5 flex-shrink-0" />
                    <span>{activeAgents.length} agents are interacting across {activeRelationships.length} social connections.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 flex-shrink-0" />
                    <span>Simulation is in status <strong>{simStatus}</strong> on round {currentRound} of {totalRounds}.</span>
                  </li>
                  {reportResult?.keyFrictionPoints && Array.isArray(reportResult.keyFrictionPoints) && reportResult.keyFrictionPoints.length > 0 && (
                    <li className="flex items-start gap-2.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mt-1.5 flex-shrink-0" />
                      <span>Primary objection detected: {reportResult.keyFrictionPoints[0].topic || 'Topic friction'}.</span>
                    </li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* ==================================================================== */}
        {/* TAB 5: SIMULATION REPORT (Standalone Executive Intelligence Report)   */}
        {/* ==================================================================== */}
        {activeTab === 'report' && (
          <div className="max-w-5xl mx-auto space-y-8">
            {/* Screen-only Report Action Bar (hidden when printing PDF) */}
            <div className="print:hidden flex items-center justify-between gap-4 pb-3 border-b border-slate-200">
              <button
                type="button"
                onClick={() => handleTabChange('cockpit')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-lg hover:bg-white border border-transparent hover:border-slate-200 transition-colors"
              >
                <ArrowRight className="w-3.5 h-3.5 rotate-180" />
                <span>Back to Simulation</span>
              </button>
              <div className="flex items-center gap-2">
                {reportResult && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="btn-primary text-xs py-2 px-4"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </button>
                )}
              </div>
            </div>

            {/* Executive Report Masthead (renders in both screen & PDF) */}
            <div className="scenara-card p-7 bg-white border-t-4 border-t-emerald-600 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Image src="/scenara-mark.png" alt="Scenara" width={24} height={24} className="object-contain" />
                  <span className="text-[11px] font-extrabold uppercase tracking-widest text-emerald-700">
                    Scenara Intelligence Report
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {reportResult?.confidenceScore !== undefined && (
                    <span className="text-[10px] font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-full flex items-center gap-1 border border-slate-200">
                      <Sparkles className="w-3 h-3 text-emerald-600" />
                      {(reportResult.confidenceScore * 100).toFixed(0)}% Confidence
                    </span>
                  )}
                  {reportResult?.fullReport?.auditReport && (
                    <span
                      className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${
                        reportResult.fullReport.auditReport.passed
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {reportResult.fullReport.auditReport.passed ? 'Audit Verified' : 'Audit Notices'}
                    </span>
                  )}
                </div>
              </div>

              <div>
                <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  {reportResult?.headline || `${simTitle} — Executive Intelligence Report`}
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  {activeAgents.length} autonomous personas • {totalRounds} deliberation rounds • {messages.length} recorded interactions • ID #{simulationId.slice(0, 8)}
                </p>
              </div>
            </div>

            {!reportResult ? (
              <div className="scenara-card p-12 text-center space-y-3">
                <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-900">Simulation Report Pending</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {simStatus === 'COMPLETED'
                    ? 'Report data is finalizing. Refresh to view the executive intelligence summary.'
                    : `Simulation is currently in status ${simStatus.toLowerCase()} (Round ${currentRound}/${totalRounds}). The comprehensive intelligence report with consensus metrics, friction points, influencer rankings, and strategic recommendations will be generated once all simulation rounds are completed.`}
                </p>
              </div>
            ) : (
              <div className="space-y-8">
                {/* 1. Executive Summary & Primary Recommendation Callout */}
                <div className="scenara-card p-6 space-y-5">
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                      Executive Intelligence Summary
                    </div>
                    <p className="text-sm text-slate-800 leading-relaxed font-medium">
                      {reportResult.executiveSummary}
                    </p>
                  </div>

                  {reportResult.primaryRecommendation && (
                    <div className="p-4 rounded-xl bg-slate-50 border border-emerald-200/60 flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center flex-shrink-0 mt-0.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-700" />
                      </div>
                      <div className="space-y-0.5 text-xs">
                        <span className="font-extrabold text-emerald-800 uppercase tracking-wider text-[10px] block">
                          Primary Strategic Takeaway
                        </span>
                        <p className="text-slate-800 font-semibold">{reportResult.primaryRecommendation}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Consensus & Polarization Key Metrics Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  <div className="scenara-card p-5 space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Final Support</span>
                    <div className="text-2xl font-extrabold text-emerald-600">{supportPct}%</div>
                    <span className="text-[11px] text-slate-500 font-medium">
                      {reportResult.sentimentBreakdown?.initialAvg !== undefined && reportResult.sentimentBreakdown?.finalAvg !== undefined
                        ? `Shift: ${(reportResult.sentimentBreakdown.finalAvg - reportResult.sentimentBreakdown.initialAvg) >= 0 ? '+' : ''}${(reportResult.sentimentBreakdown.finalAvg - reportResult.sentimentBreakdown.initialAvg).toFixed(2)} sentiment`
                        : `${supportCount} supportive agents`}
                    </span>
                  </div>

                  <div className="scenara-card p-5 space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Consensus Index</span>
                    <div className="text-2xl font-extrabold text-slate-900">
                      {reportResult.consensusMetrics?.finalConsensus !== undefined
                        ? reportResult.consensusMetrics.finalConsensus.toFixed(2)
                        : (1 - (reportResult.sentimentBreakdown?.negativePct ?? 30) / 100).toFixed(2)}
                    </div>
                    <span className="text-[11px] text-emerald-700 font-medium">
                      {reportResult.consensusMetrics?.consensusDelta !== undefined
                        ? `Delta: ${reportResult.consensusMetrics.consensusDelta >= 0 ? '+' : ''}${reportResult.consensusMetrics.consensusDelta.toFixed(2)}`
                        : 'Normalized stakeholder agreement'}
                    </span>
                  </div>

                  <div className="scenara-card p-5 space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Polarization</span>
                    <div className="text-2xl font-extrabold text-slate-900">
                      {reportResult.consensusMetrics?.polarizationIndex !== undefined
                        ? reportResult.consensusMetrics.polarizationIndex.toFixed(2)
                        : '0.38'}
                    </div>
                    <span className="text-[11px] text-slate-500 font-medium">
                      Trend: <strong className="text-slate-700">{reportResult.consensusMetrics?.polarizationTrend || 'STABLE'}</strong>
                    </span>
                  </div>

                  <div className="scenara-card p-5 space-y-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Convergence</span>
                    <div className="text-2xl font-extrabold text-emerald-600">
                      {reportResult.sentimentAnalytics?.convergenceTrend || (opposePct > 40 ? 'POLARIZING' : 'CONVERGING')}
                    </div>
                    <span className="text-[11px] text-slate-500 font-medium">Across {totalRounds} multi-agent rounds</span>
                  </div>
                </div>

                {/* 2B. Visual Charts: Initial vs Final Stance & Multi-Round Trajectory */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Initial vs Final Stacked Comparison */}
                  <div className="lg:col-span-5 scenara-card p-6 space-y-5">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Stance Shift (Initial vs. Final)</h3>
                      <p className="text-xs text-slate-500">Comparison of Round 0 baseline against final deliberation stances.</p>
                    </div>

                    {(() => {
                      const initDist = reportResult.sentimentAnalytics?.initialDistribution;
                      const finalDist = reportResult.sentimentAnalytics?.finalDistribution;
                      const rows = [
                        {
                          label: 'Initial (R0)',
                          sup: initDist?.supportivePct ?? supportPct,
                          neu: initDist?.neutralPct ?? neutralPct,
                          opp: initDist?.opposedPct ?? opposePct,
                          avg: initDist?.averageSentiment ?? 0,
                        },
                        {
                          label: 'Final',
                          sup: finalDist?.supportivePct ?? supportPct,
                          neu: finalDist?.neutralPct ?? neutralPct,
                          opp: finalDist?.opposedPct ?? opposePct,
                          avg: finalDist?.averageSentiment ?? 0,
                        },
                      ];
                      return (
                        <div className="space-y-4">
                          {rows.map((row) => (
                            <div key={row.label} className="space-y-1.5">
                              <div className="flex justify-between text-xs font-semibold text-slate-700">
                                <span>{row.label}</span>
                                <span className="text-slate-500">
                                  Avg Sentiment: <strong className="text-slate-900">{row.avg >= 0 ? `+${row.avg.toFixed(2)}` : row.avg.toFixed(2)}</strong>
                                </span>
                              </div>
                              <div className="w-full h-5 rounded-lg overflow-hidden flex bg-slate-100 border border-slate-200">
                                {row.sup > 0 && (
                                  <div
                                    className="bg-emerald-500 h-full flex items-center justify-center text-[10px] font-bold text-white"
                                    style={{ width: `${row.sup}%` }}
                                    title={`Supportive: ${row.sup}%`}
                                  >
                                    {row.sup >= 14 ? `${Math.round(row.sup)}%` : ''}
                                  </div>
                                )}
                                {row.neu > 0 && (
                                  <div
                                    className="bg-slate-400 h-full flex items-center justify-center text-[10px] font-bold text-white"
                                    style={{ width: `${row.neu}%` }}
                                    title={`Neutral: ${row.neu}%`}
                                  >
                                    {row.neu >= 14 ? `${Math.round(row.neu)}%` : ''}
                                  </div>
                                )}
                                {row.opp > 0 && (
                                  <div
                                    className="bg-rose-500 h-full flex items-center justify-center text-[10px] font-bold text-white"
                                    style={{ width: `${row.opp}%` }}
                                    title={`Opposed: ${row.opp}%`}
                                  >
                                    {row.opp >= 14 ? `${Math.round(row.opp)}%` : ''}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}

                          <div className="space-y-1.5 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                            {initDist && (
                              <div className="flex flex-wrap items-center gap-3">
                                <span className="font-semibold text-slate-500 w-20">Initial (R0):</span>
                                <span>{initDist.supportiveCount} supportive</span>
                                <span>· {initDist.neutralCount} neutral</span>
                                <span>· {initDist.opposedCount} opposed</span>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-3">
                              <span className="font-semibold text-slate-700 w-20">Final:</span>
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                                Supportive ({finalDist?.supportiveCount ?? supportCount})
                              </span>
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-sm bg-slate-400" />
                                Neutral ({finalDist?.neutralCount ?? neutralCount})
                              </span>
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                                Opposed ({finalDist?.opposedCount ?? opposeCount})
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Multi-Round Evolution Line Chart */}
                  <div className="lg:col-span-7 scenara-card p-6 space-y-4">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Opinion Trajectory Across Rounds</h3>
                      <p className="text-xs text-slate-500">Round-by-round evolution from R0 baseline through final deliberation.</p>
                    </div>
                    <OpinionEvolutionChart data={reportTrajectoryPoints} />
                  </div>
                </div>

                {/* 2C. Community Clusters Visual Breakdown */}
                {Array.isArray(reportResult.consensusMetrics?.communities) && reportResult.consensusMetrics.communities.length > 0 && (
                  <div className="scenara-card p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Detected Agent Clusters</h3>
                        <p className="text-xs text-slate-500">
                          {reportResult.consensusMetrics.clusterDynamicsNote || 'Ideological and network groupings across the population.'}
                        </p>
                      </div>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 self-start">
                        {reportResult.consensusMetrics.communities.length} Clusters
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {reportResult.consensusMetrics.communities.map((c: any) => {
                        const sharePct = activeAgents.length > 0 ? Math.round((c.memberCount / activeAgents.length) * 100) : 0;
                        const isSup = c.ideologicalStance === 'SUPPORTIVE';
                        const isOpp = c.ideologicalStance === 'OPPOSED';
                        return (
                          <div key={c.communityId} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                {c.clusterName || `Cluster ${c.communityId}`}
                              </span>
                              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                                isSup ? 'bg-emerald-100 text-emerald-800' : isOpp ? 'bg-rose-100 text-rose-800' : 'bg-slate-200 text-slate-700'
                              }`}>
                                {c.memberCount} agents ({sharePct}%)
                              </span>
                            </div>

                            <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${isSup ? 'bg-emerald-500' : isOpp ? 'bg-rose-500' : 'bg-slate-500'}`}
                                style={{ width: `${sharePct}%` }}
                              />
                            </div>

                            <div className="flex items-center justify-between text-[11px] text-slate-600">
                              <span>
                                Avg Sentiment: <strong className="text-slate-900">{c.averageSentiment >= 0 ? `+${c.averageSentiment.toFixed(2)}` : c.averageSentiment.toFixed(2)}</strong>
                              </span>
                              <span>
                                Internal Consensus: <strong className="text-slate-900">{c.internalConsensus.toFixed(2)}</strong>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 3. Key Objections & Friction Points (attributing real quotes) */}
                <div className="scenara-card p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Major Objections &amp; Friction Points</h3>
                      <p className="text-xs text-slate-500">Key resistance drivers and verbatim quotes captured from deliberation rounds.</p>
                    </div>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {(reportResult.keyFrictionPoints || []).length} Categories Detected
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {Array.isArray(reportResult.keyFrictionPoints) && reportResult.keyFrictionPoints.length > 0 ? (
                      reportResult.keyFrictionPoints.map((friction: any, idx: number) => (
                        <div key={idx} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                              {friction.category || friction.topic?.replace(/_/g, ' ') || 'Topic Friction'}
                            </span>
                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                              friction.severity === 'CRITICAL' ? 'bg-rose-100 text-rose-800' :
                              friction.severity === 'HIGH' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                            }`}>
                              {friction.severity || 'MEDIUM'}
                            </span>
                          </div>

                          <h4 className="text-xs font-bold text-slate-900">
                            {friction.title || friction.topic?.replace(/_/g, ' ')}
                          </h4>

                          {/* Verbatim quotes */}
                          {Array.isArray(friction.sampleQuotes) && friction.sampleQuotes.length > 0 ? (
                            <div className="space-y-2 pt-2 border-t border-slate-200/60">
                              {friction.sampleQuotes.slice(0, 2).map((quoteItem: any, qIdx: number) => {
                                const quoteText = typeof quoteItem === 'string' ? quoteItem : quoteItem.quote;
                                const author = typeof quoteItem === 'object' && quoteItem.agentName ? `${quoteItem.agentName} (${quoteItem.role})` : null;
                                const isOverlap = typeof quoteItem === 'object' && Boolean(quoteItem.isMultiCategoryOverlap);
                                const alsoCited = typeof quoteItem === 'object' && Array.isArray(quoteItem.alsoCitedInCategories)
                                  ? quoteItem.alsoCitedInCategories
                                  : [];
                                return (
                                  <div key={qIdx} className="text-xs text-slate-600 italic bg-white p-2.5 rounded-lg border border-slate-200/60">
                                    &ldquo;{quoteText}&rdquo;
                                    <div className="flex flex-wrap items-center justify-between gap-1 mt-1 not-italic">
                                      {author && <span className="text-[10px] font-bold text-slate-500">&mdash; {author}</span>}
                                      {isOverlap && (
                                        <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                          Multi-category overlap{alsoCited.length > 0 ? ` (${alsoCited[0]})` : ''}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : friction.quotes && Array.isArray(friction.quotes) ? (
                            <div className="space-y-1.5 pt-2 border-t border-slate-200/60 text-xs text-slate-600 italic">
                              {friction.quotes.slice(0, 2).map((q: string, qIdx: number) => (
                                <p key={qIdx} className="bg-white p-2 rounded border border-slate-200/60">&ldquo;{q}&rdquo;</p>
                              ))}
                            </div>
                          ) : null}

                          <div className="text-[11px] text-slate-500 font-medium pt-1">
                            Impacts <strong>{friction.affectedAgentsCount || friction.agentCount || 1}</strong> persona(s)
                            {typeof friction.independentOccurrencesCount === 'number' && (
                              <span> · <strong>{friction.independentOccurrencesCount}</strong> independent observation(s)</span>
                            )}
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-400 p-4">No critical friction points emerged in this deliberation.</p>
                    )}
                  </div>
                </div>

                {/* 4. Key Influencer Rankings & Social Centrality */}
                {reportResult.influencers && Array.isArray(reportResult.influencers) && reportResult.influencers.length > 0 && (
                  <div className="scenara-card p-6 space-y-4">
                    <div className="pb-3 border-b border-slate-100">
                      <h3 className="text-sm font-bold text-slate-900">Key Stakeholder Influencers</h3>
                      <p className="text-xs text-slate-500">Personas holding the highest network centrality and persuasive sway in discussions.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {reportResult.influencers.slice(0, 4).map((inf: any, idx: number) => (
                        <div key={idx} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-xs flex items-center justify-center">
                              #{idx + 1}
                            </span>
                            {inf.isBridgeAgent && (
                              <span className="text-[9px] font-bold bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded">
                                Cross-Cluster Bridge
                              </span>
                            )}
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-slate-900">{inf.name || inf.agentName}</h4>
                            <p className="text-[11px] text-slate-500 truncate">{inf.role}</p>
                          </div>
                          <div className="text-[10px] space-y-1 text-slate-600 pt-2 border-t border-slate-200/60">
                            <div className="flex justify-between">
                              <span>Archetype:</span>
                              <strong className="text-slate-800">{inf.archetype}</strong>
                            </div>
                            <div className="flex justify-between">
                              <span>Persuasive Impact:</span>
                              <strong className="text-emerald-700">{inf.persuasiveScore !== undefined ? inf.persuasiveScore.toFixed(2) : (inf.persuasiveImpactScore ?? 0.8).toFixed(2)}</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 5. Opinion Evolution & Mind Changers */}
                {reportResult.opinionEvolution && (
                  <div className="scenara-card p-6 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">Opinion Evolution &amp; Mind Changers</h3>
                        <p className="text-xs text-slate-500">Tracking synthetic stakeholders whose core stance shifted due to counter-arguments.</p>
                      </div>
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                        {reportResult.opinionEvolution.totalMindChangers || 0} Mind Changers Detected
                      </span>
                    </div>

                    {Array.isArray(reportResult.opinionEvolution.mindChangers) && reportResult.opinionEvolution.mindChangers.length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {reportResult.opinionEvolution.mindChangers.map((mc: any, idx: number) => (
                          <div key={idx} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-900">{mc.agentName} ({mc.role})</span>
                              <span className="text-[10px] font-bold text-emerald-700">
                                {mc.delta > 0 ? `+${mc.delta.toFixed(2)}` : mc.delta.toFixed(2)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 flex items-center gap-1.5 font-medium">
                              <span className="text-slate-400 line-through">{mc.fromStance}</span>
                              <span>&rarr;</span>
                              <span className="font-bold text-slate-900">{mc.toStance}</span>
                            </div>
                            {mc.precedingInteractions && mc.precedingInteractions[0] && (
                              <p className="text-[10px] text-slate-500 italic bg-white p-2 rounded border border-slate-200/60">
                                Swayed by {mc.precedingInteractions[0].senderName}: &ldquo;{mc.precedingInteractions[0].argumentSnippet}&rdquo;
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">All personas maintained their initial baseline positions throughout this scenario.</p>
                    )}
                  </div>
                )}

                {/* 6. Community Clusters & Subgroup Polarization */}
                {reportResult.consensusMetrics?.communities && Array.isArray(reportResult.consensusMetrics.communities) && reportResult.consensusMetrics.communities.length > 0 && (
                  <div className="scenara-card p-6 space-y-4">
                    <div className="pb-3 border-b border-slate-100">
                      <h3 className="text-sm font-bold text-slate-900">Community Clusters &amp; Social Alignment</h3>
                      <p className="text-xs text-slate-500">Ideological cohesion detected across distinct network sub-communities.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {reportResult.consensusMetrics.communities.map((comm: any, idx: number) => (
                        <div key={idx} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                              Cluster #{comm.communityId + 1}
                            </span>
                            <span className="font-bold text-slate-900">{comm.memberCount} personas</span>
                          </div>
                          <div className="font-bold text-slate-800">{comm.dominantArchetype}</div>
                          <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-200/60 space-y-1">
                            <div className="flex justify-between">
                              <span>Internal Consensus:</span>
                              <strong>{(comm.internalConsensus * 100).toFixed(0)}%</strong>
                            </div>
                            <div className="flex justify-between">
                              <span>Avg Sentiment:</span>
                              <strong>{comm.averageSentiment > 0 ? `+${comm.averageSentiment.toFixed(2)}` : comm.averageSentiment.toFixed(2)}</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 7. Opportunities & Risks */}
                {reportResult.opportunitiesAndRisks && Array.isArray(reportResult.opportunitiesAndRisks) && reportResult.opportunitiesAndRisks.length > 0 && (
                  <div className="scenara-card p-6 space-y-4">
                    <div className="pb-3 border-b border-slate-100">
                      <h3 className="text-sm font-bold text-slate-900">Opportunities, Risks &amp; Blind Spots</h3>
                      <p className="text-xs text-slate-500">Uncovered structural risks and growth vectors from simulated feedback.</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {reportResult.opportunitiesAndRisks.map((item: any, idx: number) => {
                        const isRisk = item.type === 'RISK' || item.type === 'BLIND_SPOT';
                        return (
                          <div key={idx} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                            <div className="flex items-center justify-between">
                              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                                isRisk ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                              }`}>
                                {item.type || (isRisk ? 'RISK' : 'OPPORTUNITY')}
                              </span>
                              <span className="text-[10px] font-bold text-slate-400 uppercase">
                                {item.severityOrPotential || 'MEDIUM'} IMPACT
                              </span>
                            </div>
                            <h4 className="text-xs font-bold text-slate-900">{item.title}</h4>
                            <p className="text-slate-600 leading-relaxed">{item.description}</p>
                            {item.impactedSegment && (
                              <div className="text-[10px] text-slate-500 pt-1">
                                Impacted group: <strong>{item.impactedSegment}</strong>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 8. Actionable Strategic Recommendations */}
                <div className="scenara-card p-6 space-y-4">
                  <div className="pb-3 border-b border-slate-100">
                    <h3 className="text-sm font-bold text-slate-900">Actionable Strategic Recommendations</h3>
                    <p className="text-xs text-slate-500">Data-backed interventions designed to alleviate objections and improve stakeholder adoption.</p>
                  </div>

                  <div className="space-y-3 text-xs text-slate-700">
                    {Array.isArray(reportResult.strategicRecommendations) && reportResult.strategicRecommendations.length > 0 ? (
                      reportResult.strategicRecommendations.map((rec: any, idx: number) => (
                        <div key={idx} className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold text-[10px]">
                                {rec.priority || 'HIGH'} PRIORITY
                              </span>
                              {rec.targetAudience && (
                                <span className="text-[11px] text-slate-500">
                                  Target: <strong>{rec.targetAudience}</strong>
                                </span>
                              )}
                            </div>
                            <p className="text-slate-900 font-bold text-xs">{rec.action || rec.recommendation}</p>
                            {rec.rationale && <p className="text-slate-500 text-[11px] leading-relaxed">{rec.rationale}</p>}
                          </div>
                          {rec.expectedImpact && (
                            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold text-[11px] self-start flex-shrink-0">
                              {rec.expectedImpact}
                            </span>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-400">No specific recommendations recorded.</p>
                    )}
                  </div>
                </div>

                {/* 8B. Market Analysis & Business Model Comparison */}
                {reportResult.fullReport?.marketAnalysis && (
                  <div className="scenara-card p-6 space-y-5">
                    <div className="pb-3 border-b border-slate-100">
                      <h3 className="text-sm font-bold text-slate-900">Market &amp; Business Model Analysis</h3>
                      <p className="text-xs text-slate-600 mt-1">
                        {reportResult.fullReport.marketAnalysis.interestVsPurchaseIntent}
                      </p>
                    </div>

                    {reportResult.fullReport.marketAnalysis.evidenceBreakdown && (
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                          <div className="text-[10px] font-bold uppercase text-slate-500">Model Mentions</div>
                          <div className="text-base font-extrabold text-slate-900 mt-0.5">
                            {reportResult.fullReport.marketAnalysis.evidenceBreakdown.businessModelMentions}
                          </div>
                          <div className="text-[10px] text-slate-500">Topic references (not purchase)</div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                          <div className="text-[10px] font-bold uppercase text-slate-500">Purchase Intent</div>
                          <div className="text-base font-extrabold text-slate-900 mt-0.5">
                            {reportResult.fullReport.marketAnalysis.evidenceBreakdown.purchaseIntentSignals}
                          </div>
                          <div className="text-[10px] text-slate-500">Conditional buy/adopt statements</div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                          <div className="text-[10px] font-bold uppercase text-slate-500">Willingness to Pay</div>
                          <div className="text-base font-extrabold text-slate-900 mt-0.5">
                            {reportResult.fullReport.marketAnalysis.evidenceBreakdown.willingnessToPaySignals}
                          </div>
                          <div className="text-[10px] text-slate-500">Explicit price/budget signals</div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                          <div className="text-[10px] font-bold uppercase text-slate-500">Payment Commitments</div>
                          <div className="text-base font-extrabold text-slate-900 mt-0.5">
                            {reportResult.fullReport.marketAnalysis.evidenceBreakdown.actualPaymentCommitments}
                          </div>
                          <div className="text-[10px] text-slate-500">Synthetic simulation (none)</div>
                        </div>
                      </div>
                    )}

                    {Array.isArray(reportResult.fullReport.marketAnalysis.businessModelComparison) && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase bg-slate-50">
                              <th className="py-2.5 px-4">Business Model</th>
                              <th className="py-2.5 px-4">Model Mentions &amp; Assessment</th>
                              <th className="py-2.5 px-4">Preferred Segments</th>
                              <th className="py-2.5 px-4">Key Risks</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {reportResult.fullReport.marketAnalysis.businessModelComparison.map((bm: any) => (
                              <tr key={bm.model}>
                                <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">{bm.model}</td>
                                <td className="py-3 px-4 text-slate-600">{bm.viabilityAssessment}</td>
                                <td className="py-3 px-4 text-slate-700">{(bm.preferredBySegments || []).join(', ')}</td>
                                <td className="py-3 px-4 text-slate-600">{bm.keyRisks}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* 9. Methodology & Model Limitations */}
                <div className="scenara-card p-6 space-y-3 bg-slate-50/50">
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Confidence Score &amp; Synthetic Limitations
                  </h4>
                  {reportResult.fullReport?.summary?.confidenceExplanation && (
                    <p className="text-xs text-slate-700 font-medium leading-relaxed">
                      {reportResult.fullReport.summary.confidenceExplanation}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    This intelligence report is compiled from stochastic simulations of {activeAgents.length} synthetic personas initialized with demographic, psychometric, and ideological distributions under bounded scenario conditions. Synthetic persona agreement does not constitute real-world market validation.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function SimulationHubPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolvedParams = use(params);
  const simulationId = resolvedParams.id;

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-400">
          <span className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block mr-2" />
          Loading simulation hub...
        </div>
      }
    >
      <SimulationHubInner simulationId={simulationId} />
    </Suspense>
  );
}
