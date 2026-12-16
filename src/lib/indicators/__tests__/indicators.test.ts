import { describe, expect, it } from 'vitest';
import type { Candle } from '../../../types';
import { atr, bollinger, ema, macd, emaValues, rsi, sma, stochRsi, supertrend, vwap } from '..';

const mk = (closes: number[]): Candle[] =>
  closes.map((c, i) => ({ time: 1_700_000_000 + i * 60, open: c, high: c, low: c, close: c, volume: 1 }));

// Classic Wilder RSI example (StockCharts "RSI" ChartSchool table)
const WILDER = [
  44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0,
  46.03, 46.41, 46.22, 45.64, 46.21, 46.25, 45.71, 46.45, 45.78, 45.35, 44.03, 44.18, 44.22, 44.57, 43.42, 42.66,
  43.13,
];
const WILDER_RSI = [
  70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93, 63.26, 56.06, 62.38, 54.71, 50.42, 39.99, 41.46, 41.87, 45.46,
  37.3, 33.08, 37.77,
];

describe('sma', () => {
  it('averages a sliding window', () => {
    const out = sma(mk([1, 2, 3, 4, 5]), 3);
    expect(out.map((p) => p.value)).toEqual([2, 3, 4]);
    expect(out[0].time).toBe(1_700_000_000 + 2 * 60);
  });
  it('returns nothing when not enough data', () => {
    expect(sma(mk([1, 2]), 3)).toEqual([]);
  });
});

describe('ema', () => {
  it('is seeded with the SMA and uses k = 2/(n+1)', () => {
    const out = ema(mk([2, 4, 6, 8, 10]), 3);
    // seed = (2+4+6)/3 = 4 ; k=0.5 → 6 ; 8
    expect(out.map((p) => p.value)).toEqual([4, 6, 8]);
  });
});

describe('rsi (Wilder)', () => {
  it('matches the reference table within 0.1', () => {
    const out = rsi(mk(WILDER), 14);
    expect(out).toHaveLength(WILDER_RSI.length);
    out.forEach((p, i) => expect(Math.abs(p.value - WILDER_RSI[i])).toBeLessThan(0.1));
  });
  it('is 100 when price only rises and 0 when it only falls', () => {
    expect(rsi(mk([1, 2, 3, 4, 5, 6]), 3).at(-1)!.value).toBe(100);
    expect(rsi(mk([6, 5, 4, 3, 2, 1]), 3).at(-1)!.value).toBe(0);
  });
});

describe('macd', () => {
  it('macd = EMA(fast) - EMA(slow) and signal = EMA(macd)', () => {
    const closes = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 5) * 10 + i * 0.3);
    const out = macd(mk(closes), 12, 26, 9);
    const f = emaValues(closes, 12);
    const s = emaValues(closes, 26);
    expect(out).toHaveLength(80 - 25);
    out.forEach((p, j) => expect(p.macd).toBeCloseTo((f[j + 25] as number) - (s[j + 25] as number), 10));
    const sig = emaValues(out.map((p) => p.macd), 9);
    out.forEach((p, j) => {
      if (sig[j] == null) expect(p.signal).toBeNull();
      else {
        expect(p.signal).toBeCloseTo(sig[j] as number, 10);
        expect(p.hist).toBeCloseTo(p.macd - (sig[j] as number), 10);
      }
    });
  });
});

describe('bollinger', () => {
  it('uses population standard deviation', () => {
    const out = bollinger(mk([2, 4, 4, 4, 5, 5, 7, 9]), 8, 2);
    // mean 5, population sd 2
    expect(out).toHaveLength(1);
    expect(out[0].middle).toBe(5);
    expect(out[0].upper).toBe(9);
    expect(out[0].lower).toBe(1);
  });
});

describe('vwap', () => {
  it('weights typical price by volume and resets each session', () => {
    const c: Candle[] = [
      { time: 0, open: 0, high: 12, low: 8, close: 10, volume: 1 },
      { time: 60, open: 0, high: 22, low: 18, close: 20, volume: 3 },
      { time: 86400, open: 0, high: 6, low: 4, close: 5, volume: 2 },
    ];
    const out = vwap(c);
    expect(out[0].value).toBe(10);
    expect(out[1].value).toBe((10 * 1 + 20 * 3) / 4);
    expect(out[2].value).toBe(5);
  });
});

describe('stochRsi', () => {
  it('stays between 0 and 100 and d is the SMA of k', () => {
    const closes = Array.from({ length: 120 }, (_, i) => 50 + Math.sin(i / 3) * 5 + Math.cos(i / 7) * 3);
    const out = stochRsi(mk(closes));
    expect(out.length).toBeGreaterThan(50);
    for (const p of out) {
      expect(p.k).toBeGreaterThanOrEqual(0);
      expect(p.k).toBeLessThanOrEqual(100);
    }
    const last = out.slice(-3);
    expect(out.at(-1)!.d).toBeCloseTo((last[0].k + last[1].k + last[2].k) / 3, 10);
  });
});

describe('atr / supertrend', () => {
  const mk = (closes: number[]) => closes.map((c, i) => ({ time: i * 60, open: c, high: c + 1, low: c - 1, close: c, volume: 1 }));
  it('ATR of constant 2-wide bars is 2', () => {
    const r = atr(mk(Array(20).fill(10)), 14);
    expect(r).toHaveLength(7);
    expect(r[r.length - 1].value).toBeCloseTo(2);
  });
  it('supertrend flips down when price falls through the band', () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    const down = Array.from({ length: 30 }, (_, i) => 129 - i * 3);
    const r = supertrend(mk([...up, ...down]), 10, 3);
    expect(r[20].up).toBe(true);
    expect(r[20].value).toBeLessThan(up[29]);
    expect(r[r.length - 1].up).toBe(false);
    expect(r[r.length - 1].value).toBeGreaterThan(down[29]);
  });
});
