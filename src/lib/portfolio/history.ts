// Day-by-day value of the portfolio, overall and per symbol, from the trade log + daily closes.
import { computePortfolio, sortTrades, type PTrade } from './index';
import { addDays } from '../dca';

export interface DailyClose {
  date: string; // YYYY-MM-DD
  close: number; // split-adjusted
}

export interface SymbolDay {
  qty: number;
  value: number;
  invested: number;
}

export interface HistoryPoint {
  date: string;
  value: number;
  /** cost basis of what is held that day (average-cost method) */
  invested: number;
  bySymbol: Record<string, SymbolDay>;
}

/** Product of split ratios recorded after `date` (closes are split-adjusted, quantities before a split are not). */
function splitsAfter(trades: PTrade[], symbol: string, date: string): number {
  let f = 1;
  for (const t of trades) if (t.symbol === symbol && t.type === 'split' && t.date > date && t.qty > 0) f *= t.qty;
  return f;
}

export function buildHistory(all: PTrade[], closes: Record<string, DailyClose[]>, from: string, to: string): HistoryPoint[] {
  const trades = sortTrades(all);
  if (!trades.length || from > to) return [];
  const ptr: Record<string, number> = {};
  const last: Record<string, number> = {};
  const lastTradePx: Record<string, number> = {};
  let k = 0;
  let snap = computePortfolio([]);
  const out: HistoryPoint[] = [];

  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k0 = k;
    while (k < trades.length && trades[k].date <= d) {
      const t = trades[k];
      if ((t.type === 'buy' || t.type === 'sell') && t.price > 0) lastTradePx[t.symbol] = t.price;
      k++;
    }
    if (k !== k0) snap = computePortfolio(trades.slice(0, k));

    let value = 0;
    let invested = 0;
    const bySymbol: Record<string, SymbolDay> = {};
    for (const h of Object.values(snap.holdings)) {
      if (h.qty <= 1e-12) continue;
      const list = closes[h.symbol] ?? [];
      let i = ptr[h.symbol] ?? 0;
      while (i < list.length && list[i].date <= d) last[h.symbol] = list[i++].close;
      ptr[h.symbol] = i;
      const px = last[h.symbol] != null ? last[h.symbol] * splitsAfter(trades, h.symbol, d) : (lastTradePx[h.symbol] ?? h.avgCost);
      const v = h.qty * px;
      bySymbol[h.symbol] = { qty: h.qty, value: v, invested: h.totalCost };
      value += v;
      invested += h.totalCost;
    }
    out.push({ date: d, value, invested, bySymbol });
  }
  return out;
}
