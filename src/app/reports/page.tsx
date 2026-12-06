'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { FileText, ArrowUpRight, Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useAppStore } from '@/lib/store';

interface SimulationReportItem {
  id: string;
  title: string;
  domain: string;
  agentCount: number;
  totalRounds: number;
  currentRound: number;
  status: string;
  createdAt: string;
}

export default function ReportsIndexPage() {
  const router = useRouter();
  const { simulationsCache, setSimulationsCache } = useAppStore();
  const [completedSims, setCompletedSims] = useState<SimulationReportItem[]>(
    simulationsCache ? simulationsCache.filter((s) => s.status === 'COMPLETED') : []
  );
  const [loading, setLoading] = useState(!simulationsCache);

  useEffect(() => {
    async function loadReports() {
      try {
        if (!useAppStore.getState().simulationsCache) {
          setLoading(true);
        }
        const res = await apiFetch<{ simulations: SimulationReportItem[] }>('/api/simulations');
        if (res.simulations) {
          setSimulationsCache(res.simulations);
          const finished = res.simulations.filter((s) => s.status === 'COMPLETED');
          setCompletedSims(finished);
        } else {
          setCompletedSims([]);
        }
      } catch (err: any) {
        if (err?.status === 401 || err?.message?.toLowerCase().includes('unauthorized')) {
          router.replace('/login');
          return;
        }
        console.warn('Reports fetch error:', err);
      } finally {
        setLoading(false);
      }
    }

    loadReports();
  }, [router, setSimulationsCache]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Simulation Reports"
        subtitle="Executive summaries and quantitative consensus reports"
      />

      <div className="p-8 max-w-7xl mx-auto w-full space-y-4">
        {loading ? (
          <div className="scenara-card p-12 text-center text-xs text-slate-400">
            <span className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block mr-2" />
            Loading completed simulation reports...
          </div>
        ) : completedSims.length === 0 ? (
          <div className="scenara-card p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">No completed simulation reports yet</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Analytical reports containing executive summaries, opinion evolution curves, and friction point clusters are compiled automatically when a simulation completes all rounds.
            </p>
            <div className="pt-2">
              <Link href="/create" className="btn-primary inline-flex">
                <Plus className="w-3.5 h-3.5" />
                <span>Launch First Simulation</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {completedSims.map((sim) => (
              <Link
                key={sim.id}
                href={`/simulations/${sim.id}?tab=report`}
                className="scenara-card scenara-card-hover p-5 flex items-center justify-between group block"
              >
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 group-hover:text-emerald-600 transition-colors">
                      {sim.title} — Executive Intelligence Report
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {new Date(sim.createdAt).toLocaleDateString()} • {sim.agentCount} Agents • {sim.totalRounds} Rounds • {sim.domain}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600">
                  <span>View Full Report</span>
                  <ArrowUpRight className="w-4 h-4" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
