import type { Trade } from '../types';
import { zonedParts } from './time';

/** One matched order from GET /api/v3/market/my-order-history. */
export interface BkFill {
  txn_id: string;
  side: 'buy' | 'sell';
  /** THB per coin */
  rate: string;
  /** THB */
  fee: string;
  /** buy: THB spent (quote) · sell: coins sold (base) — per Bitkub's docs */
  amount: string;
  /** ms */
  ts: number;
}

export const bkTag = (f: BkFill) => `bk:${f.txn_id}`;

/**
 * Bitkub fill → app trade (USD, like every crypto trade), using the THB/USD rate of that day.
 * Returns null for rows that don't parse, never a trade with NaN in it.
 */
export function fromBitkub(f: BkFill, coin: string, thbPerUsd: number, tz: string): Omit<Trade, 'id' | 'createdAt' | 'updatedAt'> | null {
  const rate = Number(f.rate);
  const fee = Number(f.fee) || 0;
  const amt = Number(f.amount);
  if (!(rate > 0) || !(amt > 0) || !(thbPerUsd > 0) || !(f.ts > 0) || (f.side !== 'buy' && f.side !== 'sell')) return null;
  const qty = f.side === 'buy' ? amt / rate : amt;
  const z = zonedParts(f.ts, tz);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return {
    symbol: `BINANCE:${coin}USDT`,
    type: f.side,
    date: `${z.y}-${p2(z.mo)}-${p2(z.d)}`,
    time: `${p2(z.h % 24)}:${p2(z.mi)}`,
    qty: +qty.toPrecision(12),
    price: rate / thbPerUsd,
    fee: fee / thbPerUsd,
    fxRate: thbPerUsd,
    account: 'Bitkub',
    tags: ['Bitkub', bkTag(f)],
    source: 'csv',
  };
}
