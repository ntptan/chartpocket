import { describe, expect, it } from 'vitest';
import { avgCostHistory, computePortfolio, qtyHeldAt, splitFactorAfter, unrealized, yearlySummary, type PTrade } from '..';

let n = 0;
const t = (p: Partial<PTrade> & Pick<PTrade, 'type' | 'date'>): PTrade => ({
  id: `t${++n}`,
  symbol: 'US:NVDA',
  qty: 0,
  price: 0,
  fee: 0,
  createdAt: n,
  ...p,
});

describe('computePortfolio — average cost', () => {
  it('averages several buys including fees', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-01-01', qty: 10, price: 100, fee: 1 }),
      t({ type: 'buy', date: '2026-01-02', qty: 10, price: 120, fee: 1 }),
      t({ type: 'buy', date: '2026-01-03', qty: 5, price: 80 }),
    ]);
    const h = r.holdings['US:NVDA'];
    expect(h.qty).toBe(25);
    expect(h.totalCost).toBe(1001 + 1201 + 400);
    expect(h.avgCost).toBeCloseTo(2602 / 25, 10);
  });

  it('partial sell keeps avg cost and books realized P/L net of fee', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-01-01', qty: 10, price: 100 }),
      t({ type: 'buy', date: '2026-01-02', qty: 10, price: 200 }),
      t({ type: 'sell', date: '2026-01-03', qty: 5, price: 180, fee: 2 }),
    ]);
    const h = r.holdings['US:NVDA'];
    expect(h.qty).toBe(15);
    expect(h.avgCost).toBe(150);
    expect(h.realizedPnl).toBe(5 * 180 - 2 - 5 * 150);
    expect(r.realized).toHaveLength(1);
  });

  it('3 buys + 1 sell matches a hand calculation', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-02-01', qty: 4, price: 50 }),
      t({ type: 'buy', date: '2026-02-02', qty: 6, price: 60 }),
      t({ type: 'buy', date: '2026-02-03', qty: 10, price: 70 }),
      t({ type: 'sell', date: '2026-02-04', qty: 8, price: 75 }),
    ]);
    const h = r.holdings['US:NVDA'];
    // cost 200+360+700 = 1260 / 20 = 63
    expect(h.avgCost).toBe(63);
    expect(h.qty).toBe(12);
    expect(h.realizedPnl).toBe(8 * (75 - 63));
  });

  it('selling everything then buying again starts a new cost basis', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-01-01', qty: 2, price: 100 }),
      t({ type: 'sell', date: '2026-01-02', qty: 2, price: 150 }),
      t({ type: 'buy', date: '2026-01-03', qty: 1, price: 300 }),
    ]);
    const h = r.holdings['US:NVDA'];
    expect(h.qty).toBe(1);
    expect(h.avgCost).toBe(300);
    expect(h.realizedPnl).toBe(100);
  });

  it('supports fractional shares without drift', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-01-01', qty: 0.125, price: 800 }),
      t({ type: 'buy', date: '2026-01-02', qty: 0.375, price: 1000 }),
      t({ type: 'sell', date: '2026-01-03', qty: 0.5, price: 1200 }),
    ]);
    const h = r.holdings['US:NVDA'];
    expect(h.qty).toBe(0);
    expect(h.totalCost).toBe(0);
    expect(h.realizedPnl).toBeCloseTo(0.5 * 1200 - (100 + 375), 9);
  });

  it('rejects selling more than held and leaves the position untouched', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-01-01', qty: 1, price: 100 }),
      t({ type: 'sell', date: '2026-01-02', qty: 2, price: 100 }),
    ]);
    expect(r.errors).toHaveLength(1);
    expect(r.holdings['US:NVDA'].qty).toBe(1);
  });

  it('split multiplies qty and divides avg cost, total cost unchanged', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2024-01-01', qty: 2, price: 1000 }),
      t({ type: 'split', date: '2024-06-10', qty: 10 }),
    ]);
    const h = r.holdings['US:NVDA'];
    expect(h.qty).toBe(20);
    expect(h.avgCost).toBe(100);
    expect(h.totalCost).toBe(2000);
  });

  it('dividends are income and do not change cost', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-01-01', qty: 10, price: 100 }),
      t({ type: 'dividend', date: '2026-03-01', qty: 10, price: 0.5, tax: 0.75 }),
    ]);
    const h = r.holdings['US:NVDA'];
    expect(h.dividends).toBe(5);
    expect(h.dividendTax).toBe(0.75);
    expect(h.avgCost).toBe(100);
  });

  it('editing an older trade recomputes everything (order by date, not by entry)', () => {
    const sell = t({ type: 'sell', date: '2026-01-05', qty: 1, price: 150 });
    const late = t({ type: 'buy', date: '2026-01-01', qty: 1, price: 100 });
    const r = computePortfolio([sell, late]);
    expect(r.errors).toHaveLength(0);
    expect(r.holdings['US:NVDA'].realizedPnl).toBe(50);
  });

  it('ignores soft-deleted trades', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-01-01', qty: 1, price: 100 }),
      t({ type: 'buy', date: '2026-01-02', qty: 1, price: 300, deletedAt: 1 }),
    ]);
    expect(r.holdings['US:NVDA'].avgCost).toBe(100);
  });

  it('tracks THB cost and realized THB P/L when fx rates exist', () => {
    const r = computePortfolio([
      t({ type: 'buy', date: '2026-01-01', qty: 1, price: 100, fxRate: 35 }),
      t({ type: 'sell', date: '2026-02-01', qty: 1, price: 100, fxRate: 36 }),
    ]);
    expect(r.realized[0].pnl).toBe(0);
    expect(r.realized[0].pnlThb).toBe(100);
  });
});

