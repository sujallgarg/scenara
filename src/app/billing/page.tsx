'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Coins,
  CheckCircle2,
  CreditCard,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import Header from '@/components/Header';
import { useAppStore } from '@/lib/store';
import { apiFetch } from '@/lib/api-client';

interface Transaction {
  id: string;
  createdAt: string;
  description: string;
  amount: number;
  balanceAfter: number;
  type: string;
  status: string;
}

interface BillingResponse {
  billing: {
    credits: number;
    plan: string;
    planLimits: { maxAgents: number; maxRounds: number };
    transactions: Transaction[];
  };
}

export default function BillingPage() {
  const router = useRouter();
  const { user, setUser } = useAppStore();
  const [loading, setLoading] = useState(true);
  const [credits, setCredits] = useState<number>(user?.credits ?? 0);
  const [plan, setPlan] = useState<string>(user?.plan || 'PRO');
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  useEffect(() => {
    async function loadBilling() {
      try {
        setLoading(true);
        const res = await apiFetch<BillingResponse>('/api/billing');
        if (res.billing) {
          setCredits(res.billing.credits);
          setPlan(res.billing.plan);
          setTransactions(res.billing.transactions || []);

          if (user) {
            setUser({
              ...user,
              credits: res.billing.credits,
              plan: res.billing.plan,
            });
          }
        }
      } catch (err: any) {
        if (err?.message?.includes('401') || err?.message?.toLowerCase().includes('unauthorized')) {
          router.replace('/login');
          return;
        }
        console.warn('Billing API fetch error:', err);
        setTransactions([]);
      } finally {
        setLoading(false);
      }
    }

    loadBilling();
  }, [setUser, user, router]);

  const creditPacks = [
    {
      name: 'Starter Pack',
      credits: 500,
      price: '$29',
      popular: false,
      desc: 'Ideal for testing 2–3 medium scale simulations.',
    },
    {
      name: 'Growth Pack',
      credits: 2500,
      price: '$99',
      popular: true,
      desc: 'Most popular for continuous product & market testing.',
    },
    {
      name: 'Enterprise Pack',
      credits: 10000,
      price: '$299',
      popular: false,
      desc: 'Designed for high-frequency civic & enterprise simulations.',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Billing & Credits"
        subtitle="Manage your subscription, credit wallet, and invoice history"
      />

      <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
        {/* Top Wallet & Plan Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Credit Wallet Card */}
          <div className="scenara-card p-6 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Available Credits
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Coins className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 tracking-tight">
                {credits.toLocaleString()}
              </div>
              <p className="text-xs text-slate-500">
                Supports up to ~{Math.floor(credits / 10)} agent simulation rounds.
              </p>
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center gap-2 text-xs text-emerald-600 font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Auto-refill enabled on low balance</span>
            </div>
          </div>

          {/* Current Subscription Plan Card */}
          <div className="scenara-card p-6 flex flex-col justify-between md:col-span-2">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Active Subscription: {plan}
                </div>
                <h3 className="text-xl font-bold text-slate-900">{plan} Tier — Included with Workspace</h3>
                <p className="text-xs text-slate-500 max-w-md">
                  Pre-launch capacity (30 agents, 3 rounds), live SSE streaming, and priority Groq AI orchestration.
                </p>
              </div>

              <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold self-start">
                Managed Workspace
              </span>
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Account Status: Active</span>
              <span className="font-semibold text-slate-700">Enterprise Access Enabled</span>
            </div>
          </div>
        </div>

        {/* Top-up Credit Packages */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Top-up Credit Packages
            </h2>
            <span className="text-[11px] text-slate-400 font-medium">
              Note: Real payments require payment-provider configuration in production
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {creditPacks.map((pack) => (
              <div
                key={pack.name}
                className={`scenara-card p-6 flex flex-col justify-between relative transition-all ${
                  pack.popular
                    ? 'border-emerald-500 ring-2 ring-emerald-500/10 shadow-sm'
                    : 'hover:border-slate-300'
                }`}
              >
                {pack.popular && (
                  <span className="absolute -top-3 right-6 px-3 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px] uppercase tracking-wider shadow-xs">
                    Popular
                  </span>
                )}

                <div className="space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{pack.name}</h3>
                    <div className="flex items-baseline gap-1 mt-1">
                      <span className="text-2xl font-extrabold text-slate-900">{pack.price}</span>
                      <span className="text-xs text-slate-400">/ one-time</span>
                    </div>
                  </div>
                  <div className="text-xs font-bold text-emerald-600 flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5" />
                    <span>+{pack.credits.toLocaleString()} Simulation Credits</span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">{pack.desc}</p>
                </div>

                <div className="pt-6">
                  <button
                    type="button"
                    disabled
                    title="Payment-provider setup required before activating live checkout"
                    className="w-full py-2 px-4 rounded-xl border border-slate-200 bg-slate-100 text-slate-400 text-xs font-semibold cursor-not-allowed"
                  >
                    Checkout (Provider Setup Req.)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Transaction History Table */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Usage & Transaction History
            </h2>
          </div>

          <div className="scenara-card overflow-hidden">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-400">
                <span className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin inline-block mr-2" />
                Loading ledger history...
              </div>
            ) : transactions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No credit transactions recorded yet. Launch a simulation to see deductions.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-6">Date</th>
                    <th className="py-3 px-6">Description</th>
                    <th className="py-3 px-6">Credit Change</th>
                    <th className="py-3 px-6">Balance After</th>
                    <th className="py-3 px-6 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/50">
                      <td className="py-3.5 px-6 text-slate-500">
                        {tx.createdAt.includes('T')
                          ? new Date(tx.createdAt).toLocaleDateString()
                          : tx.createdAt}
                      </td>
                      <td className="py-3.5 px-6 font-semibold text-slate-900">{tx.description}</td>
                      <td
                        className={`py-3.5 px-6 font-bold ${
                          tx.amount > 0 ? 'text-emerald-600' : 'text-slate-700'
                        }`}
                      >
                        {tx.amount > 0 ? `+${tx.amount}` : tx.amount} Credits
                      </td>
                      <td className="py-3.5 px-6 text-slate-600 font-mono">
                        {tx.balanceAfter}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {tx.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
