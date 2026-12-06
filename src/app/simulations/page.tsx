'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Search,
  ArrowUpRight,
  PlayCircle,
  Clock,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import Header from '@/components/Header';
import { apiFetch } from '@/lib/api-client';
import { useAppStore } from '@/lib/store';

interface SimulationRow {
  id: string;
  title: string;
  domain: string;
  agentCount: number;
  totalRounds: number;
  currentRound: number;
  status: string;
  createdAt: string;
}

export default function SimulationsPage() {
  const router = useRouter();
  const { simulationsCache, setSimulationsCache } = useAppStore();
  const [simulations, setSimulations] = useState<SimulationRow[]>(simulationsCache || []);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [loading, setLoading] = useState(!simulationsCache);

  useEffect(() => {
    async function loadSimulations() {
      try {
        if (!useAppStore.getState().simulationsCache) {
          setLoading(true);
        }
        const res = await apiFetch<{ simulations: SimulationRow[] }>('/api/simulations');
        if (res.simulations) {
          setSimulations(res.simulations);
          setSimulationsCache(res.simulations);
        } else {
          setSimulations([]);
        }
      } catch (err: any) {
        if (err?.status === 401 || err?.message?.toLowerCase().includes('unauthorized')) {
          router.replace('/login');
          return;
        }
        console.warn('Simulations fetch error:', err);
      } finally {
        setLoading(false);
      }
    }

    loadSimulations();
  }, [router, setSimulationsCache]);

  const filtered = simulations.filter((sim) => {
    const matchesSearch =
      sim.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      sim.domain.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus =
      statusFilter === 'All' ||
      (statusFilter === 'Running' && (sim.status === 'RUNNING' || sim.status === 'GENERATING_NETWORK')) ||
      (statusFilter === 'Completed' && sim.status === 'COMPLETED') ||
      (statusFilter === 'Draft' && sim.status === 'DRAFT');
    const matchesType =
      typeFilter === 'All' || sim.domain.toLowerCase().includes(typeFilter.toLowerCase());
    return matchesSearch && matchesStatus && matchesType;
  });

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Simulations"
        subtitle="All your simulations in one place."
      />

      <div className="p-8 max-w-7xl mx-auto w-full space-y-6">
        {/* Top bar with Search and Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 flex-1 max-w-xl">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search simulations or domains..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>

            {/* Status Dropdown */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none"
            >
              <option value="All">All Status</option>
              <option value="Running">Running</option>
              <option value="Completed">Completed</option>
              <option value="Draft">Draft</option>
            </select>

            {/* Type Dropdown */}
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:outline-none"
            >
              <option value="All">All Domains</option>
              <option value="Education">Education</option>
              <option value="Product">Product / Pricing</option>
              <option value="Policy">Policy</option>
              <option value="Market">Market</option>
            </select>
          </div>

          <Link href="/create" className="btn-primary self-start sm:self-auto">
            <Plus className="w-4 h-4" />
            <span>New Simulation</span>
          </Link>
        </div>

        {/* Data Table */}
        <div className="scenara-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">
              <span className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block mr-2" />
              Loading simulations...
            </div>
          ) : simulations.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-800">No simulations launched yet</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Create your first multi-agent simulation to test scenarios, analyze emergent social dynamics, and generate quantitative intelligence reports.
              </p>
              <Link href="/create" className="btn-primary inline-flex mt-2">
                <Plus className="w-3.5 h-3.5" />
                <span>Create First Simulation</span>
              </Link>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-xs text-slate-500">No matching simulations found.</p>
              <button
                onClick={() => {
                  setSearchTerm('');
                  setStatusFilter('All');
                  setTypeFilter('All');
                }}
                className="text-xs text-emerald-600 font-semibold"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3.5 px-6">Simulation</th>
                    <th className="py-3.5 px-6">Domain</th>
                    <th className="py-3.5 px-6">Agents</th>
                    <th className="py-3.5 px-6">Rounds</th>
                    <th className="py-3.5 px-6">Status</th>
                    <th className="py-3.5 px-6">Created</th>
                    <th className="py-3.5 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {filtered.map((sim) => (
                    <tr key={sim.id} className="hover:bg-slate-50/80 transition-colors group">
                      <td className="py-4 px-6">
                        <Link
                          href={`/simulations/${sim.id}`}
                          className="font-bold text-slate-900 group-hover:text-emerald-600 flex items-center gap-2 transition-colors"
                        >
                          <span>{sim.title}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-emerald-600 transition-opacity" />
                        </Link>
                      </td>
                      <td className="py-4 px-6 text-slate-500">{sim.domain}</td>
                      <td className="py-4 px-6 text-slate-600">{sim.agentCount}</td>
                      <td className="py-4 px-6 text-slate-600">{sim.totalRounds}</td>
                      <td className="py-4 px-6">
                        {sim.status === 'RUNNING' || sim.status === 'GENERATING_NETWORK' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Running
                          </span>
                        ) : sim.status === 'COMPLETED' ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                            Completed
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700">
                            {sim.status}
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-6 text-slate-500">
                        {sim.createdAt.includes('T')
                          ? new Date(sim.createdAt).toLocaleDateString()
                          : sim.createdAt}
                      </td>
                      <td className="py-4 px-6 text-right">
                        <Link
                          href={`/simulations/${sim.id}`}
                          className="text-xs font-semibold text-emerald-600 hover:text-emerald-700"
                        >
                          View Hub &rarr;
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
