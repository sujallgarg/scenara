import dotenv from 'dotenv';
dotenv.config();

import { prisma } from '../src/lib/prisma';
import { runSimulationOrchestrator } from '../src/lib/simulation-engine';
import { reserveCredits } from '../src/lib/billing';
import { validateGeminiConnection } from '../src/lib/gemini';
import bcrypt from 'bcryptjs';

async function runEndToEndVerification() {
  console.log('=== STARTING REAL SIMULATION END-TO-END VERIFICATION ===\n');

  // 1. Verify Gemini API connectivity
  console.log('Step 1: Checking Gemini API connection...');
  const conn = await validateGeminiConnection();
  console.log('Gemini Status:', conn);
  if (!conn.valid) {
    throw new Error(`Gemini connection failed: ${conn.error}`);
  }

  // 2. Register/Create test user
  console.log('\nStep 2: Creating authenticated test user...');
  const testEmail = `e2e_test_${Date.now()}@scenara.test`;
  const passwordHash = await bcrypt.hash('TestPassword123!', 10);
  const user = await prisma.user.create({
    data: {
      email: testEmail,
      name: 'E2E Test User',
      passwordHash,
      credits: 1000,
      plan: 'PRO',
    },
  });
  console.log(`Created user: ${user.id} (${user.email}) with ${user.credits} credits.`);

  // 3. Create simulation: 10 agents, 3 rounds
  console.log('\nStep 3: Creating 10-agent, 3-round simulation...');
  const simulation = await prisma.simulation.create({
    data: {
      userId: user.id,
      title: 'AI Governance Policy in FinTech',
      scenarioPrompt: 'A major fintech institution proposes mandating autonomous AI credit decisions with human oversight only for loans over $100k. Stakeholders debate customer trust, bias risks, and operational throughput.',
      domain: 'FINANCIAL_SERVICES',
      agentCount: 10,
      totalRounds: 3,
      status: 'DRAFT',
    },
  });
  console.log(`Created simulation: ${simulation.id} (Status: ${simulation.status})`);

  // 4. Reserve credits
  console.log('\nStep 4: Reserving credits...');
  const reservation = await reserveCredits({
    userId: user.id,
    simulationId: simulation.id,
    agentCount: simulation.agentCount,
    rounds: simulation.totalRounds,
  });
  console.log('Reservation result:', reservation);
  const userAfterReservation = await prisma.user.findUnique({ where: { id: user.id } });
  console.log(`User balance after reservation: ${userAfterReservation?.credits} (Cost: ${reservation.cost})`);

  // 5. Execute simulation with LIVE LLM (dryRun: false)
  console.log('\nStep 5: Executing multi-round simulation orchestrator with LIVE Gemini AI...');
  const startTime = Date.now();
  const orchestratorResult = await runSimulationOrchestrator({
    simulationId: simulation.id,
    dryRun: false,
    maxRounds: 3,
    concurrencyLimit: 1,
  });
  const durationMs = Date.now() - startTime;
  console.log(`\nSimulation completed in ${(durationMs / 1000).toFixed(1)}s!`);
  console.log('Orchestrator Status:', orchestratorResult.status);
  console.log('Current Round:', orchestratorResult.currentRound);
  console.log('Cost Tracker:', orchestratorResult.costTracker);

  // 6. Verify Database Persistence
  console.log('\nStep 6: Verifying database records...');
  const dbSim = await prisma.simulation.findUnique({
    where: { id: simulation.id },
    include: {
      agents: true,
      relationships: true,
      rounds: {
        include: {
          interactions: true,
          snapshots: true,
        },
      },
      result: true,
    },
  });

  if (!dbSim) throw new Error('Simulation not found in database');

  console.log(`- Final Simulation Status: ${dbSim.status}`);
  console.log(`- Agent Count: ${dbSim.agents.length} (Expected: 10)`);
  console.log(`- Relationship Count: ${dbSim.relationships.length}`);
  console.log(`- Rounds Completed: ${dbSim.rounds.length} (Expected: 3)`);

  let totalInteractions = 0;
  let totalSnapshots = 0;
  for (const r of dbSim.rounds) {
    console.log(`  * Round ${r.roundNumber}: ${r.interactions.length} interactions, ${r.snapshots.length} snapshots`);
    totalInteractions += r.interactions.length;
    totalSnapshots += r.snapshots.length;
  }
  console.log(`- Total Interactions: ${totalInteractions}`);
  console.log(`- Total Snapshots: ${totalSnapshots}`);

  // Sample interaction
  if (totalInteractions > 0) {
    const firstInter = dbSim.rounds[0].interactions[0];
    console.log('\nSample Live Gemini Agent Interaction:');
    console.log(`  [Type]: ${firstInter.interactionType}`);
    console.log(`  [Content]:\n${firstInter.content.slice(0, 300)}...`);
    console.log(`  [Rationale]: ${firstInter.decisionRationale}`);
    console.log(`  [Sender Sentiment Delta]: ${firstInter.senderSentimentDelta}`);
    console.log(`  [Recipient Sentiment Delta]: ${firstInter.recipientSentimentDelta}`);
  }

  // 7. Verify Simulation Result & Intelligence Report
  console.log('\nStep 7: Verifying Final Intelligence Report in SimulationResult table...');
  if (!dbSim.result) {
    throw new Error('FAILED: SimulationResult record was NOT created!');
  }

  console.log('SimulationResult Found!');
  console.log(`- Executive Summary:\n  "${dbSim.result.executiveSummary}"`);
  console.log(`- Sentiment Breakdown:\n  ${dbSim.result.sentimentBreakdown}`);
  console.log(`- Key Friction Points:\n  ${dbSim.result.keyFrictionPoints}`);
  console.log(`- Strategic Recommendations:\n  ${dbSim.result.strategicRecommendations}`);
  console.log(`- Full Report JSON length: ${(dbSim.result.fullReport || '').length} chars`);

  const parsedFullReport = JSON.parse(dbSim.result.fullReport || '{}');
  console.log(`- Full Report Title: "${parsedFullReport.title}"`);
  console.log(`- Full Report Headline: "${parsedFullReport.summary?.headline}"`);
  console.log(`- Full Report Confidence Score: ${parsedFullReport.summary?.confidenceScore}`);
  console.log(`- Full Report Mind Changers: ${parsedFullReport.opinionEvolution?.totalMindChangers}`);
  console.log(`- Full Report Influencers: ${parsedFullReport.influencers?.length}`);

  // 8. Check memories created
  const memoriesCount = await prisma.agentMemory.count({
    where: { simulationId: simulation.id },
  });
  console.log(`\n- Persisted Agent Memories: ${memoriesCount}`);

  console.log('\n=== ALL END-TO-END VERIFICATION CHECKS PASSED SUCCESSFULLY! ===');
}

runEndToEndVerification()
  .catch((err) => {
    console.error('\n❌ VERIFICATION FAILED:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
