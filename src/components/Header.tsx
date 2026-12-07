'use client';

import React from 'react';
import Link from 'next/link';
import { Plus, Coins, Bell, Search } from 'lucide-react';
import { useAppStore } from '@/lib/store';

interface HeaderProps {
  title?: string;
  subtitle?: string;
  badge?: {
    text: string;
    variant?: 'success' | 'warning' | 'info' | 'neutral';
  };
  actions?: React.ReactNode;
}

export default function Header({ title, subtitle, badge, actions }: HeaderProps) {
  const { user } = useAppStore();

  const getBadgeStyle = (variant = 'neutral') => {
    switch (variant) {
      case 'success':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'warning':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'info':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  return (
    <header className="min-h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3 md:py-0 md:h-16 flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between sticky top-0 z-20">
      <div className="flex items-center gap-3 min-w-0">
        {title && (
          <div className="flex items-center gap-2 min-w-0 flex-wrap sm:flex-nowrap">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate max-w-full sm:max-w-md lg:max-w-xl">
              {title}
            </h1>
            {badge && (
              <span
                className={`text-[11px] sm:text-xs font-semibold px-2 sm:px-2.5 py-0.5 rounded-full border shrink-0 ${getBadgeStyle(
                  badge.variant
                )}`}
              >
                {badge.text}
              </span>
            )}
          </div>
        )}
        {subtitle && <p className="text-xs text-slate-500 hidden md:block shrink-0">{subtitle}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
        {actions}

        <Link
          href="/create"
          className="btn-primary whitespace-nowrap text-xs sm:text-sm px-3 py-1.5 sm:px-4 sm:py-2"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>New Simulation</span>
        </Link>
      </div>
    </header>
  );
}

