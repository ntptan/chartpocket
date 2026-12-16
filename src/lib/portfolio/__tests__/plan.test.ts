import { describe, expect, it } from 'vitest';
import { monthsToGoal, projectDividends, requiredMonthly, symbolYear } from '../plan';
import type { PTrade } from '..';

describe('goal maths', () => {
  it('monthly saving needed to reach a goal', () => {
    // no growth: (12000 - 0) / 12
    expect(requiredMonthly(0, 12000, 12, 0)).toBeCloseTo(1000);
    // already there
    expect(requiredMonthly(15000, 12000, 12, 7)).toBe(0);
    // with growth you need less than the plain split
    expect(requiredMonthly(0, 12000, 12, 10)).toBeLessThan(1000);
  });
  it('months until a goal with a monthly saving', () => {
    expect(monthsToGoal(0, 1000, 12000, 0)).toBe(12);
    expect(monthsToGoal(12000, 0, 10000, 5)).toBe(0);
    expect(monthsToGoal(0, 0, 10000, 0)).toBeNull();
    expect(monthsToGoal(0, 1000, 120000, 10)).toBeLessThan(120);
  });
});

const t = (p: Partial<PTrade>): PTrade => ({ id: Math.random().toString(), symbol: 'US:KO', type: 'buy', date: '2026-01-02', qty: 10, price: 60, fee: 0, ...p });

describe('projectDividends', () => {
  it('quarterly payer: next payments from the last one, per share × shares held', () => {
    const trades = [
      t({ qty: 100 }),
      t({ type: 'dividend', date: '2026-04-01', qty: 100, price: 0.5 }),
      t({ type: 'dividend', date: '2026-07-01', qty: 100, price: 0.5 }),
      t({ type: 'dividend', date: '2026-10-01', qty: 100, price: 0.51 }),
    ];
    const out = projectDividends(trades, { 'US:KO': 120 }, '2026-12-16', 6);
    expect(out[0]).toMatchObject({ symbol: 'US:KO', date: '2027-01-01', perShare: 0.51, amount: 0.51 * 120 });
    expect(out[1].date).toBe('2027-04-01');
    expect(out.length).toBe(2);
  });
  it('total-amount dividends (qty 0) use the shares held then', () => {
    const trades = [t({ qty: 50 }), t({ type: 'dividend', date: '2026-06-15', qty: 0, price: 25 }), t({ type: 'dividend', date: '2026-12-15', qty: 0, price: 25 })];
    const out = projectDividends(trades, { 'US:KO': 50 }, '2026-12-16', 12);
    expect(out[0]).toMatchObject({ date: '2027-06-15', perShare: 0.5, amount: 25 });
  });
  it('one payment only, or no longer held: nothing projected', () => {
    expect(projectDividends([t({}), t({ type: 'dividend', date: '2026-06-15', qty: 10, price: 1 })], { 'US:KO': 10 }, '2026-12-16', 12)).toEqual([]);
    const two = [t({}), t({ type: 'dividend', date: '2026-06-15', qty: 10, price: 1 }), t({ type: 'dividend', date: '2026-09-15', qty: 10, price: 1 })];
    expect(projectDividends(two, {}, '2026-12-16', 12)).toEqual([]);
  });
});

describe('symbolYear', () => {
  it('per-symbol realized P/L and dividends of one year', () => {
    const rows = symbolYear(
      {
        holdings: {},
        realized: [
          { tradeId: 'a', symbol: 'US:A', date: '2026-03-01', qty: 1, proceeds: 10, cost: 8, pnl: 2, pnlThb: 70 },
          { tradeId: 'b', symbol: 'US:A', date: '2026-05-01', qty: 1, proceeds: 10, cost: 11, pnl: -1, pnlThb: null },
          { tradeId: 'c', symbol: 'US:B', date: '2025-05-01', qty: 1, proceeds: 10, cost: 1, pnl: 9, pnlThb: 300 },
        ],
        dividends: [{ tradeId: 'd', symbol: 'US:B', date: '2026-02-01', gross: 5, tax: 0.75 }],
        errors: [],
      },
      '2026',
    );
    expect(rows).toEqual([
      { symbol: 'US:B', pnl: 0, pnlThb: 0, dividends: 5, dividendTax: 0.75, sells: 0 },
      { symbol: 'US:A', pnl: 1, pnlThb: null, dividends: 0, dividendTax: 0, sells: 2 },
    ]);
  });
});
