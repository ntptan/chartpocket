import { useEffect, useMemo, useState } from 'react';
import { usePortfolio } from '../../store/portfolioStore';
import { useUi } from '../../store/uiStore';
import { useSettings } from '../../store/settingsStore';
import { computePortfolio, type PHolding } from '../portfolio';
import { fx } from '../fx';
import { isGold, isUS, isSET } from '../data/symbols';
import { tradesInUsd, usdPer } from '../portfolio/ccy';

export type Category = 'us' | 'th' | 'gold' | 'crypto';
export const CATEGORY_LABEL: Record<Category, string> = { us: 'หุ้น US', th: 'หุ้นไทย', gold: 'ทองคำ', crypto: 'คริปโต' };

export interface HoldingView {
  /** in the symbol's own currency (baht for SET) */
  h: PHolding;
  /** USD per one unit of the symbol's currency: value / cost / pnl / today are in USD */
  fx: number;
  symbol: string;
  category: Category;
  price: number | null;
  value: number;
  cost: number;
  pnl: number;
  pct: number;
  today: number;
  weight: number;
}

/** Allocation colours, in order of holding size. */
export const ALLOC_COLORS = ['#e5b442', '#3bb3a8', '#5b8def', '#f08a5d', '#9b7bea', '#e56b9a', '#a3b54a', '#7d8ba1'];

let thbCache: number | null = null;
/** Last loaded THB per USD, for code outside React (null until a component loaded it). */
export const lastUsdThb = () => thbCache;
/** Latest THB per USD (null until loaded / offline). */
export function useUsdThb(): number | null {
  const [r, setR] = useState(thbCache);
  useEffect(() => {
    if (r) return;
    // keep trying while there's no rate (offline / API down at startup), else ฿ quietly shows as $
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      fx.latest().then((v) => {
        if (stop) return;
        if (v) {
          thbCache = v;
          setR(v);
        } else timer = setTimeout(load, 30_000);
      });
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [r]);
  return r;
}

export function usePortfolioView() {
  const trades = usePortfolio((s) => s.trades);
  const quotes = useUi((s) => s.quotes);
  const method = useSettings((s) => s.costMethod);
  const thb = useUsdThb();
  const native = useMemo(() => computePortfolio(trades, method), [trades, method]);
  // totals, stats and yearly summaries add symbols up, so they run on USD amounts
  const usdTrades = useMemo(() => tradesInUsd(trades, thb), [trades, thb]);
  const res = useMemo(() => (usdTrades === trades ? native : computePortfolio(usdTrades, method)), [usdTrades, trades, native, method]);

  const open = Object.values(native.holdings).filter((h) => h.qty > 1e-9);
  let value = 0;
  let cost = 0;
  let today = 0;
  let missing = 0;
  const rows: HoldingView[] = open.map((h) => {
    const q = quotes[h.symbol];
    const price = q?.price ?? null;
    if (price == null) missing++;
    const fx = usdPer(h.symbol, thb);
    const v = h.qty * (price ?? h.avgCost) * fx;
    const c = h.totalCost * fx;
    const pnl = price == null ? 0 : v - c;
    const t = q ? h.qty * (q.price - q.ref) * fx : 0;
    value += v;
    cost += c;
    today += t;
    return {
      h,
      fx,
      symbol: h.symbol,
      category: isUS(h.symbol) ? 'us' : isSET(h.symbol) ? 'th' : isGold(h.symbol) ? 'gold' : 'crypto',
      price,
      value: v,
      cost: c,
      pnl,
      pct: c ? (pnl / c) * 100 : 0,
      today: t,
      weight: 0,
    };
  });
  for (const r of rows) r.weight = value ? (r.value / value) * 100 : 0;
  rows.sort((a, b) => b.value - a.value);

  const all = Object.values(res.holdings);
  const realized = all.reduce((a, h) => a + h.realizedPnl, 0);
  const dividends = all.reduce((a, h) => a + h.dividends - h.dividendTax, 0);
  const unreal = value - cost;
  return {
    res,
    usdTrades,
    rows,
    totals: {
      value,
      cost,
      unreal,
      unrealPct: cost ? (unreal / cost) * 100 : 0,
      today,
      todayPct: value - today ? (today / (value - today)) * 100 : 0,
      realized,
      dividends,
      total: unreal + realized + dividends,
      missing,
    },
  };
}

/** Formats a USD amount in the chosen display currency, or hides it. */
export function useMoney() {
  const ccy = useSettings((s) => s.displayCcy);
  const hide = useSettings((s) => s.hideAmounts);
  const thb = useUsdThb();
  return useMemo(() => {
    const useThb = ccy === 'THB' && !!thb;
    return (usd: number | null | undefined, opts: { signed?: boolean; force?: boolean } = {}): string => {
      if (usd == null || !Number.isFinite(usd)) return '—';
      if (hide && !opts.force) return '••••';
      const v = useThb ? usd * thb! : usd;
      const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: useThb && Math.abs(v) >= 1000 ? 0 : 2, maximumFractionDigits: useThb && Math.abs(v) >= 1000 ? 0 : 2 });
      const sign = v < 0 ? '−' : opts.signed && v > 0 ? '+' : '';
      return `${sign}${useThb ? '฿' : '$'}${s}`;
    };
  }, [ccy, hide, thb]);
}
