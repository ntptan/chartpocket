import { describe, expect, it } from 'vitest';
import { divergences } from '../indicators';

// osc dips at bar 3 and bar 12 (pivots with 1 bar left, 3 right)
const osc = [50, 45, 40, 30, 38, 42, 46, 50, 52, 48, 44, 40, 35, 39, 43, 47, 50];
const flat = osc.map(() => 100);

describe('divergences', () => {
  it('regular bull: price lower low, RSI higher low', () => {
    const lows = flat.map((_, i) => (i === 3 ? 90 : i === 12 ? 80 : 100));
    expect(divergences(lows, flat, osc)).toEqual([{ kind: 'bull', from: 3, to: 12 }]);
  });
  it('hidden bull: price higher low, RSI lower low', () => {
    const o = osc.map((v, i) => (i === 12 ? 25 : v));
    const lows = flat.map((_, i) => (i === 3 ? 80 : i === 12 ? 90 : 100));
    expect(divergences(lows, flat, o)).toEqual([{ kind: 'hbull', from: 3, to: 12 }]);
  });
  it('bear and hidden bear on highs', () => {
    const inv = osc.map((v) => 100 - v); // peaks at 3 and 12: 70, 65
    const highs = flat.map((_, i) => (i === 3 ? 110 : i === 12 ? 120 : 100));
    expect(divergences(flat, highs, inv)).toEqual([{ kind: 'bear', from: 3, to: 12 }]);
    const highs2 = flat.map((_, i) => (i === 3 ? 120 : i === 12 ? 110 : 100));
    const inv2 = inv.map((v, i) => (i === 12 ? 75 : v));
    expect(divergences(flat, highs2, inv2)).toEqual([{ kind: 'hbear', from: 3, to: 12 }]);
  });
  it('needs the gap in range and the right side confirmed', () => {
    const lows = flat.map((_, i) => (i === 3 ? 90 : i === 12 ? 80 : 100));
    expect(divergences(lows, flat, osc, { maxGap: 7 })).toEqual([]);
    expect(divergences(lows, flat, osc.slice(0, 14))).toEqual([]);
  });
});
