import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeStanceBreakdown } from './sentiment-utils';

describe('computeStanceBreakdown', () => {
  it('returns zeros for empty array', () => {
    const res = computeStanceBreakdown([]);
    assert.deepEqual(res, {
      total: 0,
      supportCount: 0,
      neutralCount: 0,
      opposeCount: 0,
      supportPct: 0,
      neutralPct: 0,
      opposePct: 0,
    });
  });

  it('uses +/- 0.20 thresholds matching analytics-engine', () => {
    const res = computeStanceBreakdown([0.2, 0.5, 0.19, 0, -0.19, -0.2, -0.8]);
    assert.equal(res.supportCount, 2);
    assert.equal(res.neutralCount, 3);
    assert.equal(res.opposeCount, 2);
    assert.equal(res.supportPct + res.neutralPct + res.opposePct, 100);
  });

  it('guarantees percentages sum to 100 via largest-remainder rounding', () => {
    const res = computeStanceBreakdown([0.5, 0.0, -0.5]);
    assert.equal(res.supportPct + res.neutralPct + res.opposePct, 100);
    assert.equal(res.supportPct, 34);
    assert.equal(res.neutralPct, 33);
    assert.equal(res.opposePct, 33);
  });
});
