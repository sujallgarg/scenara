'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  PlayCircle,
  Users,
  FileText,
  Sparkles,
  CreditCard,
  Settings,
  Coins,
  ChevronRight,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { apiFetch, apiLogout } from '@/lib/api-client';

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, setUser, logout } = useAppStore();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close mobile drawer on route navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Keep Render worker awake every 5 minutes while user is active in the app
  useEffect(() => {
    const wakeWorker = () => {
      fetch('/api/worker/wake', { method: 'GET', cache: 'no-store' }).catch(() => {});
    };
    wakeWorker();
    const timer = setInterval(wakeWorker, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (pathname === '/login' || pathname === '/register') return;
    if (user) return;

    async function loadUser() {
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
          });
        }
      } catch {
        // Session expired or unauthenticated
      }
    }
    loadUser();
  }, [user, setUser, pathname]);

  const handleLogout = async () => {
    await apiLogout();
    logout();
    router.replace('/login');
  };

  const navItems = [
    { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Simulations', href: '/simulations', icon: PlayCircle },
    { name: 'Agents', href: '/agents', icon: Users },
    { name: 'Reports', href: '/reports', icon: FileText },
    { name: 'Templates', href: '/templates', icon: Sparkles },
  ];

  const bottomNavItems = [
    { name: 'Billing', href: '/billing', icon: CreditCard },
    { name: 'Settings', href: '/settings', icon: Settings },
  ];

  const isActive = (href: string) => {
    if (href === '/dashboard') return pathname === '/dashboard';
    return pathname.startsWith(href);
  };

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-14 bg-white border-b border-slate-200 z-30 flex items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2">
          <div className="w-7 h-7 relative flex-shrink-0">
            <Image
              src="/scenara-mark.png"
              alt="Scenara Mark"
              width={28}
              height={28}
              className="object-contain rounded-md"
              priority
            />
          </div>
          <span className="font-semibold text-lg tracking-tight text-slate-900">Scenara</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 bg-slate-900/40 z-30"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary Sidebar Navigation"
        className={`w-64 bg-white border-r border-slate-200 flex flex-col h-screen fixed left-0 top-0 z-40 select-none transition-transform duration-200 md:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-6 border-b border-slate-100">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 relative flex-shrink-0">
              <Image
                src="/scenara-mark.png"
                alt="Scenara Mark"
                width={32}
                height={32}
                className="object-contain rounded-md"
                priority
              />
            </div>
            <span className="font-semibold text-xl tracking-tight text-slate-900 group-hover:text-emerald-600 transition-colors">
              Scenara
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close sidebar"
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

      {/* Main Navigation */}
      <div className="flex-1 py-5 px-3 space-y-1 overflow-y-auto">
        <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-3 mb-2">
          Platform
        </div>
        {navItems.map((item) => {
          const active = isActive(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.name}
              href={item.href}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                active
                  ? 'bg-emerald-50 text-emerald-800 font-semibold shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Icon
                className={`w-4 h-4 transition-colors ${
                  active ? 'text-emerald-600' : 'text-slate-400 group-hover:text-slate-600'
                }`}
              />
              <span className="flex-1">{item.name}</span>
              {active && <div className="w-1.5 h-1.5 rounded-full bg-emerald-600" />}
            </Link>
          );
        })}

        <div className="pt-6">
          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-3 mb-2">
            Preferences
          </div>
          {bottomNavItems.map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-emerald-50 text-emerald-800 font-semibold shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon
                  className={`w-4 h-4 transition-colors ${
                    active ? 'text-emerald-600' : 'text-slate-400 group-hover:text-slate-600'
                  }`}
                />
                <span className="flex-1">{item.name}</span>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Idea Allowance Widget */}
      <div className="p-3 mx-3 mb-3 bg-slate-50 rounded-xl border border-slate-200/80">
        <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
          <span className="font-medium flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
            Idea Allowance
          </span>
          <span className="font-semibold text-slate-800">
            {(user?.freeIdeasRemaining ?? 0) > 0
              ? '1 Free'
              : `${user?.paidPassesAvailable ?? 0} Paid`}
          </span>
        </div>
        <div className="text-[11px] text-slate-500 leading-snug">
          {(user?.freeIdeasRemaining ?? 0) > 0
            ? 'Your first idea simulation is free.'
            : (user?.paidPassesAvailable ?? 0) > 0
              ? `${user?.paidPassesAvailable} $5 idea pass(es) ready.`
              : '$5 per additional idea simulation.'}
        </div>
        <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between">
          <span>Pay per idea ($5)</span>
          <Link href="/billing" className="text-emerald-600 hover:underline font-medium">
            {(user?.canSimulate ?? true) ? 'Billing' : 'Unlock ($5)'}
          </Link>
        </div>
      </div>

      {/* User Footer Profile */}
      <div className="p-3 border-t border-slate-100 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-semibold text-sm border border-emerald-200 flex-shrink-0">
          {user?.name ? user.name.slice(0, 2).toUpperCase() : 'SC'}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-slate-900 truncate">{user?.name || 'Account'}</div>
          <div className="text-xs text-slate-400 truncate">{user?.plan || 'Member'}</div>
        </div>
        <div className="flex items-center gap-1">
          <Link
            href="/settings"
            title="Settings"
            aria-label="Settings"
            className="text-slate-400 hover:text-slate-600 p-1"
          >
            <Settings className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            title="Log out"
            aria-label="Log out"
            className="text-slate-400 hover:text-rose-600 p-1 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      </aside>
    </>
  );
}

