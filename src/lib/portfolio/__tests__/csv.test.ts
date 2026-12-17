import { describe, expect, it } from 'vitest';
import { guessMapping, mapRows, parseCsv, toDate, tradeKey, tradesToCsv, usDates } from '../../csv';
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

describe('csv dates', () => {
  it('rejects dates that do not exist', () => {
    expect(toDate('2025-25-12')).toBeNull();
    expect(toDate('31/02/2025')).toBeNull();
    expect(toDate('25/12/2568')).toBe('2025-12-25');
  });

  it('reads a US file (MM/DD/YYYY) as US for every row', () => {
    const rows = [
      ['AAPL', 'buy', '03/04/2025', '1', '100'],
      ['AAPL', 'buy', '12/25/2025', '1', '100'],
    ];
    const out = mapRows(rows, { symbol: 0, type: 1, date: 2, qty: 3, price: 4 }, 'US');
    expect(out.map((r) => r.trade?.date)).toEqual(['2025-03-04', '2025-12-25']);
    expect(usDates(['03/04/2025', '05/06/2025'])).toBe(false); // ambiguous → DD/MM
  });

  it('keeps a note with ; in its own column on export → import', () => {
    const t: Trade = { id: '1', symbol: 'US:NVDA', type: 'buy', date: '2026-01-02', qty: 1, price: 1, fee: 0, note: 'dip; again', source: 'manual', createdAt: 0, updatedAt: 0 };
    const rows = parseCsv(tradesToCsv([t]));
    const out = mapRows(rows.slice(1), guessMapping(rows[0]), 'US');
    expect(out[0].trade?.note).toBe('dip; again');
    expect(out[0].trade?.tags).toBeUndefined();
  });
});
