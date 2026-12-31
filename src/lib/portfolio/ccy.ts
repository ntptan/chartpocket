// Thai stocks (SET:) and Thai gold (GOLD:) trade in baht; everything else in the portfolio is in USD (USDT ≈ USD).
// Totals are added up in USD, so SET amounts are converted at the current USD/THB rate —
// the same rate both ways, so a portfolio shown in baht gives back the exact baht numbers.
import type { PTrade } from './index';

export type Ccy = 'USD' | 'THB';

/** Used only until the live rate has loaded. */
export const FALLBACK_THB = 33;

export const ccyOf = (symbol: string): Ccy => (symbol.startsWith('SET:') || symbol.startsWith('GOLD:') ? 'THB' : 'USD');

/** USD per one unit of the symbol's own currency. */
export const usdPer = (symbol: string, thb: number | null): number => (ccyOf(symbol) === 'THB' ? 1 / (thb || FALLBACK_THB) : 1);

/** Trades with SET amounts in USD. The rate is recorded as fxRate, so baht figures come back exact. */
export function tradesInUsd<T extends PTrade>(trades: T[], thb: number | null): T[] {
  const rate = thb || FALLBACK_THB;
  let changed = false;
  const out = trades.map((t) => {
    if (ccyOf(t.symbol) !== 'THB') return t;
    changed = true;
    const split = t.type === 'split';
    return {
      ...t,
      price: split ? t.price : t.price / rate,
      fee: t.fee / rate,
      tax: t.tax == null ? t.tax : t.tax / rate,
      fxRate: rate,
    };
  });
  return changed ? out : trades;
}
