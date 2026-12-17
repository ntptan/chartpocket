import { describe, expect, it } from 'vitest';
import { rsiLevelPrice, rsiValues, rsiZone } from '../indicators';

const series = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));

describe('rsiLevelPrice (price where the forming bar puts RSI at a level)', () => {
  const closes = series(80, (i) => 100 + 10 * Math.sin(i / 5) + i * 0.1);
  for (const level of [30, 50, 70]) {
    it(`closing the last bar there gives RSI ${level}`, () => {
      const x = rsiLevelPrice(closes, 14, level)!;
      expect(x).toBeGreaterThan(0);
      const r = rsiValues([...closes.slice(0, -1), x], 14);
      expect(r[r.length - 1]!).toBeCloseTo(level, 6);
    });
  }
  it('does not depend on the forming bar itself', () => {
    const a = rsiLevelPrice(closes, 14, 30);
    const b = rsiLevelPrice([...closes.slice(0, -1), 1], 14, 30);
    expect(a).toBeCloseTo(b!, 9);
  });
  it('oversold level sits under the previous close after a rally, above it after a crash', () => {
    const up = series(40, (i) => 100 + i);
    expect(rsiLevelPrice(up, 14, 30)!).toBeLessThan(up[up.length - 2]);
    const down = series(40, (i) => 200 - i * 3);
    expect(rsiLevelPrice(down, 14, 30)!).toBeGreaterThan(down[down.length - 2]);
  });
  it('null when there are too few bars or the level cannot be reached', () => {
    expect(rsiLevelPrice(series(10, (i) => i + 1), 14, 30)).toBeNull();
    // only gains so far: RSI 70 needs a drop that would go below zero? no — but RSI 30 from a steep rally needs a price < 0
    expect(rsiLevelPrice(series(40, (i) => 1 + i * 100), 14, 1)).toBeNull();
  });
});

describe('rsiZone (oversold + overbought for one timeframe)', () => {
  const closes = series(80, (i) => 100 + 10 * Math.sin(i / 5) + i * 0.1);
  it('gives both levels and the state, using the live price as the forming close', () => {
    const z = rsiZone(closes, null, 14, 30, 70)!;
    expect(z.os!).toBeLessThan(z.ob!);
    expect(z.state).toBe(z.rsi <= 30 ? 'os' : z.rsi >= 70 ? 'ob' : null);
    expect(rsiZone(closes, z.os! * 0.99, 14, 30, 70)!.state).toBe('os');
    expect(rsiZone(closes, z.ob! * 1.01, 14, 30, 70)!.state).toBe('ob');
    expect(rsiZone(closes, (z.os! + z.ob!) / 2, 14, 30, 70)!.state).toBeNull();
  });
  it('null with too few bars', () => {
    expect(rsiZone(series(10, (i) => i + 1), null, 14, 30, 70)).toBeNull();
  });
});
