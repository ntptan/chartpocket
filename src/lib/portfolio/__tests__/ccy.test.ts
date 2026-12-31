import { describe, expect, it } from 'vitest';
import { ccyOf, tradesInUsd, usdPer } from '../ccy';
import { computePortfolio, type PTrade } from '../index';

const t = (p: Partial<PTrade>): PTrade => ({ id: Math.random().toString(), symbol: 'SET:PTT', type: 'buy', date: '2026-01-02', qty: 100, price: 33, fee: 0, ...p });

describe('ccy', () => {
  it('knows the currency of a symbol', () => {
    expect(ccyOf('SET:PTT')).toBe('THB');
    expect(ccyOf('GOLD:ทองคำแท่ง')).toBe('THB');
    expect(ccyOf('US:AAPL')).toBe('USD');
    expect(ccyOf('BTCUSDT')).toBe('USD');
    expect(usdPer('SET:PTT', 33)).toBeCloseTo(1 / 33);
    expect(usdPer('US:AAPL', 33)).toBe(1);
  });

  it('converts SET trades to USD and keeps others as they are', () => {
    const us = t({ symbol: 'US:AAPL', price: 200 });
    const list = [t({ price: 33, fee: 33 }), us];
    const out = tradesInUsd(list, 33);
    expect(out[0].price).toBeCloseTo(1);
    expect(out[0].fee).toBeCloseTo(1);
    expect(out[0].fxRate).toBe(33);
    expect(out[1]).toBe(us);
    // nothing to convert → same array
    expect(tradesInUsd([us], 33)[0]).toBe(us);
  });

  it('gives back exact baht for realized P/L', () => {
    const r = computePortfolio(tradesInUsd([t({ price: 30 }), t({ type: 'sell', price: 36, date: '2026-02-02' })], 33));
    expect(r.realized[0].pnlThb).toBeCloseTo(600);
  });

  it('does not touch split ratios', () => {
    expect(tradesInUsd([t({ type: 'split', qty: 2, price: 0 })], 33)[0].qty).toBe(2);
  });
});
