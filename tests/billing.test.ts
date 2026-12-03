import { strict as assert } from 'node:assert';
import { describe, it, before, after } from 'node:test';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import {
  IDEA_PRICE_USD,
  validatePlanLimits,
  getIdeaEntitlement,
  authorizeIdeaSimulation,
  purchaseIdeaPasses,
  refundIdeaPassIfNeeded,
} from '../src/lib/billing';
import { GET as billingGetHandler, POST as billingPostHandler } from '../src/app/api/billing/route';
import { generateToken } from '../src/lib/auth';

describe('Pay-Per-Idea Billing (1 Free Idea, then $5/Idea)', () => {
  let userAId: string;
  let userAToken: string;
  let sim1Id: string;
  let sim2Id: string;

  before(async () => {
    const userA = await prisma.user.create({
      data: {
        email: `billing-test-${Date.now()}@test.com`,
        name: 'Billing Test User',
        passwordHash: 'dummy-hash',
        plan: 'PRO',
      },
    });
    userAId = userA.id;
    userAToken = generateToken({ userId: userA.id, email: userA.email });

    const sim1 = await prisma.simulation.create({
      data: {
        userId: userA.id,
        title: 'First Free Idea',
        scenarioPrompt: 'Testing first free idea allowance',
        domain: 'Fintech',
        agentCount: 30,
        totalRounds: 3,
        status: 'DRAFT',
      },
    });
    sim1Id = sim1.id;

    const sim2 = await prisma.simulation.create({
      data: {
        userId: userA.id,
        title: 'Second Paid Idea',
        scenarioPrompt: 'Testing $5 per idea pass',
        domain: 'SaaS',
        agentCount: 30,
        totalRounds: 3,
        status: 'DRAFT',
      },
    });
    sim2Id = sim2.id;
  });

  after(async () => {
    await prisma.passTransaction.deleteMany({ where: { userId: userAId } });
    await prisma.simulation.deleteMany({ where: { userId: userAId } });
    await prisma.user.deleteMany({ where: { id: userAId } });
  });

  it('enforces Beta (15 agents, 2 rounds) and Custom LLM (100 agents, 3 rounds) limits', () => {
    assert.equal(validatePlanLimits('PRO', 15, 2, false).valid, true);
    assert.equal(validatePlanLimits('PRO', 16, 2, false).valid, false);
    assert.equal(validatePlanLimits('PRO', 15, 3, false).valid, false);

    assert.equal(validatePlanLimits('PRO', 100, 3, true).valid, true);
    assert.equal(validatePlanLimits('PRO', 101, 3, true).valid, false);
    assert.equal(validatePlanLimits('PRO', 100, 4, true).valid, false);
  });

  it('allows the 1st idea simulation for free ($0)', async () => {
    const entBefore = await getIdeaEntitlement(userAId);
    assert.equal(entBefore.freeRemaining, 1);
    assert.equal(entBefore.canSimulate, true);

    const res = await authorizeIdeaSimulation({ userId: userAId, simulationId: sim1Id });
    assert.equal(res.success, true);
    assert.equal(res.costUsd, 0);
    assert.equal(res.usedFreeAllowance, true);

    const entAfter = await getIdeaEntitlement(userAId);
    assert.equal(entAfter.freeRemaining, 0);
    assert.equal(entAfter.canSimulate, false);
  });

  it('requires $5 payment for the 2nd idea until a pass is purchased', async () => {
    const blocked = await authorizeIdeaSimulation({ userId: userAId, simulationId: sim2Id });
    assert.equal(blocked.success, false);
    assert.equal(blocked.requiresPayment, true);
    assert.equal(blocked.costUsd, IDEA_PRICE_USD);

    const purchase = await purchaseIdeaPasses({ userId: userAId, quantity: 1 });
    assert.equal(purchase.totalUsd, 5);
    assert.equal(purchase.paidPassesAvailable, 1);
    assert.equal(purchase.totalSpentUsd, 5);

    const allowed = await authorizeIdeaSimulation({ userId: userAId, simulationId: sim2Id });
    assert.equal(allowed.success, true);
    assert.equal(allowed.costUsd, IDEA_PRICE_USD);
    assert.equal(allowed.usedFreeAllowance, false);
  });

  it('refunds $5 idea pass if simulation fails', async () => {
    const refund = await refundIdeaPassIfNeeded({
      userId: userAId,
      simulationId: sim2Id,
      reason: 'Test refund',
    });
    assert.equal(refund.refunded, true);

    const ent = await getIdeaEntitlement(userAId);
    assert.equal(ent.paidPassesAvailable, 1);
  });

  it('GET and POST /api/billing return and update idea passes (local mode) and block direct purchase when Dodo is active', async () => {
    const prevKey = process.env.DODO_PAYMENTS_API_KEY;
    const prevProd = process.env.DODO_PAYMENTS_PRODUCT_ID;
    try {
      // Verify Dodo guard blocks direct client purchase when configured
      process.env.DODO_PAYMENTS_API_KEY = 'test-dodo-key';
      process.env.DODO_PAYMENTS_PRODUCT_ID = 'pdt_test';
      const blockedReq = new NextRequest('http://localhost:3000/api/billing', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${userAToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ quantity: 2 }),
      });
      const blockedRes = await billingPostHandler(blockedReq);
      assert.equal(blockedRes.status, 403);

      // Local fallback mode (when Dodo is not configured)
      process.env.DODO_PAYMENTS_API_KEY = '';
      process.env.DODO_PAYMENTS_PRODUCT_ID = '';

      const postReq = new NextRequest('http://localhost:3000/api/billing', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${userAToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ quantity: 2 }),
      });
      const postRes = await billingPostHandler(postReq);
      assert.equal(postRes.status, 200);
      const postData = await postRes.json();
      assert.equal(postData.totalUsd, 10);

      const getReq = new NextRequest('http://localhost:3000/api/billing', {
        headers: { Authorization: `Bearer ${userAToken}` },
      });
      const getRes = await billingGetHandler(getReq);
      assert.equal(getRes.status, 200);
      const getData = await getRes.json();
      assert.equal(getData.billing.pricePerIdeaUsd, 5);
      assert.equal(getData.billing.paidPassesAvailable, 3);
      assert.equal(getData.billing.totalSpentUsd, 15);
    } finally {
      process.env.DODO_PAYMENTS_API_KEY = prevKey;
      process.env.DODO_PAYMENTS_PRODUCT_ID = prevProd;
    }
  });

  it('handles PENDING, FAILED, and idempotent SETTLED payment states securely', async () => {
    const prevKey = process.env.DODO_PAYMENTS_API_KEY;
    const prevProd = process.env.DODO_PAYMENTS_PRODUCT_ID;
    process.env.DODO_PAYMENTS_API_KEY = '';
    process.env.DODO_PAYMENTS_PRODUCT_ID = '';
    try {
    // 1. Reject invalid quantity (0 or >20)
    const badReq = new NextRequest('http://localhost:3000/api/billing', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'purchase', quantity: -2 }),
    });
    const badRes = await billingPostHandler(badReq);
    assert.equal(badRes.status, 400);

    // 2. Create PENDING payment -> passes & totalSpentUsd must NOT increase yet
    const pendingReq = new NextRequest('http://localhost:3000/api/billing', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create_pending', quantity: 2 }),
    });
    const pendingRes = await billingPostHandler(pendingReq);
    assert.equal(pendingRes.status, 200);
    const pendingData = await pendingRes.json();
    assert.equal(pendingData.status, 'PENDING');

    const entWhilePending = await getIdeaEntitlement(userAId);
    assert.equal(entWhilePending.paidPassesAvailable, 3);
    assert.equal(entWhilePending.totalSpentUsd, 15);

    // 3. Confirm payment -> settles atomically (+2 passes, +$10)
    const confirmReq = new NextRequest('http://localhost:3000/api/billing', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'confirm_payment', txId: pendingData.txId }),
    });
    const confirmRes = await billingPostHandler(confirmReq);
    assert.equal(confirmRes.status, 200);
    const confirmData = await confirmRes.json();
    assert.equal(confirmData.status, 'SETTLED');
    assert.equal(confirmData.paidPassesAvailable, 5);
    assert.equal(confirmData.totalSpentUsd, 25);

    // 4. Duplicate confirm_payment on same txId is idempotent (no double credit!)
    const dupConfirmReq = new NextRequest('http://localhost:3000/api/billing', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'confirm_payment', txId: pendingData.txId }),
    });
    const dupConfirmRes = await billingPostHandler(dupConfirmReq);
    const dupConfirmData = await dupConfirmRes.json();
    assert.equal(dupConfirmData.alreadySettled, true);
    assert.equal(dupConfirmData.paidPassesAvailable, 5);
    assert.equal(dupConfirmData.totalSpentUsd, 25);

    // 5. Failed payment does NOT add passes or increment totalSpentUsd
    const failReq = new NextRequest('http://localhost:3000/api/billing', {
      method: 'POST',
      headers: { Authorization: `Bearer ${userAToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'fail_payment', quantity: 1, reason: 'Card declined' }),
    });
    const failRes = await billingPostHandler(failReq);
    assert.equal(failRes.status, 200);
    const failData = await failRes.json();
    assert.equal(failData.status, 'FAILED');
    assert.equal(failData.paidPassesAvailable, 5);
    assert.equal(failData.totalSpentUsd, 25);
    } finally {
      process.env.DODO_PAYMENTS_API_KEY = prevKey;
      process.env.DODO_PAYMENTS_PRODUCT_ID = prevProd;
    }
  });
});
