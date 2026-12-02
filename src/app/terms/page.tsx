import Link from 'next/link';

export default function TermsOfServicePage() {
  return (
    <div className="min-h-screen bg-white text-slate-900 px-6 py-16">
      <div className="max-w-3xl mx-auto space-y-6">
        <Link href="/" className="text-xs font-semibold text-emerald-600 hover:text-emerald-700">
          &larr; Back to Scenara
        </Link>
        <h1 className="text-3xl font-bold tracking-tight">Terms of Service</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Scenara provides AI-simulated multi-agent feedback to help founders stress-test product and startup ideas. Simulation outputs are structured analytical previews and do not constitute financial, legal, or guaranteed market advice.
        </p>
        <p className="text-sm text-slate-600 leading-relaxed">
          During the Beta phase, simulations using Scenara&apos;s built-in LLM are limited to 15 AI agents and 2 rounds per session (or up to 100 agents and 3 rounds when using your own verified LLM API). For support, contact{' '}
          <a href="mailto:hello@scenara.ai" className="text-emerald-600 underline">hello@scenara.ai</a>.
        </p>
      </div>
    </div>
  );
}
