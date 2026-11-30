import Link from 'next/link';

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900 px-6 py-16">
      <div className="max-w-3xl mx-auto space-y-6">
        <Link href="/" className="text-xs font-semibold text-emerald-600 hover:text-emerald-700">
          &larr; Back to Scenara
        </Link>
        <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Scenara stores only the account credentials, simulation prompts, and simulation results you create inside your workspace. Simulation data is isolated per user account and is never shared across accounts.
        </p>
        <p className="text-sm text-slate-600 leading-relaxed">
          Authentication uses secure HttpOnly session cookies. For privacy inquiries or data deletion requests, contact{' '}
          <a href="mailto:hello@scenara.ai" className="text-emerald-600 underline">hello@scenara.ai</a>.
        </p>
      </div>
    </div>
  );
}
