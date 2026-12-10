'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Users,
  MessageSquare,
  BarChart3,
  ShieldAlert,
  TrendingUp,
  Briefcase,
  Code2,
  Rocket,
  Layers,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

const AGENT_EXAMPLES = [
  {
    name: 'The Skeptic',
    tag: 'Risk & Assumptions',
    stance: 'Opposed -> Leaning Neutral',
    description: 'Challenges pricing assumptions, hidden switching costs, and optimistic adoption curves.',
  },
  {
    name: 'The Optimist',
    tag: 'Upside & Growth',
    stance: 'Supportive',
    description: 'Identifies underserved use cases, viral distribution hooks, and expansion potential.',
  },
  {
    name: 'The Investor',
    tag: 'Business Viability',
    stance: 'Neutral -> Supportive',
    description: 'Evaluates unit economics, defensibility, retention risk, and market timing.',
  },
  {
    name: 'The Customer',
    tag: 'Real-World Pain',
    stance: 'Leaning Supportive',
    description: 'Focuses on daily workflow friction, ease of onboarding, and willingness to pay.',
  },
  {
    name: 'The Competitor',
    tag: 'Market Defense',
    stance: 'Opposed',
    description: 'Exposes incumbent advantages, distribution moats, and feature parity threats.',
  },
  {
    name: 'The Analyst',
    tag: 'Strategic Trade-Offs',
    stance: 'Neutral',
    description: 'Weighs execution complexity, segment positioning, and go-to-market sequencing.',
  },
];

const AUDIENCES = [
  {
    title: 'Startup Founders',
    description: 'Stress-test positioning, pricing, and core value propositions before committing engineering cycles.',
    icon: Rocket,
  },
  {
    title: 'Indie Hackers',
    description: 'Validate micro-SaaS ideas quickly against skeptical buyers instead of building in an echo chamber.',
    icon: Code2,
  },
  {
    title: 'Entrepreneurs',
    description: 'Uncover operational blind spots, customer objections, and competitive weaknesses early.',
    icon: TrendingUp,
  },
  {
    title: 'Product Managers',
    description: 'Preview how different user segments react to new features, workflows, or packaging changes.',
    icon: Layers,
  },
  {
    title: 'Developers',
    description: 'Turn technical concepts into market-tested product hypotheses with structured feedback.',
    icon: Briefcase,
  },
];

