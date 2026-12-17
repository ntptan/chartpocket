import { describe, expect, it } from 'vitest';
import { divergences } from '../indicators';

// a V at index 10 and a shallower V at 25 (oscillator), with price lower at 25
const vee = (n: number, at: number[], depth: number[]) =>
  Array.from({ length: n }, (_, i) => 50 - Math.max(...at.map((a, k) => Math.max(0, depth[k] - Math.abs(i - a) * 3))));

describe('divergences', () => {
  it('finds a bullish divergence: price lower low, oscillator higher low', () => {
    const osc = vee(40, [10, 25], [30, 20]);
    const lows = vee(40, [10, 25], [10, 15]);
    const highs = lows.map((x) => x + 1);
    expect(divergences(lows, highs, osc)).toEqual([{ kind: 'bull', from: 10, to: 25 }]);
  });

  it('finds a bearish divergence and ignores lows that agree', () => {
    const osc = vee(40, [10, 25], [30, 20]).map((x) => 100 - x); // peaks: 80 then 70
    const highs = vee(40, [10, 25], [10, 15]).map((x) => 100 - x); // price peaks 60 then 65
    const lows = highs.map((x) => x - 1);
    expect(divergences(lows, highs, osc)).toEqual([{ kind: 'bear', from: 10, to: 25 }]);
  });

  it('waits for the pivot to be confirmed and skips pivots too close / too far', () => {
    const osc = vee(28, [10, 25], [30, 20]); // only 2 bars after the second low
    const lows = vee(28, [10, 25], [10, 15]);
    expect(divergences(lows, lows, osc)).toEqual([]);
    const far = vee(120, [10, 100], [30, 20]);
    expect(divergences(vee(120, [10, 100], [10, 15]), far, far)).toEqual([]);
  });
});

describe('divergences on a flat floor', () => {
  it('ignores rounding noise (Stoch RSI pinned at 0)', () => {
    const osc = Array.from({ length: 40 }, (_, i) => (i < 8 || (i > 14 && i < 22) || i > 28 ? 50 : i < 22 ? 0 : 7e-14));
    const lows = Array.from({ length: 40 }, (_, i) => 100 - i);
    expect(divergences(lows, lows, osc).filter((d) => d.kind === 'bull')).toEqual([]);
  });
});
