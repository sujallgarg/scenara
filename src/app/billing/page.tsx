'use client';

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  CreditCard,
  Sparkles,
  AlertCircle,
  DollarSign,
  Clock,
  XCircle,
} from 'lucide-react';
import Header from '@/components/Header';
import { useAppStore } from '@/lib/store';
import { apiFetch } from '@/lib/api-client';

interface Transaction {
  id: string;
  userName?: string;
  createdAt: string;
  description: string;
  passesDelta: number;
  passesAfter: number;
  amountUsd: number;
  type: string;
  status: string;
}

interface BillingResponse {
  billing: {
    plan: string;
    freeTotal: number;
    freeRemaining: number;
    usedIdeasCount: number;
    paidPassesAvailable: number;
    totalSpentUsd: number;
    pricePerIdeaUsd: number;
    canSimulate: boolean;
    dodoEnabled?: boolean;
    transactions: Transaction[];
  };
}

function BillingPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, setUser } = useAppStore();
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(false);
  const [purchasingQty, setPurchasingQty] = useState<number | null>(null);
  const [pendingTxId, setPendingTxId] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<'IDLE' | 'PENDING' | 'SETTLED' | 'FAILED'>('IDLE');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [freeRemaining, setFreeRemaining] = useState<number>(user?.freeIdeasRemaining ?? 1);
  const [paidPasses, setPaidPasses] = useState<number>(user?.paidPassesAvailable ?? 0);
  const [totalSpentUsd, setTotalSpentUsd] = useState<number>(0);
  const [usedIdeasCount, setUsedIdeasCount] = useState<number>(user?.usedIdeasCount ?? 0);
  const [dodoEnabled, setDodoEnabled] = useState<boolean>(false);
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  const loadBilling = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiFetch<BillingResponse>('/api/billing');
      if (res.billing) {
        setFreeRemaining(res.billing.freeRemaining);
        setPaidPasses(res.billing.paidPassesAvailable);
        setTotalSpentUsd(res.billing.totalSpentUsd ?? 0);
        setUsedIdeasCount(res.billing.usedIdeasCount);
        setDodoEnabled(Boolean(res.billing.dodoEnabled));
        const txList = res.billing.transactions || [];
        setTransactions(txList);

        const txIdParam = searchParams.get('txId');
        const trackedTx = txIdParam ? txList.find((t) => t.id === txIdParam) : null;
        if (trackedTx) {
          setPendingTxId(trackedTx.status === 'PENDING' ? trackedTx.id : null);
          if (trackedTx.status === 'SETTLED') {
            setPaymentStatus('SETTLED');
            setMessage(`Payment completed ($${trackedTx.amountUsd}) — your Idea Pass has been unlocked.`);
            setError(null);
          } else if (trackedTx.status === 'FAILED') {
            setPaymentStatus('FAILED');
            setError('Payment failed or was cancelled — no money was charged and no Idea Passes were added.');
          }
        } else {
          const openPending = txList.find((t) => t.status === 'PENDING');
          if (openPending) {
            setPendingTxId(openPending.id);
            setPaymentStatus((prev) => (prev === 'IDLE' ? 'PENDING' : prev));
          } else {
            setPendingTxId(null);
          }
        }

        const currentUser = useAppStore.getState().user;
        if (currentUser) {
          setUser({
            ...currentUser,
            plan: res.billing.plan,
            freeIdeasRemaining: res.billing.freeRemaining,
            paidPassesAvailable: res.billing.paidPassesAvailable,
            usedIdeasCount: res.billing.usedIdeasCount,
            canSimulate: res.billing.canSimulate,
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
  }, [router, setUser, searchParams]);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  // Reflect external payment gateway callback query params (Dodo Payments ?status=... or ?payment=...)
  useEffect(() => {
    const p = searchParams.get('payment');
    const dodoStatus = searchParams.get('status');
    const txIdParam = searchParams.get('txId');

    if (p === 'success' || p === 'completed') {
      setPaymentStatus('SETTLED');
      setMessage('Payment completed — your Idea Pass has been added and is ready to simulate.');
    } else if (dodoStatus === 'succeeded') {
      setPaymentStatus((prev) => (prev === 'SETTLED' ? 'SETTLED' : 'PENDING'));
      setMessage((prev) =>
        prev || 'Dodo Payments checkout submitted — confirming webhook settlement and unlocking your Idea Pass...'
      );
      if (txIdParam) setPendingTxId(txIdParam);
    } else if (p === 'pending' || dodoStatus === 'processing') {
      setPaymentStatus('PENDING');
      setMessage('Payment is in progress. Your Idea Pass will unlock as soon as payment settles.');
    } else if (p === 'failed' || p === 'cancelled' || dodoStatus === 'failed' || dodoStatus === 'cancelled') {
      setPaymentStatus('FAILED');
      setError('Payment failed or was cancelled — no money was charged and no Idea Passes were added.');
      if (txIdParam) {
        apiFetch('/api/billing', {
          method: 'POST',
          body: JSON.stringify({ action: 'fail_payment', txId: txIdParam, reason: 'Dodo Payments checkout cancelled or failed' }),
        })
          .then(() => loadBilling())
          .catch(() => {});
      }
    }
  }, [searchParams, loadBilling]);

  // Auto-poll while waiting for Dodo webhook settlement
  useEffect(() => {
    if (!dodoEnabled || paymentStatus !== 'PENDING') return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 12) {
        clearInterval(timer);
        return;
      }
      loadBilling();
    }, 2500);
    return () => clearInterval(timer);
  }, [dodoEnabled, paymentStatus, loadBilling]);

  const startDodoCheckout = async (quantity: number) => {
    const checkout = await apiFetch<{
      checkoutUrl: string;
      sessionId: string;
      txId: string;
      totalUsd: number;
    }>('/api/billing/dodo/checkout', {
      method: 'POST',
      body: JSON.stringify({ quantity }),
    });
    setPendingTxId(checkout.txId);
    window.location.href = checkout.checkoutUrl;
  };

  const handleStartPayment = async (quantity: number) => {
    setPurchasing(true);
    setPurchasingQty(quantity);
    setError(null);
    setMessage(null);
    setPaymentStatus('PENDING');
    try {
      if (dodoEnabled) {
        await startDodoCheckout(quantity);
        return;
      }

      const pending = await apiFetch<{
        status: 'PENDING';
        txId: string;
        quantity: number;
        totalUsd: number;
      }>('/api/billing', {
        method: 'POST',
        body: JSON.stringify({ action: 'create_pending', quantity }),
      });
      setPendingTxId(pending.txId);

      // Settle atomically (local/dev mode only)
      try {
        const settled = await apiFetch<{
          status: 'SETTLED';
          txId: string;
          totalUsd: number;
          paidPassesAvailable: number;
        }>('/api/billing', {
          method: 'POST',
          body: JSON.stringify({ action: 'confirm_payment', txId: pending.txId }),
        });

        setPendingTxId(null);
        setPaymentStatus('SETTLED');
        setMessage(
          `Payment completed — added ${quantity} Idea Simulation ${quantity === 1 ? 'Pass' : 'Passes'} ($${settled.totalUsd}).`
        );
        await loadBilling();
      } catch (confirmErr: any) {
        // If server has Dodo enabled while client state hadn't loaded yet, redirect to Dodo checkout
        if (confirmErr?.status === 403) {
          setDodoEnabled(true);
          await startDodoCheckout(quantity);
          return;
        }
        throw confirmErr;
      }
    } catch (err: any) {
      setPaymentStatus('FAILED');
      setError(err?.message || 'Payment failed — no passes were added.');
      await loadBilling();
    } finally {
      setPurchasing(false);
      setPurchasingQty(null);
    }
  };

  const handleConfirmPending = async (txId: string) => {
    setPurchasing(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ totalUsd: number }>('/api/billing', {
        method: 'POST',
        body: JSON.stringify({ action: 'confirm_payment', txId }),
      });
      setPaymentStatus('SETTLED');
      setPendingTxId(null);
      setMessage(`Payment completed ($${res.totalUsd}) — Idea Pass unlocked.`);
      await loadBilling();
    } catch (err: any) {
      setPaymentStatus('FAILED');
      setError(err?.message || 'Failed to settle pending payment.');
    } finally {
      setPurchasing(false);
      setPurchasingQty(null);
    }
  };

  const handleFailPending = async (txId: string) => {
    setPurchasing(true);
    setMessage(null);
    try {
      await apiFetch('/api/billing', {
        method: 'POST',
        body: JSON.stringify({ action: 'fail_payment', txId, reason: 'Payment cancelled or failed by user' }),
      });
      setPaymentStatus('FAILED');
      setPendingTxId(null);
      setError('Payment failed / cancelled — no money was charged and no Idea Passes were added.');
      await loadBilling();
    } catch (err: any) {
      setError(err?.message || 'Failed to record payment cancellation.');
    } finally {
      setPurchasing(false);
      setPurchasingQty(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header
        title="Billing & Idea Passes"
        subtitle="Your first idea simulation is free. Additional ideas are $5 each."
      />

      <div className="p-8 max-w-6xl mx-auto w-full space-y-8">
        {/* Payment Status Banners: In Progress / Completed / Failed */}
        {paymentStatus === 'PENDING' && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2.5 font-medium">
              <Clock className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span>
                <strong>Payment in progress:</strong> Waiting for payment confirmation. Passes unlock automatically once settled.
              </span>
            </div>
            {pendingTxId && !purchasing && (
              <div className="flex items-center gap-2">
                {dodoEnabled ? (
                  <button
                    type="button"
                    onClick={() => loadBilling()}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700"
                  >
                    Refresh Status
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleConfirmPending(pendingTxId)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                  >
                    Complete Payment
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleFailPending(pendingTxId)}
                  className="px-3 py-1.5 rounded-lg border border-rose-200 bg-white text-rose-700 font-semibold hover:bg-rose-50"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {paymentStatus === 'SETTLED' && message && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
            <span>{message}</span>
          </div>
        )}

        {(paymentStatus === 'FAILED' || error) && error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-xs font-medium text-rose-800">
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Top Allowance & Pricing Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Free Idea Card */}
          <div className="scenara-card p-6 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Free Idea Allowance
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 tracking-tight">
                {freeRemaining > 0 ? '1 Free Left' : 'Used'}
              </div>
              <p className="text-xs text-slate-500">
                Every account includes 1 full idea simulation for free. Failed simulations never consume your allowance.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-slate-100 text-xs text-slate-500">
              Ideas simulated so far: <strong className="text-slate-900">{usedIdeasCount}</strong>
            </div>
          </div>

          {/* Paid Passes Card */}
          <div className="scenara-card p-6 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Paid Idea Passes
                </span>
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <CreditCard className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 tracking-tight">
                {paidPasses}
              </div>
              <p className="text-xs text-slate-500">
                Each pass unlocks one complete simulation &amp; intelligence report. Automatically refunded if a simulation fails.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-slate-100 text-xs flex items-center justify-between">
              <span className="font-semibold text-emerald-700">$5 flat per idea</span>
              <span className="text-slate-500">
                Total spent: <strong className="text-slate-900">${totalSpentUsd}</strong>
              </span>
            </div>
          </div>

          {/* Buy Idea Pass Card */}
          <div className="scenara-card p-6 flex flex-col justify-between border-emerald-500 ring-1 ring-emerald-500/20">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
                  Pay Per Idea
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-extrabold text-slate-900 tracking-tight">
                $5 <span className="text-xs font-medium text-slate-500">/ idea</span>
              </div>
              <p className="text-xs text-slate-500">
                No subscriptions or credit math. Pay $5 only when you test a new idea
                {dodoEnabled ? ' via Dodo Payments.' : '.'}
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-slate-100 flex gap-2">
              <button
                type="button"
                disabled={purchasing || loading}
                onClick={() => handleStartPayment(1)}
                className="btn-primary flex-1 text-xs py-2"
              >
                {purchasing && purchasingQty === 1 ? 'Redirecting...' : 'Buy 1 Idea ($5)'}
              </button>
              <button
                type="button"
                disabled={purchasing || loading}
                onClick={() => handleStartPayment(3)}
                className="btn-secondary text-xs py-2 px-3"
              >
                {purchasing && purchasingQty === 3 ? 'Redirecting...' : '3 for $15'}
              </button>
            </div>
          </div>
        </div>

        {/* Transaction History Table (shows SETTLED, PENDING, and FAILED payments) */}
        <div className="scenara-card overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Idea Pass &amp; Payment History</h2>
              <p className="text-[11px] text-slate-500">
                Tracks completed purchases, in-progress payments, failed attempts, and automatic simulation failure refunds.
              </p>
            </div>
            <span className="text-xs text-slate-500">{transactions.length} records</span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading billing history...</div>
          ) : transactions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No paid idea passes recorded yet. Your first idea simulation is free.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50/50">
                    <th className="py-3 px-6">Date</th>
                    <th className="py-3 px-6">User</th>
                    <th className="py-3 px-6">Description</th>
                    <th className="py-3 px-6">Type</th>
                    <th className="py-3 px-6">Passes</th>
                    <th className="py-3 px-6">Amount</th>
                    <th className="py-3 px-6">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {transactions.map((tx) => {
                    const statusBadge =
                      tx.status === 'SETTLED'
                        ? 'bg-emerald-50 text-emerald-700'
                        : tx.status === 'PENDING'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-rose-50 text-rose-700';

                    return (
                      <tr key={tx.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-3.5 px-6 text-slate-500 whitespace-nowrap">
                          {new Date(tx.createdAt).toLocaleString([], {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-3.5 px-6 font-medium text-slate-700 whitespace-nowrap">
                          {tx.userName || user?.name || '—'}
                        </td>
                        <td className="py-3.5 px-6 font-medium text-slate-900">{tx.description}</td>
                        <td className="py-3.5 px-6 text-slate-500">
                          {tx.type === 'PASS_PURCHASE'
                            ? 'Purchase'
                            : tx.type === 'PASS_REFUND'
                              ? 'Refund'
                              : 'Simulation'}
                        </td>
                        <td
                          className={`py-3.5 px-6 font-bold ${
                            tx.passesDelta > 0
                              ? 'text-emerald-600'
                              : tx.passesDelta < 0
                                ? 'text-slate-700'
                                : 'text-slate-400'
                          }`}
                        >
                          {tx.passesDelta > 0 ? `+${tx.passesDelta}` : tx.passesDelta}
                        </td>
                        <td className="py-3.5 px-6 font-semibold text-slate-900">
                          {tx.amountUsd > 0 ? `$${tx.amountUsd}` : '—'}
                        </td>
                        <td className="py-3.5 px-6">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge}`}>
                            {tx.status === 'FAILED' && <XCircle className="w-3 h-3" />}
                            {tx.status === 'PENDING' && <Clock className="w-3 h-3" />}
                            {tx.status === 'SETTLED' && <CheckCircle2 className="w-3 h-3" />}
                            <span>{tx.status === 'SETTLED' ? 'COMPLETED' : tx.status === 'PENDING' ? 'IN PROGRESS' : 'FAILED'}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <BillingPageInner />
    </Suspense>
  );
}
