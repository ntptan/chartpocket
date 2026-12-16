import { describe, expect, it } from 'vitest';
import { computePortfolio, tradeStats, type PTrade } from '..';

let n = 0;
const t = (p: Partial<PTrade> & Pick<PTrade, 'type' | 'date'>): PTrade => ({
  id: `f${++n}`,
  symbol: 'US:AAPL',
  qty: 0,
  price: 0,
  fee: 0,
  createdAt: n,
  ...p,
});

describe('computePortfolio — FIFO', () => {
  const buys = [
    t({ type: 'buy', date: '2026-01-01', qty: 10, price: 100, fee: 10 }), // 101 each
    t({ type: 'buy', date: '2026-02-01', qty: 10, price: 200 }),
  ];

  it('a sell uses the oldest lots first', () => {
    const r = computePortfolio([...buys, t({ type: 'sell', date: '2026-03-01', qty: 15, price: 250 })], 'fifo');
    // 10 × 101 + 5 × 200 = 2010
    expect(r.realized[0].cost).toBeCloseTo(2010, 9);
    expect(r.realized[0].pnl).toBeCloseTo(15 * 250 - 2010, 9);
    const h = r.holdings['US:AAPL'];
    expect(h.qty).toBe(5);
    expect(h.avgCost).toBeCloseTo(200, 9);
    expect(h.totalCost).toBeCloseTo(1000, 9);
  });

  it('average cost stays the default', () => {
    const r = computePortfolio([...buys, t({ type: 'sell', date: '2026-03-01', qty: 15, price: 250 })]);
    expect(r.realized[0].cost).toBeCloseTo(15 * (3010 / 20), 9);
  });

  it('splits scale every lot', () => {
    const r = computePortfolio(
      [...buys, t({ type: 'split', date: '2026-02-15', qty: 2 }), t({ type: 'sell', date: '2026-03-01', qty: 20, price: 150 })],
      'fifo',
    );
    // first lot is now 20 shares at 50.5
    expect(r.realized[0].cost).toBeCloseTo(1010, 9);
    expect(r.holdings['US:AAPL'].avgCost).toBeCloseTo(100, 9);
  });

  it('total realized over a full round trip is the same either way', () => {
    const all = [...buys, t({ type: 'sell', date: '2026-03-01', qty: 7, price: 150 }), t({ type: 'sell', date: '2026-04-01', qty: 13, price: 300 })];
    const sum = (m?: 'avg' | 'fifo') => computePortfolio(all, m).realized.reduce((s, r) => s + r.pnl, 0);
    expect(sum('fifo')).toBeCloseTo(sum('avg'), 9);
  });
});

describe('tradeStats — how the closed trades went', () => {
  const r = computePortfolio([
    t({ type: 'buy', date: '2026-01-01', qty: 10, price: 100 }),
    t({ type: 'sell', date: '2026-01-10', qty: 5, price: 120 }), // +100
    t({ type: 'sell', date: '2026-02-10', qty: 3, price: 90 }), // -30
    t({ type: 'sell', date: '2026-02-20', qty: 2, price: 150 }), // +100
  ]);

  it('win rate, average win / loss, profit factor, best and worst', () => {
    const s = tradeStats(r.realized);
    expect(s.count).toBe(3);
    expect(s.wins).toBe(2);
    expect(s.losses).toBe(1);
    expect(s.winRate).toBeCloseTo(2 / 3, 9);
    expect(s.avgWin).toBeCloseTo(100, 9);
    expect(s.avgLoss).toBeCloseTo(-30, 9);
    expect(s.profitFactor).toBeCloseTo(200 / 30, 9);
    expect(s.total).toBeCloseTo(170, 9);
    expect(s.best?.pnl).toBeCloseTo(100, 9);
    expect(s.worst?.pnl).toBeCloseTo(-30, 9);
  });

  it('by month, newest first', () => {
    expect(tradeStats(r.realized).months.map((m) => [m.month, Math.round(m.pnl), m.count])).toEqual([
      ['2026-02', 70, 2],
      ['2026-01', 100, 1],
    ]);
  });

  it('no trades → zeros, no profit factor', () => {
    const s = tradeStats([]);
    expect(s.count).toBe(0);
    expect(s.winRate).toBe(0);
    expect(s.profitFactor).toBeNull();
    expect(s.best).toBeNull();
  });
});
