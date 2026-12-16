// Portfolio engine — pure functions, no imports from the app.
// This file is copied to supabase/functions/_shared by `npm run sync-shared`.
// Keep it dependency-free.

export type PTradeType = 'buy' | 'sell' | 'dividend' | 'split' | 'fee';

export interface PTrade {
  id: string;
  symbol: string;
  type: PTradeType;
  date: string;
  time?: string;
  qty: number;
  price: number;
  fee: number;
  tax?: number;
  fxRate?: number;
  createdAt?: number;
  deletedAt?: number;
}

export interface PHolding {
  symbol: string;
  qty: number;
  avgCost: number;
  totalCost: number;
  realizedPnl: number;
  dividends: number;
  dividendTax: number;
  fees: number;
  totalCostThb: number;
}

export interface RealizedEvent {
  tradeId: string;
  symbol: string;
  date: string;
  qty: number;
  proceeds: number;
  cost: number;
  pnl: number;
  /** pnl in THB using sell fxRate for proceeds and avg THB cost (null when rates missing) */
  pnlThb: number | null;
}

export interface PortfolioResult {
  holdings: Record<string, PHolding>;
  realized: RealizedEvent[];
  dividends: { tradeId: string; symbol: string; date: string; gross: number; tax: number; fxRate?: number }[];
  errors: { tradeId: string; message: string }[];
}

const EPS = 1e-9;

export function sortTrades<T extends PTrade>(trades: T[]): T[] {
  return trades
    .filter((t) => !t.deletedAt)
    .slice()
    .sort((a, b) => {
      const ka = a.date + (a.time ?? '');
      const kb = b.date + (b.time ?? '');
      if (ka !== kb) return ka < kb ? -1 : 1;
      return (a.createdAt ?? 0) - (b.createdAt ?? 0);
    });
}

function emptyHolding(symbol: string): PHolding {
  return {
    symbol,
    qty: 0,
    avgCost: 0,
    totalCost: 0,
    realizedPnl: 0,
    dividends: 0,
    dividendTax: 0,
    fees: 0,
    totalCostThb: 0,
  };
}

/**
 * Recompute the whole portfolio from the transaction log (average-cost method).
 * - buy: totalCost += qty*price + fee
 * - sell: qty decreases, avgCost unchanged, realized = proceeds - fee - avgCost*qty
 * - split: qty *= ratio, avgCost /= ratio, totalCost unchanged
 * - dividend: income, cost basis unchanged
 * - fee: standalone fee, counted as realized loss
 */
export type CostMethod = 'avg' | 'fifo';

