export const SENTIMENT_SUPPORT_THRESHOLD = 0.2;
export const SENTIMENT_OPPOSE_THRESHOLD = -0.2;

export interface StanceBreakdown {
  total: number;
  supportCount: number;
  neutralCount: number;
  opposeCount: number;
  supportPct: number;
  neutralPct: number;
  opposePct: number;
}

/**
 * Computes agent stance counts and integer percentages using the same
 * [-0.20, +0.20] thresholds as analytics-engine.ts and largest-remainder
 * rounding so supportPct + neutralPct + opposePct === 100 when total > 0.
 */
export function computeStanceBreakdown(sentiments: number[]): StanceBreakdown {
  const total = sentiments.length;
  if (total === 0) {
    return {
      total: 0,
      supportCount: 0,
      neutralCount: 0,
      opposeCount: 0,
      supportPct: 0,
      neutralPct: 0,
      opposePct: 0,
    };
  }

  let supportCount = 0;
  let neutralCount = 0;
  let opposeCount = 0;

  for (const s of sentiments) {
    if (s >= SENTIMENT_SUPPORT_THRESHOLD) supportCount++;
    else if (s <= SENTIMENT_OPPOSE_THRESHOLD) opposeCount++;
    else neutralCount++;
  }

  const raw = [
    (supportCount / total) * 100,
    (neutralCount / total) * 100,
    (opposeCount / total) * 100,
  ];
  const floored = raw.map((v) => Math.floor(v));
  let remainder = 100 - (floored[0] + floored[1] + floored[2]);

  const order = raw
    .map((v, idx) => ({ idx, frac: v - floored[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < remainder; i++) {
    floored[order[i % order.length].idx]++;
  }

  return {
    total,
    supportCount,
    neutralCount,
    opposeCount,
    supportPct: floored[0],
    neutralPct: floored[1],
    opposePct: floored[2],
  };
}
