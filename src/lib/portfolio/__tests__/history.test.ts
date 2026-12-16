import { describe, expect, it } from 'vitest';
import { buildHistory } from '../history';
import type { PTrade } from '..';

const T = (id: string, symbol: string, type: PTrade['type'], date: string, qty: number, price: number): PTrade => ({ id, symbol, type, date, qty, price, fee: 0 });

describe('buildHistory', () => {
  it('values holdings with forward-filled closes and tracks cost', () => {
    const trades = [T('1', 'A', 'buy', '2026-01-02', 10, 100), T('2', 'A', 'buy', '2026-01-04', 10, 120)];
    const closes = { A: [{ date: '2026-01-02', close: 101 }, { date: '2026-01-04', close: 121 }] };
    const h = buildHistory(trades, closes, '2026-01-01', '2026-01-05');
    expect(h.map((p) => p.value)).toEqual([0, 1010, 1010, 2420, 2420]);
    expect(h[4].invested).toBe(2200);
    expect(h[4].bySymbol.A.qty).toBe(20);
  });
  it('falls back to the last trade price without closes', () => {
    const h = buildHistory([T('1', 'B', 'buy', '2026-01-01', 2, 50)], {}, '2026-01-01', '2026-01-02');
    expect(h[1].value).toBe(100);
  });
  it('scales split-adjusted closes before a split', () => {
    const trades = [T('1', 'C', 'buy', '2026-01-01', 1, 1000), T('2', 'C', 'split', '2026-01-03', 10, 0)];
    const closes = { C: [{ date: '2026-01-01', close: 100 }, { date: '2026-01-03', close: 100 }] };
    const h = buildHistory(trades, closes, '2026-01-01', '2026-01-03');
    expect(h[0].value).toBe(1000);
    expect(h[2].value).toBe(1000);
    expect(h[2].bySymbol.C.qty).toBe(10);
  });
  it('drops symbols once sold out', () => {
    const trades = [T('1', 'A', 'buy', '2026-01-01', 1, 10), T('2', 'A', 'sell', '2026-01-02', 1, 12)];
    const h = buildHistory(trades, {}, '2026-01-01', '2026-01-02');
    expect(h[1].bySymbol.A).toBeUndefined();
    expect(h[1].value).toBe(0);
  });
});