/** with `fifo`, a sell takes the cost of the oldest shares still held (avgCost = average of what is left) */
export function computePortfolio(trades: PTrade[], method: CostMethod = 'avg'): PortfolioResult {
  const holdings: Record<string, PHolding> = {};
  // fifo: open lots per symbol, oldest first (cost includes the buy fee; thb = cost in baht, 0 if unknown)
  const lots: Record<string, { qty: number; cost: number; thb: number }[]> = {};
  const realized: RealizedEvent[] = [];
  const dividends: PortfolioResult['dividends'] = [];
  const errors: PortfolioResult['errors'] = [];

  for (const t of sortTrades(trades)) {
    const h = (holdings[t.symbol] ??= emptyHolding(t.symbol));
    switch (t.type) {
      case 'buy': {
        if (!(t.qty > 0) || !(t.price >= 0)) {
          errors.push({ tradeId: t.id, message: 'Quantity must be greater than 0' });
          break;
        }
        const cost = t.qty * t.price + (t.fee || 0);
        h.qty += t.qty;
        h.totalCost += cost;
        h.fees += t.fee || 0;
        if (t.fxRate) h.totalCostThb += cost * t.fxRate;
        (lots[t.symbol] ??= []).push({ qty: t.qty, cost, thb: t.fxRate ? cost * t.fxRate : 0 });
        h.avgCost = h.qty > EPS ? h.totalCost / h.qty : 0;
        break;
      }
      case 'sell': {
        if (!(t.qty > 0)) {
          errors.push({ tradeId: t.id, message: 'Quantity must be greater than 0' });
          break;
        }
        if (t.qty > h.qty + EPS) {
          errors.push({ tradeId: t.id, message: `Selling ${t.qty} but only ${round(h.qty, 8)} held` });
          break;
        }
        let cost: number;
        let costThb: number;
        if (method === 'fifo') {
          cost = 0;
          costThb = 0;
          let left = t.qty;
          const open = (lots[t.symbol] ??= []);
          while (left > EPS && open.length) {
            const l = open[0];
            const take = Math.min(left, l.qty);
            const part = take / l.qty;
            cost += l.cost * part;
            costThb += l.thb * part;
            l.cost -= l.cost * part;
            l.thb -= l.thb * part;
            l.qty -= take;
            left -= take;
            if (l.qty <= EPS) open.shift();
          }
        } else {
          cost = h.qty > EPS ? (h.totalCost / h.qty) * t.qty : 0;
          costThb = h.qty > EPS ? (h.totalCostThb / h.qty) * t.qty : 0;
          // keep the lots in step (same share of every lot), so switching method later stays consistent
          const f = h.qty > EPS ? 1 - t.qty / h.qty : 0;
          for (const l of lots[t.symbol] ?? []) {
            l.qty *= f;
            l.cost *= f;
            l.thb *= f;
          }
        }
        const proceeds = t.qty * t.price - (t.fee || 0);
        const pnl = proceeds - cost;
        const pnlThb = t.fxRate && h.totalCostThb > 0 ? proceeds * t.fxRate - costThb : null;
        h.qty -= t.qty;
        h.totalCost -= cost;
        h.totalCostThb -= costThb;
        h.fees += t.fee || 0;
        h.realizedPnl += pnl;
        if (h.qty <= EPS) {
          // fully closed → next buy starts a fresh cost basis
          h.qty = 0;
          h.totalCost = 0;
          h.totalCostThb = 0;
          lots[t.symbol] = [];
        }
        h.avgCost = h.qty > EPS ? h.totalCost / h.qty : 0;
        realized.push({ tradeId: t.id, symbol: t.symbol, date: t.date, qty: t.qty, proceeds, cost, pnl, pnlThb });
        break;
      }
      case 'split': {
        if (!(t.qty > 0)) {
          errors.push({ tradeId: t.id, message: 'Split ratio must be greater than 0' });
          break;
        }
        h.qty *= t.qty;
        for (const l of lots[t.symbol] ?? []) l.qty *= t.qty;
        h.avgCost = h.qty > EPS ? h.totalCost / h.qty : 0;
        break;
      }
      case 'dividend': {
        const gross = t.qty > 0 ? t.qty * t.price : t.price;
        const tax = t.tax || 0;
        h.dividends += gross;
        h.dividendTax += tax;
        dividends.push({ tradeId: t.id, symbol: t.symbol, date: t.date, gross, tax, fxRate: t.fxRate });
        break;
      }
      case 'fee': {
        const fee = t.fee || t.price || 0;
        h.fees += fee;
        h.realizedPnl -= fee;
        break;
      }
    }
  }
  return { holdings, realized, dividends, errors };
}

/** Quantity held of `symbol` just before a new trade on `date` (for sell validation). */
export function qtyHeldAt(trades: PTrade[], symbol: string, date: string, excludeId?: string): number {
  const upTo = trades.filter((t) => t.symbol === symbol && t.id !== excludeId && t.date <= date);
  return computePortfolio(upTo).holdings[symbol]?.qty ?? 0;
}

export function unrealized(h: PHolding, price: number): { value: number; pnl: number; pct: number } {
  const value = h.qty * price;
  const pnl = value - h.totalCost;
  const pct = h.totalCost > 0 ? (pnl / h.totalCost) * 100 : 0;
  return { value, pnl, pct };
}

/**
 * Average-cost line over time for chart overlays: returns [date, avgCost] whenever it changes.
 * Split-adjusted so old markers line up with the current price scale.
 */
