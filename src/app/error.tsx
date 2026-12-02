'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalAppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[App ErrorBoundary]', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="scenara-card p-8 max-w-md w-full text-center space-y-4">
        <div className="text-xs font-extrabold uppercase tracking-wider text-rose-600">
          Unexpected Error
        </div>
        <h1 className="text-lg font-bold text-slate-900">Something went wrong</h1>
        <p className="text-xs text-slate-500 leading-relaxed">
          We encountered an unexpected error while rendering this view. Your simulation data is safe.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="btn-primary text-xs px-4 py-2"
          >
            Try Again
          </button>
          <Link href="/dashboard" className="btn-secondary text-xs px-4 py-2">
            Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
