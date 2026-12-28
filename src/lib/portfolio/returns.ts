// Money-weighted return (XIRR) of the trade log and "what if the same money went into an index".
import { sortTrades, type PTrade } from './index';
import type { DailyClose } from './history';

export interface Flow {
  date: string; // YYYY-MM-DD
  /** investor's view: money put in < 0, money taken out > 0 (USD) */
  amt: number;
}

/** Cash in/out of the portfolio from the trade log (trades already in USD). */
export function cashFlows(trades: PTrade[]): Flow[] {
  const out: Flow[] = [];
  for (const t of sortTrades(trades)) {
    const fee = t.fee || 0;
    let amt = 0;
    if (t.type === 'buy' && t.qty > 0) amt = -(t.qty * t.price + fee);
    else if (t.type === 'sell' && t.qty > 0) amt = t.qty * t.price - fee;
    else if (t.type === 'dividend') amt = (t.qty > 0 ? t.qty * t.price : t.price) - (t.tax || 0);
    else if (t.type === 'fee') amt = -(fee || t.price || 0);
    if (Number.isFinite(amt) && amt !== 0) out.push({ date: t.date, amt });
  }
  return out;
}

const YEAR = 365 * 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Annual rate r where the flows + `endValue` on `endDate` are worth 0 today. null = can't tell (no money in, or no root). */
export function xirr(flows: Flow[], endValue: number, endDate: string): number | null {
  const all = [...flows, { date: endDate, amt: endValue }].filter((f) => f.amt !== 0);
  if (!all.some((f) => f.amt < 0) || !all.some((f) => f.amt > 0)) return null;
  const t0 = Math.min(...all.map((f) => ms(f.date)));
  const npv = (r: number) => all.reduce((a, f) => a + f.amt / Math.pow(1 + r, (ms(f.date) - t0) / YEAR), 0);
  let lo = -0.9999;
  let hi = 100;
  let flo = npv(lo);
  if (flo * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const f = npv(mid);
    if (Math.abs(f) < 1e-9) return mid;
    if (f * flo < 0) hi = mid;
    else {
      lo = mid;
      flo = f;
    }
  }
  return (lo + hi) / 2;
}

/** Rate over the whole period (not per year) for an annual rate held `days` days. */
export const periodRate = (annual: number, days: number) => Math.pow(1 + annual, days / 365) - 1;

/**
 * Value on each of `dates` had every flow gone into the benchmark instead:
 * money in buys units at that day's close, money out sells units (never below zero).
 */
export function benchmarkValues(flows: Flow[], closes: DailyClose[], dates: string[]): (number | null)[] {
  if (!closes.length) return dates.map(() => null);
  let units = 0;
  let fi = 0;
  let ci = 0;
  let px = closes[0].close;
  return dates.map((d) => {
    while (ci < closes.length && closes[ci].date <= d) px = closes[ci++].close;
    for (; fi < flows.length && flows[fi].date <= d; fi++) units = Math.max(0, units - flows[fi].amt / px);
    return px > 0 ? units * px : null;
  });
}
