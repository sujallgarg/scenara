'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import AgentProfileModal from '@/components/AgentProfileModal';

const PUBLIC_ROUTES = new Set(['/', '/login', '/register', '/privacy', '/terms']);

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublic = PUBLIC_ROUTES.has(pathname || '/');

  if (isPublic) {
    return <main className="flex-1 min-h-screen w-full">{children}</main>;
  }

  return (
    <div className="flex min-h-screen w-full">
      <Sidebar />
      <div className="flex-1 ml-64 flex flex-col min-h-screen">
        <main className="flex-1">{children}</main>
      </div>
      <AgentProfileModal />
    </div>
  );
}
