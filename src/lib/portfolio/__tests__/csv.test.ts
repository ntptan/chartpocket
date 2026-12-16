import { describe, expect, it } from 'vitest';
import { guessMapping, mapRows, parseCsv, tradeKey, tradesToCsv } from '../../csv';
import type { Trade } from '../../../types';

describe('csv', () => {
  it('parses quotes, commas and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","he said ""hi"""\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
    ]);
  });

  it('round-trips export → import without duplicates', () => {
    const t: Trade = {
      id: '1',
      symbol: 'US:NVDA',
      type: 'buy',
      date: '2026-01-02',
      qty: 0.5,
      price: 140.25,
      fee: 1,
      fxRate: 35.1,
      note: 'dip, buy',
      source: 'manual',
      createdAt: 0,
      updatedAt: 0,
    };
    const rows = parseCsv(tradesToCsv([t]));
    const map = guessMapping(rows[0]);
    const out = mapRows(rows.slice(1), map, 'US');
    expect(out[0].error).toBeUndefined();
    expect(out[0].trade).toMatchObject({ symbol: 'US:NVDA', type: 'buy', qty: 0.5, price: 140.25, fee: 1, fxRate: 35.1, note: 'dip, buy' });
    expect(tradeKey(out[0].trade!)).toBe(tradeKey(t));
  });

  it('normalises aliases, Thai dates and bare tickers', () => {
    const rows = parseCsv('Ticker,Side,Date,Shares,Price\naapl,B,15/01/2569,2,"1,200.50"\nTSLA,xx,2026-01-01,1,1');
    const out = mapRows(rows.slice(1), guessMapping(rows[0]), 'US');
    expect(out[0].trade).toMatchObject({ symbol: 'US:AAPL', type: 'buy', date: '2026-01-15', qty: 2, price: 1200.5 });
    expect(out[1].error).toMatch(/ไม่รู้จักประเภท/);
  });
});
