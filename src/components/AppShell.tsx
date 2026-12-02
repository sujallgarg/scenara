'use client';

import React, { Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import AgentProfileModal from '@/components/AgentProfileModal';

const PUBLIC_ROUTES = new Set(['/', '/login', '/register', '/privacy', '/terms']);

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isPublic = PUBLIC_ROUTES.has(pathname || '/');
  const isStandaloneReport =
    Boolean(pathname?.startsWith('/simulations/')) && searchParams.get('tab') === 'report';

  if (isPublic || isStandaloneReport) {
    return (
      <main className="flex-1 min-h-screen w-full bg-slate-50 print:bg-white">
        {children}
      </main>
    );
  }

  return (
    <div className="flex min-h-screen w-full">
      <div className="print:hidden">
        <Sidebar />
      </div>
      <div className="flex-1 md:ml-64 pt-14 md:pt-0 print:ml-0 print:pt-0 flex flex-col min-h-screen min-w-0">
        <main className="flex-1">{children}</main>
      </div>
      <AgentProfileModal />
    </div>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<main className="flex-1 min-h-screen w-full">{children}</main>}>
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}
