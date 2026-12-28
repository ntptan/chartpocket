// Planning helpers for the portfolio page: a money goal, upcoming dividends, a year by symbol.
// App-only (not copied to the Edge Functions).
import { sortTrades, type PortfolioResult, type PTrade } from '.';

const monthly = (annualPct: number) => Math.pow(1 + annualPct / 100, 1 / 12) - 1;

/** saving per month to grow `pv` into `fv` in `months` at an annual return (end-of-month deposits) */
export function requiredMonthly(pv: number, fv: number, months: number, annualPct: number): number {
  if (months <= 0) return Math.max(0, fv - pv);
  const r = monthly(annualPct);
  const grown = pv * Math.pow(1 + r, months);
  if (grown >= fv) return 0;
  const factor = r === 0 ? months : (Math.pow(1 + r, months) - 1) / r;
  return (fv - grown) / factor;
}

/** months until `pv` plus `pmt` a month reaches `fv` (null if it never does; capped at 100 years) */
export function monthsToGoal(pv: number, pmt: number, fv: number, annualPct: number): number | null {
  if (pv >= fv) return 0;
  const r = monthly(annualPct);
  let v = pv;
  for (let m = 1; m <= 1200; m++) {
    v = v * (1 + r) + pmt;
    if (v >= fv) return m;
  }
  return null;
}

export interface UpcomingDividend {
  symbol: string;
  date: string;
  perShare: number;
  amount: number;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** months after a date, keeping the day of month (clamped to the month's end) */
const addMonths = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
};

/**
 * Next dividends, guessed from the ones recorded: the usual gap between payments (monthly, quarterly,
 * half-yearly or yearly), the last amount per share, times the shares held now. Needs two payments.
 */
export function projectDividends(trades: PTrade[], held: Record<string, number>, today: string, monthsAhead: number): UpcomingDividend[] {
  const sorted = sortTrades(trades);
  const until = addMonths(today, monthsAhead);
  const out: UpcomingDividend[] = [];
  const symbols = new Set(sorted.filter((x) => x.type === 'dividend').map((x) => x.symbol));
  for (const sym of symbols) {
    const qtyNow = held[sym] ?? 0;
    if (qtyNow <= 0) continue;
    // shares held on each dividend date (for amounts recorded as a total)
    let q = 0;
    const pays: { date: string; perShare: number }[] = [];
    for (const x of sorted) {
      if (x.symbol !== sym) continue;
      if (x.type === 'buy') q += x.qty;
      else if (x.type === 'sell') q -= x.qty;
      else if (x.type === 'split') q *= x.qty;
      else if (x.type === 'dividend') {
        const per = x.qty > 0 ? x.price : q > 0 ? x.price / q : 0;
        if (per > 0) pays.push({ date: x.date, perShare: per });
      }
    }
    if (pays.length < 2) continue;
    const gaps = pays.slice(1).map((p, i) => daysBetween(pays[i].date, p.date)).sort((a, b) => a - b);
    const gap = gaps[Math.floor(gaps.length / 2)];
    const step = gap < 45 ? 1 : gap < 135 ? 3 : gap < 270 ? 6 : 12;
    const last = pays[pays.length - 1];
    let d = addMonths(last.date, step);
    while (d <= until) {
      if (d > today) out.push({ symbol: sym, date: d, perShare: last.perShare, amount: last.perShare * qtyNow });
      d = addMonths(d, step);
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.symbol.localeCompare(b.symbol)));
}

export interface SymbolYearRow {
  symbol: string;
  pnl: number;
  pnlThb: number | null;
  dividends: number;
  dividendTax: number;
  sells: number;
}

/** one year, symbol by symbol: realized P/L (and in baht) and dividends — for the tax notes */
export function symbolYear(res: PortfolioResult, year: string): SymbolYearRow[] {
  const map = new Map<string, SymbolYearRow>();
  const get = (s: string) => {
    let r = map.get(s);
    if (!r) map.set(s, (r = { symbol: s, pnl: 0, pnlThb: 0, dividends: 0, dividendTax: 0, sells: 0 }));
    return r;
  };
  for (const e of res.realized) {
    if (!e.date.startsWith(year)) continue;
    const r = get(e.symbol);
    r.pnl += e.pnl;
    r.sells++;
    r.pnlThb = r.pnlThb == null || e.pnlThb == null ? null : r.pnlThb + e.pnlThb;
  }
  for (const d of res.dividends) {
    if (!d.date.startsWith(year)) continue;
    const r = get(d.symbol);
    r.dividends += d.gross;
    r.dividendTax += d.tax;
  }
  return [...map.values()].sort((a, b) => b.pnl + b.dividends - (a.pnl + a.dividends));
}

export interface ReasonStat {
  tag: string;
  count: number;
  wins: number;
  pnl: number;
}

/**
 * Win rate per journal tag: each sale counts under its own tags and the tags of the buys of that symbol before it.
 * App tags with ':' (dca:<id>, bk:<txn>) and the account name are not reasons.
 */
export function reasonStats(
  trades: { id: string; symbol: string; type: string; date: string; tags?: string[]; account?: string }[],
  realized: { tradeId: string; symbol: string; date: string; pnl: number }[],
): ReasonStat[] {
  const by: Record<string, ReasonStat> = {};
  const byId = new Map(trades.map((t) => [t.id, t]));
  for (const e of realized) {
    const sell = byId.get(e.tradeId);
    const src = [sell, ...trades.filter((t) => t.type === 'buy' && t.symbol === e.symbol && t.date <= e.date)];
    const tags = new Set<string>();
    for (const t of src) for (const g of t?.tags ?? []) if (g && !g.includes(':') && g !== t?.account) tags.add(g);
    for (const g of tags) {
      const s = (by[g] ??= { tag: g, count: 0, wins: 0, pnl: 0 });
      s.count++;
      if (e.pnl > 0) s.wins++;
      s.pnl += e.pnl;
    }
  }
  return Object.values(by).sort((a, b) => b.count - a.count || b.pnl - a.pnl);
}