export function avgCostHistory(trades: PTrade[], symbol: string): { date: string; avgCost: number }[] {
  const own = sortTrades(trades.filter((t) => t.symbol === symbol));
  const out: { date: string; avgCost: number }[] = [];
  const acc: PTrade[] = [];
  for (const t of own) {
    acc.push(t);
    const h = computePortfolio(acc).holdings[symbol];
    if (h) out.push({ date: t.date, avgCost: h.avgCost });
  }
  return out;
}

/** Cumulative split factor applied AFTER each trade, to adjust historical prices/qty to today's scale. */
export function splitFactorAfter(trades: PTrade[], symbol: string, tradeId: string): number {
  const own = sortTrades(trades.filter((t) => t.symbol === symbol));
  const idx = own.findIndex((t) => t.id === tradeId);
  let f = 1;
  for (let i = idx + 1; i < own.length; i++) if (own[i].type === 'split' && own[i].qty > 0) f *= own[i].qty;
  return f;
}

export interface YearSummary {
  year: string;
  realizedPnl: number;
  realizedPnlThb: number | null;
  dividends: number;
  dividendTax: number;
}

export function yearlySummary(result: PortfolioResult): YearSummary[] {
  const map = new Map<string, YearSummary>();
  const get = (y: string) => {
    let s = map.get(y);
    if (!s) {
      s = { year: y, realizedPnl: 0, realizedPnlThb: 0, dividends: 0, dividendTax: 0 };
      map.set(y, s);
    }
    return s;
  };
  for (const r of result.realized) {
    const s = get(r.date.slice(0, 4));
    s.realizedPnl += r.pnl;
    s.realizedPnlThb = r.pnlThb == null || s.realizedPnlThb == null ? null : s.realizedPnlThb + r.pnlThb;
  }
  for (const d of result.dividends) {
    const s = get(d.date.slice(0, 4));
    s.dividends += d.gross;
    s.dividendTax += d.tax;
  }
  return [...map.values()].sort((a, b) => (a.year < b.year ? 1 : -1));
}

export interface TradeStats {
  /** closed trades (each sell) */
  count: number;
  wins: number;
  losses: number;
  /** 0–1 */
  winRate: number;
  /** average P/L of winning / losing sells (losing is negative) */
  avgWin: number;
  avgLoss: number;
  /** gross wins ÷ gross losses; null when there was no loss */
  profitFactor: number | null;
  total: number;
  best: RealizedEvent | null;
  worst: RealizedEvent | null;
  /** newest month first */
  months: { month: string; pnl: number; count: number; wins: number }[];
}

/** How the closed trades went: win rate, average win and loss, profit factor, by month. */
export function tradeStats(realized: RealizedEvent[]): TradeStats {
  let wins = 0;
  let losses = 0;
  let gw = 0;
  let gl = 0;
  let best: RealizedEvent | null = null;
  let worst: RealizedEvent | null = null;
  const months = new Map<string, { month: string; pnl: number; count: number; wins: number }>();
  for (const r of realized) {
    if (r.pnl > 0) {
      wins++;
      gw += r.pnl;
    } else if (r.pnl < 0) {
      losses++;
      gl -= r.pnl;
    }
    if (!best || r.pnl > best.pnl) best = r;
    if (!worst || r.pnl < worst.pnl) worst = r;
    const k = r.date.slice(0, 7);
    const m = months.get(k) ?? { month: k, pnl: 0, count: 0, wins: 0 };
    m.pnl += r.pnl;
    m.count++;
    if (r.pnl > 0) m.wins++;
    months.set(k, m);
  }
  const count = realized.length;
  return {
    count,
    wins,
    losses,
    winRate: count ? wins / count : 0,
    avgWin: wins ? gw / wins : 0,
    avgLoss: losses ? -gl / losses : 0,
    profitFactor: gl > 0 ? gw / gl : null,
    total: gw - gl,
    best,
    worst,
    months: [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1)),
  };
}

export function round(n: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}
