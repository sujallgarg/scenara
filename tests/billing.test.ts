import { strict as assert } from 'node:assert';
import { describe, it, before, after } from 'node:test';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import {
  calculateCreditCost,
  validatePlanLimits,
  reserveCredits,
  refundCredits,
} from '../src/lib/billing';
import { GET as billingGetHandler } from '../src/app/api/billing/route';
import { generateToken } from '../src/lib/auth';

describe('Billing, Credit Reservations, and Deductions', () => {
  let userAId: string;
  let userAToken: string;
  let simAId: string;
  let lowCreditUserId: string;
  let lowCreditSimId: string;

  before(async () => {
    // 1. Create standard test user with 100 credits
    const userA = await prisma.user.create({
      data: {
        email: `billing-test-${Date.now()}@test.com`,
        name: 'Billing Test User',
        passwordHash: 'dummy-hash',
        credits: 100,
        plan: 'PRO',
      },
    });
    userAId = userA.id;
    userAToken = generateToken({ userId: userA.id, email: userA.email });

    const simA = await prisma.simulation.create({
      data: {
        userId: userA.id,
        title: 'Billing Test Simulation',
        scenarioPrompt: 'Testing automated credit reservations',
        domain: 'Fintech',
        agentCount: 30,
        totalRounds: 6,
        status: 'DRAFT',
      },
    });
    simAId = simA.id;

    // 2. Create user with only 2 credits
    const lowUser = await prisma.user.create({
      data: {
        email: `low-credit-${Date.now()}@test.com`,
        name: 'Low Credit User',
        passwordHash: 'dummy-hash',
        credits: 2,
        plan: 'FREE',
      },
    });
    lowCreditUserId = lowUser.id;

    const lowSim = await prisma.simulation.create({
      data: {
        userId: lowUser.id,
        title: 'Insufficient Balance Sim',
        scenarioPrompt: 'Testing negative balance prevention',
        domain: 'Market',
        agentCount: 50,
        totalRounds: 8,
        status: 'DRAFT',
      },
    });
    lowCreditSimId = lowSim.id;
  });

  after(async () => {
    if (simAId) await prisma.simulation.delete({ where: { id: simAId } }).catch(() => {});
    if (lowCreditSimId) await prisma.simulation.delete({ where: { id: lowCreditSimId } }).catch(() => {});
    if (userAId) await prisma.user.delete({ where: { id: userAId } }).catch(() => {});
    if (lowCreditUserId) await prisma.user.delete({ where: { id: lowCreditUserId } }).catch(() => {});
  });

  it('Calculates credit consumption correctly', () => {
    // 30 agents * 6 rounds = 180 / 10 = 18 credits
    assert.equal(calculateCreditCost(30, 6), 18);
    // 100 agents * 8 rounds = 800 / 10 = 80 credits
    assert.equal(calculateCreditCost(100, 8), 80);
    // Minimum 1 credit
    assert.equal(calculateCreditCost(5, 1), 1);
  });

  it('Validates plan limits correctly', () => {
    // Free plan allows up to 15 agents and 3 rounds
    const invalidFree = validatePlanLimits('FREE', 30, 5);
    assert.equal(invalidFree.valid, false);
    assert.ok(invalidFree.error?.includes('FREE plan supports up to 15 agents'));

    const validFree = validatePlanLimits('FREE', 10, 3);
    assert.equal(validFree.valid, true);

    // Pro plan allows up to 100 agents and 10 rounds
    const validPro = validatePlanLimits('PRO', 100, 8);
    assert.equal(validPro.valid, true);
  });

  it('Reserves credits and records transaction in ledger', async () => {
    const res = await reserveCredits({
      userId: userAId,
      simulationId: simAId,
      agentCount: 30,
      rounds: 6,
    });

    assert.equal(res.success, true);
    assert.equal(res.cost, 18);
    assert.equal(res.balanceAfter, 82); // 100 - 18 = 82

    // Check User record
    const updatedUser = await prisma.user.findUnique({ where: { id: userAId } });
    assert.equal(updatedUser?.credits, 82);

    // Check Simulation record
    const updatedSim = await prisma.simulation.findUnique({ where: { id: simAId } });
    assert.equal(updatedSim?.creditsDeducted, true);
    assert.equal(updatedSim?.creditCost, 18);

    // Check Ledger record
    const tx = await prisma.creditTransaction.findFirst({
      where: { simulationId: simAId },
    });
    assert.ok(tx);
    assert.equal(tx.amount, -18);
    assert.equal(tx.balanceAfter, 82);
    assert.equal(tx.type, 'SIMULATION_RESERVATION');
  });

  it('Prevents duplicate credit deductions for the same simulation', async () => {
    // Attempt duplicate deduction
    const res = await reserveCredits({
      userId: userAId,
      simulationId: simAId,
      agentCount: 30,
      rounds: 6,
    });

    assert.equal(res.success, true);
    assert.equal(res.cost, 18);
    assert.equal(res.balanceAfter, 82); // Balance should remain 82, NOT deducted twice!

    const user = await prisma.user.findUnique({ where: { id: userAId } });
    assert.equal(user?.credits, 82);
  });

  it('Prevents negative balances when user has insufficient credits', async () => {
    // lowCreditUser has 2 credits but needs 40
    const res = await reserveCredits({
      userId: lowCreditUserId,
      simulationId: lowCreditSimId,
      agentCount: 50,
      rounds: 8,
    });

    assert.equal(res.success, false);
    assert.ok(res.error?.includes('supports up to 15 agents') || res.error?.includes('Insufficient credit balance'));

    const user = await prisma.user.findUnique({ where: { id: lowCreditUserId } });
    assert.equal(user?.credits, 2); // Unaltered
  });

  it('Refunds credits cleanly upon failure', async () => {
    const refundRes = await refundCredits({
      userId: userAId,
      simulationId: simAId,
      reason: 'Worker execution timeout in test environment',
    });

    assert.equal(refundRes.success, true);
    assert.equal(refundRes.refundedAmount, 18);

    // Balance should be restored to 100 (82 + 18)
    const user = await prisma.user.findUnique({ where: { id: userAId } });
    assert.equal(user?.credits, 100);

    // Simulation creditsDeducted should be reset
    const sim = await prisma.simulation.findUnique({ where: { id: simAId } });
    assert.equal(sim?.creditsDeducted, false);

    // Refund ledger entry should exist
    const refundTx = await prisma.creditTransaction.findFirst({
      where: { simulationId: simAId, type: 'SIMULATION_REFUND' },
    });
    assert.ok(refundTx);
    assert.equal(refundTx.amount, 18);
    assert.equal(refundTx.balanceAfter, 100);
  });

  it('GET /api/billing returns user credit balance and transaction ledger', async () => {
    const req = new NextRequest('http://localhost:3000/api/billing', {
      headers: {
        Authorization: `Bearer ${userAToken}`,
      },
    });

    const res = await billingGetHandler(req);
    assert.equal(res.status, 200);

    const data = await res.json();
    assert.ok(data.billing);
    assert.equal(data.billing.credits, 100);
    assert.equal(data.billing.plan, 'PRO');
    assert.ok(Array.isArray(data.billing.transactions));
    assert.ok(data.billing.transactions.length >= 2); // reservation + refund
  });

  it('GET /api/billing rejects unauthenticated requests with 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/billing');
    const res = await billingGetHandler(req);
    assert.equal(res.status, 401);
  });
});

