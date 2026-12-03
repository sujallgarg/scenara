import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkRateLimit } from './rate-limit';

describe('rate-limit', () => {
  it('allows requests up to limit and blocks excess with retryAfterSeconds', () => {
    const key = `test-rl-${Date.now()}`;
    const r1 = checkRateLimit({ key, limit: 2, windowMs: 10_000 });
    const r2 = checkRateLimit({ key, limit: 2, windowMs: 10_000 });
    const r3 = checkRateLimit({ key, limit: 2, windowMs: 10_000 });

    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);
    assert.equal(r3.allowed, false);
    assert.ok(r3.retryAfterSeconds >= 1);
  });
});