describe('helpers', () => {
  it('qtyHeldAt validates sells at a date', () => {
    const trades = [
      t({ type: 'buy', date: '2026-01-01', qty: 3, price: 10 }),
      t({ type: 'buy', date: '2026-01-10', qty: 2, price: 10 }),
    ];
    expect(qtyHeldAt(trades, 'US:NVDA', '2026-01-05')).toBe(3);
    expect(qtyHeldAt(trades, 'US:NVDA', '2026-01-10')).toBe(5);
  });

  it('unrealized P/L and percent', () => {
    const h = computePortfolio([t({ type: 'buy', date: '2026-01-01', qty: 2, price: 50 })]).holdings['US:NVDA'];
    expect(unrealized(h, 60)).toEqual({ value: 120, pnl: 20, pct: 20 });
  });

  it('split factor after a trade adjusts old markers', () => {
    const b = t({ type: 'buy', date: '2024-01-01', qty: 1, price: 1000 });
    const trades = [b, t({ type: 'split', date: '2024-06-10', qty: 10 }), t({ type: 'split', date: '2025-01-01', qty: 2 })];
    expect(splitFactorAfter(trades, 'US:NVDA', b.id)).toBe(20);
  });

  it('avg cost history and yearly summary', () => {
    const trades = [
      t({ type: 'buy', date: '2025-01-01', qty: 1, price: 100 }),
      t({ type: 'buy', date: '2025-02-01', qty: 1, price: 200 }),
      t({ type: 'sell', date: '2026-01-01', qty: 1, price: 250 }),
      t({ type: 'dividend', date: '2026-02-01', qty: 0, price: 3, tax: 0.45 }),
    ];
    expect(avgCostHistory(trades, 'US:NVDA').map((p) => p.avgCost)).toEqual([100, 150, 150, 150]);
    const y = yearlySummary(computePortfolio(trades));
    expect(y[0]).toMatchObject({ year: '2026', realizedPnl: 100, dividends: 3, dividendTax: 0.45 });
  });
});
