import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import {
  calculateSentimentMetrics,
  computeConsensusScore,
  sentimentToStanceCategory,
  extractFrictionPoints,
  generateIntelligenceReport,
} from '../src/lib/analytics-engine';
import { computeStanceBreakdown } from '../src/lib/sentiment-utils';
import { runSimulationOrchestrator } from '../src/lib/simulation-engine';

describe('Part 2 & 3 — Scoring Accuracy, Stability & Benchmark Evaluation', () => {
  let userId = '';
  const createdSimIds: string[] = [];

  before(async () => {
    const user = await prisma.user.create({
      data: {
        email: `eval-benchmark-${Date.now()}@scenara.test`,
        name: 'Benchmark Evaluator',
        passwordHash: 'not-used',
        ideaPasses: 20,
      },
    });
    userId = user.id;
  });

  after(async () => {
    for (const id of createdSimIds) {
      await prisma.simulation.delete({ where: { id } }).catch(() => {});
    }
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it('Part 2A: Sentiment thresholds, largest-remainder rounding, and consensus/polarization invariants', () => {
    // Boundary thresholds: >= 0.20 SUPPORTIVE, <= -0.20 OPPOSED, else NEUTRAL
    assert.equal(sentimentToStanceCategory(0.20), 'SUPPORTIVE');
    assert.equal(sentimentToStanceCategory(0.199), 'NEUTRAL');
    assert.equal(sentimentToStanceCategory(-0.199), 'NEUTRAL');
    assert.equal(sentimentToStanceCategory(-0.20), 'OPPOSED');

    // 3-way tie: 1 supportive, 1 neutral, 1 opposed -> must sum to exact 100.0%
    const tie = calculateSentimentMetrics([0.5, 0.0, -0.5]);
    assert.equal(Math.round((tie.supportivePct + tie.neutralPct + tie.opposedPct) * 10) / 10, 100.0);
    assert.equal(tie.supportiveCount, 1);
    assert.equal(tie.neutralCount, 1);
    assert.equal(tie.opposedCount, 1);

    // UI breakdown matches thresholds and sums to 100%
    const ui = computeStanceBreakdown([0.5, 0.0, -0.5]);
    assert.equal(ui.supportPct + ui.neutralPct + ui.opposePct, 100);

    // 50/50 extreme polarization: max polarization (1.0), low consensus (0.0)
    const split = calculateSentimentMetrics([0.8, 0.8, -0.8, -0.8]);
    assert.equal(split.polarizationIndex, 1.0);
    const splitConsensus = computeConsensusScore(
      split.standardDeviation,
      split.supportivePct,
      split.opposedPct
    );
    assert.equal(splitConsensus, 0);
  });

  it('Part 2B: Distinguishes independent observations from multi-category overlapping quotes', () => {
    const fps = extractFrictionPoints([
      {
        id: 'int-1',
        round: { roundNumber: 1 },
        sender: { name: 'Maya Lin', role: 'Budget Analyst' },
        content: 'The pricing cost is too high and regulatory compliance law requires an audit.',
        interactionType: 'PUBLIC_BROADCAST',
        decisionRationale: 'Cost and compliance concern.',
      },
      {
        id: 'int-2',
        round: { roundNumber: 1 },
        sender: { name: 'Liam Brooks', role: 'Consumer' },
        content: 'Monthly fee and price feel expensive for everyday users.',
        interactionType: 'PUBLIC_BROADCAST',
        decisionRationale: 'Price sensitivity.',
      },
    ]);

    const economic = fps.find((f) => f.category === 'ECONOMIC_AND_COST');
    const regulatory = fps.find((f) => f.category === 'REGULATORY_AND_LEGAL');
    assert.ok(economic && regulatory);
    assert.equal(economic.independentOccurrencesCount, 2);
    assert.equal(regulatory.independentOccurrencesCount, 0);
    assert.equal(regulatory.sampleQuotes[0]?.isMultiCategoryOverlap, true);
  });

  it('Part 2C: Repeated deterministic runs produce stable structure, exact counts, and passing audits', async () => {
    const runOnce = async (suffix: string) => {
      const sim = await prisma.simulation.create({
        data: {
          userId,
          title: `Stability Check ${suffix}`,
          scenarioPrompt: 'An AI bedside sleep coach hardware device with optional monthly AI subscription.',
          domain: 'Consumer Sleep Hardware & AI',
          agentCount: 10,
          totalRounds: 2,
          status: 'DRAFT',
        },
      });
      createdSimIds.push(sim.id);
      await runSimulationOrchestrator({ simulationId: sim.id, dryRun: true, concurrencyLimit: 5 });
      return generateIntelligenceReport(sim.id, { useLiveLlm: false });
    };

    const rA = await runOnce('A');
    const rB = await runOnce('B');

    assert.equal(rA.auditReport?.passed, true);
    assert.equal(rB.auditReport?.passed, true);
    assert.equal(rA.agentCount, rB.agentCount);
    assert.equal(rA.completedRounds, rB.completedRounds);
    assert.deepEqual(
      rA.marketAnalysis?.businessModelComparison?.map((m) => m.model),
      rB.marketAnalysis?.businessModelComparison?.map((m) => m.model)
    );
  });

  it('Part 3: Startup benchmark dataset vs human rubric evaluation', async () => {
    const benchmarks = [
      {
        title: 'Dream Fulfiller',
        scenarioPrompt:
          'Dream Fulfiller — AI-powered bedside sleep hardware device with optional AI coaching subscription.',
        domain: 'Consumer Sleep Hardware & AI Wellness',
        expectedModelKeyword: 'Hardware',
        humanNote: 'Hardware + optional AI subscription; upfront price & privacy friction expected.',
      },
      {
        title: 'QuickDiag AI',
        scenarioPrompt:
          'QuickDiag AI — Automated symptom triage chatbot advising patients before doctor visits with legal liability.',
        domain: 'Healthcare Clinical Triage AI',
        expectedModelKeyword: 'Subscription',
        humanNote: 'High regulatory, compliance, and clinical trust friction expected.',
      },
      {
        title: 'WarmIntro AI',
        scenarioPrompt:
          'WarmIntro AI — Instagram-first AI networking agent matching startup founders with angel investors.',
        domain: 'Founder-Investor Networking Platform',
        expectedModelKeyword: 'Pay-Per-Introduction',
        humanNote: 'Cold-start liquidity, spam/fake profile risk, and pay-per-intro evaluation expected.',
      },
      {
        title: 'ColdChainPulse',
        scenarioPrompt:
          'ColdChainPulse — B2B SaaS platform monitoring refrigerated fleet telemetry to predict spoilage SLA breaches.',
        domain: 'B2B Cold-Chain Logistics SaaS',
        expectedModelKeyword: 'Subscription',
        humanNote: 'Enterprise SaaS pricing, technical integration feasibility, and ROI scrutiny expected.',
      },
    ];

    let modelMatchCount = 0;
    let auditPassCount = 0;

    for (const b of benchmarks) {
      const sim = await prisma.simulation.create({
        data: {
          userId,
          title: b.title,
          scenarioPrompt: b.scenarioPrompt,
          domain: b.domain,
          agentCount: 10,
          totalRounds: 2,
          status: 'DRAFT',
        },
      });
      createdSimIds.push(sim.id);

      await runSimulationOrchestrator({ simulationId: sim.id, dryRun: true, concurrencyLimit: 5 });
      const report = await generateIntelligenceReport(sim.id, { useLiveLlm: false });

      const models = (report.marketAnalysis?.businessModelComparison || []).map((m) => m.model);
      const modelMatched = models.some((m) => m.includes(b.expectedModelKeyword));
      if (modelMatched) modelMatchCount++;
      if (report.auditReport?.passed) auditPassCount++;

      console.log(
        `[BENCHMARK ${b.title}] audit=${report.auditReport?.passed} | support=${report.sentimentAnalytics.finalDistribution.supportivePct}% | confidence=${report.summary.confidenceScore} | models=${models.join(', ')} | humanBaseline="${b.humanNote}"`
      );
    }

    assert.equal(auditPassCount, benchmarks.length, 'All benchmark reports must pass automated audit');
    assert.equal(modelMatchCount, benchmarks.length, 'All benchmark business models must align with domain');
  });
});
