'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { useAppStore, SelectedAgent } from '@/lib/store';
import { Users, Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

export default function AgentsIndexPage() {
  const router = useRouter();
  const { setInspectingAgent } = useAppStore();
  const [agents, setAgents] = useState<SelectedAgent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadAgents() {
      try {
        setLoading(true);
        // Fetch all simulations for current user
        const simRes = await apiFetch<{ simulations: { id: string }[] }>('/api/simulations');
        if (simRes.simulations && simRes.simulations.length > 0) {
          // Fetch full simulation details for recent simulations to collect agents
          const allAgents: SelectedAgent[] = [];
          for (const sim of simRes.simulations.slice(0, 3)) {
            try {
              const detailRes = await apiFetch<{ simulation: { agents: any[]; relationships?: any[]; rounds?: any[] } }>(`/api/simulations/${sim.id}`);
              if (detailRes.simulation?.agents) {
                const rels = detailRes.simulation.relationships || [];
                const connCounts = new Map<string, number>();
                for (const r of rels) {
                  connCounts.set(r.sourceAgentId, (connCounts.get(r.sourceAgentId) || 0) + 1);
                  connCounts.set(r.targetAgentId, (connCounts.get(r.targetAgentId) || 0) + 1);
                }
                const rawNameById = new Map<string, string>(detailRes.simulation.agents.map((a: any) => [a.id, a.name]));
                const interMap = new Map<string, NonNullable<SelectedAgent['interactions']>>();
                for (const rnd of detailRes.simulation.rounds || []) {
                  for (const inter of rnd.interactions || []) {
                    const list = interMap.get(inter.senderId) || [];
                    list.push({
                      id: inter.id,
                      roundNumber: rnd.roundNumber,
                      interactionType: inter.interactionType || 'DELIBERATION',
                      content: inter.content || inter.message || '',
                      decisionRationale: inter.decisionRationale || '',
                      sentimentDelta: inter.senderSentimentDelta || inter.recipientSentimentDelta || 0,
                      targetAgentName: inter.recipientId ? rawNameById.get(inter.recipientId) : undefined,
                    });
                    interMap.set(inter.senderId, list);
                  }
                }
                const parsed = detailRes.simulation.agents.map((a: any) => ({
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
                  interactions: interMap.get(a.id) || [],
                }));
                allAgents.push(...parsed);
              }
            } catch {
              // Ignore single simulation fetch errors
            }
          }
          setAgents(allAgents);
        } else {
          setAgents([]);
        }
      } catch (err: any) {
        if (err?.message?.includes('401') || err?.message?.toLowerCase().includes('unauthorized')) {
          router.replace('/login');
          return;
        }
        console.warn('Agents fetch error:', err);
        setAgents([]);
      } finally {
        setLoading(false);
      }
    }

    loadAgents();
  }, [router]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Agent Directory"
        subtitle="Explore synthetic personas generated across your active simulations"
      />

      <div className="p-8 max-w-7xl mx-auto w-full space-y-6">
        {loading ? (
          <div className="scenara-card p-12 text-center text-xs text-slate-400">
            <span className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block mr-2" />
            Loading synthetic agent population...
          </div>
        ) : agents.length === 0 ? (
          <div className="scenara-card p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">No synthetic personas generated yet</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              When you launch a simulation, the Scenara engine generates realistic personas with Big Five psychometrics, unique ideologies, and evolving memories.
            </p>
            <div className="pt-2">
              <Link href="/create" className="btn-primary inline-flex">
                <Plus className="w-3.5 h-3.5" />
                <span>Create Simulation &amp; Generate Agents</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {agents.map((agent) => (
              <button
                key={agent.id}
                onClick={() => setInspectingAgent(agent)}
                className="scenara-card scenara-card-hover p-5 text-left flex flex-col justify-between group cursor-pointer"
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
        )}
      </div>
    </div>
  );
}
