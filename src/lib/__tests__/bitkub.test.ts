import { describe, expect, it } from 'vitest';
import { fromBitkub } from '../bitkub';

const base = { txn_id: 't1', rate: '2500000', fee: '25', ts: Date.UTC(2026, 0, 2, 17, 30) };

describe('fromBitkub', () => {
  it('buy: amount is THB spent → coins = amount / rate, money in USD at that day rate', () => {
    const t = fromBitkub({ ...base, side: 'buy', amount: '1000' }, 'BTC', 35, 'Asia/Bangkok')!;
    expect(t.symbol).toBe('BINANCE:BTCUSDT');
    expect(t.qty).toBeCloseTo(0.0004, 12);
    expect(t.price).toBeCloseTo(2500000 / 35);
    expect(t.fee).toBeCloseTo(25 / 35);
    expect(t.fxRate).toBe(35);
    // 17:30 UTC = 00:30 next day in Bangkok
    expect([t.date, t.time]).toEqual(['2026-01-03', '00:30']);
    expect(t.tags).toContain('bk:t1');
  });
  it('sell: amount is coins sold', () => {
    expect(fromBitkub({ ...base, side: 'sell', amount: '0.01' }, 'BTC', 35, 'UTC')!.qty).toBe(0.01);
  });
  it('rejects junk instead of NaN trades', () => {
    expect(fromBitkub({ ...base, side: 'buy', amount: 'x' }, 'BTC', 35, 'UTC')).toBeNull();
    expect(fromBitkub({ ...base, side: 'buy', amount: '10' }, 'BTC', 0, 'UTC')).toBeNull();
  });
});
