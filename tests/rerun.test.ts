import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { prisma } from '../src/lib/prisma';
import { generateToken } from '../src/lib/auth';
import { POST as rerunHandler } from '../src/app/api/simulations/[id]/rerun/route';

describe('Simulation Re-Run (1 Free Re-Run Only)', () => {
  let userId = '';
  let token = '';
  let simId = '';

  before(async () => {
    const user = await prisma.user.create({
      data: {
        email: `rerun-test-${Date.now()}@scenara.test`,
        name: 'Rerun Tester',
        passwordHash: 'not-used',
        ideaPasses: 0,
      },
    });
    userId = user.id;
    token = generateToken({ userId: user.id, email: user.email });

    const sim = await prisma.simulation.create({
      data: {
        userId: user.id,
        title: 'Rerun Test Sim',
        scenarioPrompt: 'Testing 1 free rerun limit on a completed simulation.',
        domain: 'Test Domain',
        agentCount: 10,
        totalRounds: 2,
        currentRound: 2,
        status: 'COMPLETED',
        paymentAuthorized: true,
      },
    });
    simId = sim.id;
  });

  after(async () => {
    if (simId) await prisma.simulation.delete({ where: { id: simId } }).catch(() => {});
    if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    await prisma.$disconnect();
  });

  it('allows the 1st re-run for free, blocks 2nd re-run with 402 without a pass, and allows 2nd re-run with a $5 pass', async () => {
    const makeReq = () =>
      new NextRequest(`http://localhost:3000/api/simulations/${simId}/rerun`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });

    // 1st re-run -> FREE
    const res1 = await rerunHandler(makeReq(), { params: Promise.resolve({ id: simId }) });
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.restarted, true);
    assert.equal(data1.usedFreeRerun, true);
    assert.equal(data1.costUsd, 0);
    assert.equal(data1.rerunCount, 1);
    assert.equal(data1.freeRerunsRemaining, 0);

    // Simulate completion again so it can be re-run
    await prisma.simulation.update({ where: { id: simId }, data: { status: 'COMPLETED', currentRound: 2 } });

    // 2nd re-run without Idea Pass -> 402 Payment Required
    const res2 = await rerunHandler(makeReq(), { params: Promise.resolve({ id: simId }) });
    assert.equal(res2.status, 402);

    // Grant 1 Idea Pass -> 2nd re-run succeeds and deducts 1 pass
    await prisma.user.update({ where: { id: userId }, data: { ideaPasses: 1 } });
    const res3 = await rerunHandler(makeReq(), { params: Promise.resolve({ id: simId }) });
    assert.equal(res3.status, 200);
    const data3 = await res3.json();
    assert.equal(data3.usedFreeRerun, false);
    assert.equal(data3.costUsd, 5);
    assert.equal(data3.rerunCount, 2);

    const updatedUser = await prisma.user.findUnique({ where: { id: userId }, select: { ideaPasses: true } });
    assert.equal(updatedUser?.ideaPasses, 0);
  });
});
