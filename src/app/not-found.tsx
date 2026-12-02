import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="scenara-card p-8 max-w-md w-full text-center space-y-4">
        <div className="text-4xl font-extrabold text-emerald-600">404</div>
        <h1 className="text-lg font-bold text-slate-900">Page Not Found</h1>
        <p className="text-xs text-slate-500 leading-relaxed">
          The page or simulation you requested does not exist or may have been removed.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link href="/dashboard" className="btn-primary text-xs px-4 py-2">
            Go to Dashboard
          </Link>
          <Link href="/" className="btn-secondary text-xs px-4 py-2">
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
