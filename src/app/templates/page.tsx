'use client';

import React from 'react';
import Link from 'next/link';
import Header from '@/components/Header';
import { Sparkles, ArrowRight, Package, Scale, TrendingUp } from 'lucide-react';

export default function TemplatesPage() {
  const templates = [
    {
      title: 'Subscription Pricing Sensitivity',
      category: 'Product / Pricing',
      description: 'Simulate user churn and resistance points when testing freemium vs. paid tiers.',
      agents: 30,
      rounds: 3,
      icon: Package,
    },
    {
      title: 'Municipal Policy & Congestion Tax',
      category: 'Civic / Policy',
      description: 'Model commuter backlash, environmental advocacy, and retail merchant opinions.',
      agents: 30,
      rounds: 3,
      icon: Scale,
    },
    {
      title: 'Viral Tokenomics & Crypto Airdrop',
      category: 'Fintech / Market',
      description: 'Test speculator dumping, liquidity incentives, and governance participation.',
      agents: 30,
      rounds: 3,
      icon: TrendingUp,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Simulation Templates"
        subtitle="Pre-configured multi-agent social networks ready to deploy"
      />

      <div className="p-8 max-w-7xl mx-auto w-full space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {templates.map((tpl) => {
            const Icon = tpl.icon;
            return (
              <div
                key={tpl.title}
                className="scenara-card p-6 flex flex-col justify-between hover:border-emerald-300 transition-all"
              >
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      {tpl.category}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 mt-1">{tpl.title}</h3>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">{tpl.description}</p>
                </div>

                <div className="pt-6 flex items-center justify-between border-t border-slate-100 mt-4">
                  <span className="text-[11px] text-slate-400 font-medium">
                    {tpl.agents} agents • {tpl.rounds} rounds
                  </span>
                  <Link
                    href={`/create?prompt=${encodeURIComponent(tpl.description)}&domain=${encodeURIComponent(tpl.category)}&agents=${tpl.agents}&rounds=${tpl.rounds}`}
                    className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
                  >
                    <span>Use Template</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

