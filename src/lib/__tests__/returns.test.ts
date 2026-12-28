import { describe, expect, it } from 'vitest';
import { benchmarkValues, cashFlows, periodRate, xirr } from '../portfolio/returns';
import { rebalance } from '../portfolio/rebalance';
import type { PTrade } from '../portfolio';

const tr = (p: Partial<PTrade>): PTrade => ({ id: Math.random().toString(), symbol: 'X', type: 'buy', date: '2025-01-01', qty: 1, price: 100, fee: 0, ...p });

describe('returns', () => {
  it('cash flows by trade type', () => {
    const f = cashFlows([tr({ fee: 1 }), tr({ type: 'sell', date: '2025-02-01', qty: 1, price: 120, fee: 2 }), tr({ type: 'dividend', date: '2025-03-01', qty: 0, price: 5, tax: 0.5 })]);
    expect(f.map((x) => x.amt)).toEqual([-101, 118, 4.5]);
  });
  it('xirr: 100 → 110 in one year = 10%', () => {
    expect(xirr([{ date: '2025-01-01', amt: -100 }], 110, '2026-01-01')).toBeCloseTo(0.1, 4);
  });
  it('xirr: two deposits', () => {
    // 100 at t0 for a year + 100 at half-year; both at 10%/yr → 110 + 100*1.1^0.5
    const end = 110 + 100 * Math.pow(1.1, 0.5);
    expect(xirr([{ date: '2025-01-01', amt: -100 }, { date: '2025-07-02', amt: -100 }], end, '2026-01-01')).toBeCloseTo(0.1, 2);
  });
  it('xirr: null without money in', () => {
    expect(xirr([], 100, '2026-01-01')).toBeNull();
  });
  it('periodRate', () => {
    expect(periodRate(0.21, 182.5)).toBeCloseTo(0.1, 2);
  });
  it('benchmark: buys at that close, sells out', () => {
    const closes = [
      { date: '2025-01-01', close: 10 },
      { date: '2025-01-03', close: 20 },
      { date: '2025-01-05', close: 40 },
    ];
    const v = benchmarkValues([{ date: '2025-01-01', amt: -100 }, { date: '2025-01-03', amt: 100 }], closes, ['2025-01-01', '2025-01-02', '2025-01-03', '2025-01-05']);
    // 10 units → worth 200 on the 3rd, sell 100 → 5 units → 200 on the 5th
    expect(v).toEqual([100, 100, 100, 200]);
  });
  it('benchmark: sells never go below zero units', () => {
    expect(benchmarkValues([{ date: '2025-01-01', amt: 50 }], [{ date: '2025-01-01', close: 10 }], ['2025-01-01'])).toEqual([0]);
  });
});

describe('rebalance', () => {
  it('splits new money to the shortfalls', () => {
    const r = rebalance([{ symbol: 'A', value: 800 }, { symbol: 'B', value: 200 }], { A: 50, B: 50 }, 200);
    const b = Object.fromEntries(r.rows.map((x) => [x.symbol, x.buy]));
    // after = 1200 → B wants 600, has 200 → gap 400 > 200 → all 200 to B
    expect(b).toEqual({ A: 0, B: 200 });
    expect(r.drift).toBeCloseTo(30);
  });
  it('covers every gap when money is enough', () => {
    const r = rebalance([{ symbol: 'A', value: 100 }], { A: 50, B: 50 }, 900);
    const b = Object.fromEntries(r.rows.map((x) => [x.symbol, x.buy]));
    // after = 1000 → A 400, B 500
    expect(b.A).toBeCloseTo(400);
    expect(b.B).toBeCloseTo(500);
  });
  it('untargeted holdings get no money', () => {
    const r = rebalance([{ symbol: 'A', value: 100 }, { symbol: 'C', value: 100 }], { A: 100 }, 100);
    const b = Object.fromEntries(r.rows.map((x) => [x.symbol, x.buy]));
    expect(b).toEqual({ A: 100, C: 0 });
  });
});

import { reasonStats } from '../portfolio/plan';
describe('reasonStats', () => {
  it('counts each sale under its own and its buys\' tags, skips app tags', () => {
    const trades = [
      { id: 'b1', symbol: 'A', type: 'buy', date: '2026-01-01', tags: ['RSI ต่ำ', 'dca:x'] },
      { id: 's1', symbol: 'A', type: 'sell', date: '2026-02-01', tags: ['ถึงเป้า'] },
      { id: 'b2', symbol: 'B', type: 'buy', date: '2026-01-05', tags: ['RSI ต่ำ', 'Bitkub'], account: 'Bitkub' },
      { id: 's2', symbol: 'B', type: 'sell', date: '2026-03-01' },
      { id: 'b3', symbol: 'A', type: 'buy', date: '2026-04-01', tags: ['ตามข่าว'] },
    ];
    const r = reasonStats(trades, [
      { tradeId: 's1', symbol: 'A', date: '2026-02-01', pnl: 10 },
      { tradeId: 's2', symbol: 'B', date: '2026-03-01', pnl: -4 },
    ]);
    expect(r).toEqual([
      { tag: 'RSI ต่ำ', count: 2, wins: 1, pnl: 6 },
      { tag: 'ถึงเป้า', count: 1, wins: 1, pnl: 10 },
    ]);
  });
});