export default function LandingPage() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    apiFetch<{ user: { id: string } }>('/api/auth/me')
      .then((res) => {
        if (res?.user?.id) setIsAuthenticated(true);
      })
      .catch(() => {
        setIsAuthenticated(false);
      });
  }, []);

  const primaryCtaHref = isAuthenticated ? '/dashboard' : '/register';

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Navigation */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <Image
              src="/scenara-mark.png"
              alt="Scenara"
              width={30}
              height={30}
              className="object-contain rounded-md"
              priority
            />
            <span className="font-bold text-lg tracking-tight text-slate-900">Scenara</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-xs font-semibold text-slate-600">
            <a href="#problem" className="hover:text-slate-900 transition-colors">Problem</a>
            <a href="#how-it-works" className="hover:text-slate-900 transition-colors">How It Works</a>
            <a href="#agents" className="hover:text-slate-900 transition-colors">AI Agents</a>
            <a href="#rounds" className="hover:text-slate-900 transition-colors">3 Rounds</a>
            <a href="#report-preview" className="hover:text-slate-900 transition-colors">Report Preview</a>
          </nav>

          <div className="flex items-center gap-3">
            {isAuthenticated ? (
              <Link
                href="/dashboard"
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
              >
                Open Dashboard
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors"
                >
                  Log in
                </Link>
                <Link
                  href="/register"
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
                >
                  Test Your Idea
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* SECTION 1 — HERO */}
        <section id="product" className="border-b border-slate-200 bg-white">
          <div className="max-w-7xl mx-auto px-6 py-16 md:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700">
                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                <span>Pre-Launch Access • 30 AI Agents • 3 Rounds</span>
              </div>

              <div className="space-y-3">
                <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08]">
                  Before You Build It, Test It.
                </h1>
                <p className="text-lg sm:text-xl font-semibold text-slate-700">
                  Your idea deserves more than one AI opinion.
                </p>
              </div>

              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                Simulate a world of diverse AI personalities. Watch them evaluate your startup idea or test your marketing campaign before publishing, challenge assumptions, debate possibilities, and reveal insights before you invest time and money.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href={primaryCtaHref}
                  className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors shadow-sm"
                >
                  <span>Test Your Idea</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <a
                  href="#how-it-works"
                  className="px-5 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <span>Explore How It Works</span>
                </a>
              </div>
            </div>

            {/* Right Side Visual Representation (Illustrative Simulation Preview) */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Illustrative Simulation Preview
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      30-Agent Multi-Round Evaluation
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    3 Rounds
                  </span>
                </div>

                {/* Round Progress Visualization */}
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-white border border-emerald-200">
                    <div className="font-bold text-slate-900">Round 1</div>
                    <div className="text-[11px] text-slate-500">Initial Reactions</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-emerald-200">
                    <div className="font-bold text-slate-900">Round 2</div>
                    <div className="text-[11px] text-slate-500">Peer Debate</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-emerald-500 ring-1 ring-emerald-500/20">
                    <div className="font-bold text-emerald-700">Round 3</div>
                    <div className="text-[11px] text-slate-500">Final Verdict</div>
                  </div>
                </div>

                {/* Illustrative Agent Reactions */}
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-900">The Skeptic • Risk Analyst</div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        &ldquo;Customer acquisition cost could outweigh early subscription margins without clearer retention hooks.&rdquo;
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                      Opposed
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-900">The Customer • Early Adopter</div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        &ldquo;If onboarding takes under two minutes, this replaces three manual tools I pay for today.&rdquo;
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                      Supportive
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-900">The Investor • Seed Partner</div>
                      <p className="text-xs text-slate-600 mt-0.5">
                        &ldquo;After Round 2 debate, tiered team pricing resolves my initial concern on expansion revenue.&rdquo;
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                      Shifted
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2 — THE PROBLEM */}
        <section id="problem" className="border-b border-slate-200 bg-slate-50 py-16 md:py-20">
          <div className="max-w-7xl mx-auto px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">The Problem</div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                Building Without Validation Is Expensive.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Building products nobody wants</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Teams spend months shipping features around unchallenged assumptions before discovering weak demand.
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Depending on limited feedback</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Polite friends or a single agreeable AI prompt rarely surface the sharp objections real buyers raise.
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-white border border-slate-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Discovering critical problems too late</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Pricing friction, trust barriers, and competitor moats are cheapest to uncover before writing production code.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 — HOW SCENARA WORKS */}
        <section id="how-it-works" className="border-b border-slate-200 bg-white py-16 md:py-20">
          <div className="max-w-7xl mx-auto px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">Workflow</div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                How Scenara Works
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                <div className="text-xs font-extrabold text-emerald-700 tracking-wider">01 — SUBMIT YOUR IDEA</div>
                <h3 className="text-base font-bold text-slate-900">Define your scenario</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Describe your startup, product, target audience, and problem.
                </p>
              </div>

              <div className="p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                <div className="text-xs font-extrabold text-emerald-700 tracking-wider">02 — SIMULATE A WORLD</div>
                <h3 className="text-base font-bold text-slate-900">Watch 30 agents debate</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  30 distinct AI agents evaluate your idea through three rounds of reactions, discussions, and final opinions.
                </p>
              </div>

              <div className="p-6 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
                <div className="text-xs font-extrabold text-emerald-700 tracking-wider">03 — DISCOVER INSIGHTS</div>
                <h3 className="text-base font-bold text-slate-900">Review your report</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Get a structured report containing opinions, objections, risks, disagreements, and recommendations.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4 — MEET THE AI AGENTS */}
        <section id="agents" className="border-b border-slate-200 bg-slate-50 py-16 md:py-20">
          <div className="max-w-7xl mx-auto px-6 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-2xl space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Illustrative Agent Personalities
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                  Meet the AI Agents
                </h2>
                <p className="text-sm text-slate-600">
                  Every simulation initializes 30 distinct personas with independent beliefs, memory, and stubbornness—so agents disagree and can change their opinions when challenged.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {AGENT_EXAMPLES.map((agent) => (
                <div key={agent.name} className="p-5 rounded-2xl bg-white border border-slate-200 space-y-2.5 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">{agent.name}</span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {agent.tag}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{agent.description}</p>
                  <div className="pt-1 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                    <RefreshCw className="w-3 h-3" />
                    <span>Illustrative arc: {agent.stance}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 5 — THREE SIMULATION ROUNDS */}
        <section id="rounds" className="border-b border-slate-200 bg-white py-16 md:py-20">
          <div className="max-w-7xl mx-auto px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">Execution Architecture</div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                Three Simulation Rounds
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-2">
                <div className="text-xs font-bold text-slate-400">ROUND 1</div>
                <h3 className="text-base font-bold text-slate-900">Initial Reactions</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Agents independently evaluate your idea based on their individual background, interests, and beliefs.
                </p>
              </div>

              <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-2">
                <div className="text-xs font-bold text-slate-400">ROUND 2</div>
                <h3 className="text-base font-bold text-slate-900">Debate</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Agents review Round 1 arguments, challenge assumptions, and reconsider or strengthen their opinions.
                </p>
              </div>

              <div className="p-6 rounded-2xl border border-slate-200 bg-white space-y-2">
                <div className="text-xs font-bold text-slate-400">ROUND 3</div>
                <h3 className="text-base font-bold text-slate-900">Final Verdict</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Agents provide their final perspectives, belief updates, and concrete recommendations.
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-500 border-l-2 border-slate-300 pl-3">
              Note: Scenara provides a structured multi-agent simulation for decision exploration, not a guarantee of real-world market success.
            </p>
          </div>
        </section>

        {/* SECTION 6 — SIMULATION REPORT PREVIEW */}
        <section id="report-preview" className="border-b border-slate-200 bg-slate-50 py-16 md:py-20">
          <div className="max-w-7xl mx-auto px-6 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-2">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                  Sample Report Preview (Illustrative Layout)
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                  Structured Intelligence From Every Run
                </h2>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 md:p-8 shadow-sm space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">Overall Sentiment</div>
                  <div className="text-base font-bold text-slate-900 mt-1">Measured / Mixed-Positive</div>
                  <div className="text-xs text-slate-500 mt-0.5">Illustrative sample breakdown</div>
                </div>
                <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200">
                  <div className="text-[11px] font-semibold text-emerald-800 uppercase">Positive Opinions</div>
                  <div className="text-xs text-slate-700 mt-1">
                    Strong workflow fit for time-constrained teams and clear onboarding value.
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-rose-50/60 border border-rose-200">
                  <div className="text-[11px] font-semibold text-rose-800 uppercase">Negative Opinions</div>
                  <div className="text-xs text-slate-700 mt-1">
                    Concerns around subscription fatigue and switching effort from incumbent tools.
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Main Objections &amp; Market Concerns
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-700">
                    <li className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <strong>Pricing Friction:</strong> Skeptics questioned flat monthly pricing without a usage-based entry tier.
                    </li>
                    <li className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <strong>Incumbent Response:</strong> Competitor personas flagged low switching barriers unless integrations are native.
                    </li>
                  </ul>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Agent Opinion Changes &amp; Recommendations
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-700">
                    <li className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <strong>Opinion Shifts:</strong> Neutral evaluators shifted supportive in Round 2 after team ROI evidence was introduced.
                    </li>
                    <li className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <strong>Recommendation:</strong> Launch a focused pilot for one narrow vertical before expanding horizontally.
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 7 — WHO IS IT FOR */}
        <section className="border-b border-slate-200 bg-white py-16 md:py-20">
          <div className="max-w-7xl mx-auto px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Audience</div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                Who Is It For?
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {AUDIENCES.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="p-5 rounded-2xl border border-slate-200 bg-slate-50/40 space-y-2.5">
                    <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-800 flex items-center justify-center">
                      <Icon className="w-4 h-4" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION 8 — FINAL CTA */}
        <section className="bg-slate-950 text-white py-16 md:py-20">
          <div className="max-w-4xl mx-auto px-6 text-center space-y-5">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Your Next Big Idea Deserves a Reality Check.
            </h2>
            <p className="text-sm sm:text-base text-slate-300 max-w-xl mx-auto">
              Put your idea in front of 30 AI personalities before you put it in front of the market.
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-3">
              <Link
                href={primaryCtaHref}
                className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-bold inline-flex items-center gap-2 transition-colors"
              >
                <span>Start Your Simulation</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              {!isAuthenticated && (
                <Link
                  href="/login"
                  className="px-6 py-3 rounded-xl border border-slate-700 hover:border-slate-500 text-white text-sm font-semibold transition-colors"
                >
                  Log in to Dashboard
                </Link>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* SECTION 9 — FOOTER */}
      <footer className="bg-white border-t border-slate-200 py-10">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-6">
          <Link href="/" className="flex items-center gap-2">
            <Image
              src="/scenara-mark.png"
              alt="Scenara"
              width={24}
              height={24}
              className="object-contain rounded"
            />
            <span className="font-bold text-sm text-slate-900">Scenara</span>
          </Link>

          <div className="flex flex-wrap items-center justify-center gap-6 text-xs font-medium text-slate-600">
            <a href="#product" className="hover:text-slate-900">Product</a>
            <a href="#how-it-works" className="hover:text-slate-900">How It Works</a>
            <a href="#problem" className="hover:text-slate-900">About</a>
            <a href="/api/contact" className="hover:text-slate-900">hello@scenara.ai</a>
            <Link href="/privacy" className="hover:text-slate-900">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-slate-900">Terms of Service</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
