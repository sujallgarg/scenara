import type { Metadata } from 'next';
import './globals.css';
import AppShell from '@/components/AppShell';

export const metadata: Metadata = {
  title: 'Scenara — Before You Build It, Test It.',
  description: 'Simulate a world of 30 diverse AI personalities. Watch them evaluate your startup idea, challenge assumptions, debate possibilities, and reveal insights across 3 rounds.',
  icons: {
    icon: '/favicon.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 min-h-screen antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}

