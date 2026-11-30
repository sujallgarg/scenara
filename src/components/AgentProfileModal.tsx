'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { X, TrendingUp, TrendingDown, Minus, Brain, Shield, Award, Sparkles, MessageSquare } from 'lucide-react';
import { useAppStore } from '@/lib/store';

export default function AgentProfileModal() {
  const { inspectingAgent, setInspectingAgent } = useAppStore();
  const [activeTab, setActiveTab] = useState<'overview' | 'beliefs' | 'memories' | 'interactions' | 'influence'>('overview');

  if (!inspectingAgent) return null;

  const agent = inspectingAgent;
  const psychometrics = agent.psychometrics || {};
  const demographics = agent.demographics || {};

  const getStanceColor = (sentiment: number) => {
    if (sentiment >= 0.2) return 'text-emerald-700 bg-emerald-50 border-emerald-200';
    if (sentiment <= -0.2) return 'text-rose-700 bg-rose-50 border-rose-200';
    return 'text-slate-700 bg-slate-50 border-slate-200';
  };

  const getStanceIcon = (sentiment: number) => {
    if (sentiment >= 0.2) return <TrendingUp className="w-4 h-4 text-emerald-600" />;
    if (sentiment <= -0.2) return <TrendingDown className="w-4 h-4 text-rose-600" />;
    return <Minus className="w-4 h-4 text-slate-500" />;
  };

  const bigFiveTraits = [
    { label: 'Openness', value: psychometrics.openness ?? 0.75 },
    { label: 'Conscientiousness', value: psychometrics.conscientiousness ?? 0.68 },
    { label: 'Extraversion', value: psychometrics.extraversion ?? 0.54 },
    { label: 'Agreeableness', value: psychometrics.agreeableness ?? 0.62 },
    { label: 'Neuroticism', value: psychometrics.neuroticism ?? 0.35 },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-6 border-b border-slate-100 flex items-start justify-between relative bg-slate-50/50">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 border-2 border-emerald-300 flex items-center justify-center font-bold text-xl text-emerald-800 shadow-sm flex-shrink-0">
              {agent.name.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">{agent.name}</h2>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                  {agent.archetype}
                </span>
                {agent.influenceScore >= 0.65 && (
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-emerald-600" />
                    High Influence
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Age: {demographics.age || 26} • {agent.role} • {demographics.location || 'Metro Area'}
              </p>
            </div>
          </div>

          <button
            onClick={() => setInspectingAgent(null)}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 px-6 gap-6 text-sm font-medium text-slate-500 bg-white">
          {(['overview', 'beliefs', 'memories', 'interactions', 'influence'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`py-3 capitalize border-b-2 transition-all ${
                activeTab === tab
                  ? 'border-emerald-600 text-emerald-800 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {activeTab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Big Five Personality */}
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
                  <Brain className="w-4 h-4 text-emerald-600" />
                  Personality Profile (Big Five)
                </h3>
                <div className="space-y-3">
                  {bigFiveTraits.map((t) => (
                    <div key={t.label}>
                      <div className="flex justify-between text-xs font-medium text-slate-700 mb-1">
                        <span>{t.label}</span>
                        <span className="font-semibold text-slate-900">{t.value.toFixed(2)}</span>
                      </div>
                      <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                          style={{ width: `${Math.round(t.value * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Current Stance & Beliefs */}
              <div className="space-y-4">
                <div className={`p-4 rounded-xl border ${getStanceColor(agent.currentSentiment)}`}>
                  <div className="text-xs font-semibold uppercase tracking-wider mb-1 flex items-center justify-between">
                    <span>Current Stance</span>
                    {getStanceIcon(agent.currentSentiment)}
                  </div>
                  <div className="text-lg font-bold">
                    {agent.currentStance} ({agent.currentSentiment > 0 ? '+' : ''}
                    {agent.currentSentiment.toFixed(2)})
                  </div>
                  <p className="text-xs mt-1 text-slate-600">
                    Stubbornness Index: {(agent.stubbornness * 100).toFixed(0)}% (resistance to contrary arguments)
                  </p>
                </div>

                <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Core Beliefs
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700">
                    {agent.beliefs.map((b, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-emerald-500 font-bold">•</span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'beliefs' && (
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Psychological Motivation & Values</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                  <div className="text-xs font-semibold text-slate-500 uppercase mb-2">Motivations</div>
                  <ul className="space-y-1 text-xs text-slate-700">
                    {(agent.motivations && agent.motivations.length > 0 ? agent.motivations : ['No motivations recorded']).map((m, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        {m}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                  <div className="text-xs font-semibold text-slate-500 uppercase mb-2">Strategic Goals</div>
                  <ul className="space-y-1 text-xs text-slate-700">
                    {(agent.goals && agent.goals.length > 0 ? agent.goals : ['No goals recorded']).map((g, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                        {g}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'memories' && (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Personal Episodic & Social Memories</h3>
              {agent.memories && agent.memories.length > 0 ? (
                <div className="space-y-2 text-xs">
                  {agent.memories.map((mem) => (
                    <div key={mem.id} className="p-3 bg-slate-50 rounded-lg border border-slate-200 flex items-start gap-3">
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px] shrink-0">
                        Round {mem.roundNumber}
                      </span>
                      <div>
                        <span className="font-semibold text-slate-800 capitalize">
                          {mem.category.toLowerCase()} {mem.topic ? `• ${mem.topic.replace(/_/g, ' ')}` : ''}:
                        </span>
                        <p className="text-slate-600 mt-0.5">{mem.content}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-6 text-center rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                  No agent memories recorded yet. Memories are captured as rounds execute.
                </div>
              )}
            </div>
          )}

          {activeTab === 'interactions' && (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Deliberation History</h3>
              {agent.interactions && agent.interactions.length > 0 ? (
                <div className="space-y-2.5">
                  {agent.interactions.map((inter) => (
                    <div key={inter.id} className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800">
                          Round {inter.roundNumber} • {inter.interactionType.replace(/_/g, ' ')}
                          {inter.targetAgentName ? ` with ${inter.targetAgentName}` : ''}
                        </span>
                        {typeof inter.sentimentDelta === 'number' && inter.sentimentDelta !== 0 && (
                          <span className={`font-bold text-[10px] ${inter.sentimentDelta > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {inter.sentimentDelta > 0 ? '+' : ''}{inter.sentimentDelta.toFixed(2)} sentiment
                          </span>
                        )}
                      </div>
                      <p className="text-slate-700">{inter.content}</p>
                      <div className="text-[11px] text-slate-500 pt-1">
                        Rationale: {inter.decisionRationale}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-6 text-center rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                  No deliberations recorded yet for this agent.
                </div>
              )}
            </div>
          )}

          {activeTab === 'influence' && (
            <div className="space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900">Network Centrality & Impact</h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="text-slate-400 uppercase text-[10px] font-bold">Influence Score</div>
                  <div className="text-lg font-bold text-slate-900">
                    {(agent.influenceScore * 10).toFixed(1)} / 10
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="text-slate-400 uppercase text-[10px] font-bold">Network Connections</div>
                  <div className="text-lg font-bold text-slate-900">
                    {agent.connectionCount ?? 0} Connections
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50 flex justify-end">
          <button
            onClick={() => setInspectingAgent(null)}
            className="px-4 py-2 bg-slate-800 text-white rounded-lg text-xs font-semibold hover:bg-slate-900 transition-colors"
          >
            Close Profile
          </button>
        </div>
      </div>
    </div>
  );
}

