// "RSI หลาย TF": for 4h / 1D / 1W / 1M, the price where RSI reaches the oversold level,
// and whether that timeframe is oversold right now. ChartView draws the rows as price lines.
import { useEffect } from 'react';
import { create } from 'zustand';
import { rsiLevelPrice, rsiValues } from '../../lib/indicators';
import { providerFor } from '../../lib/data/providers';
import type { Candle, IndicatorConfig, Timeframe } from '../../types';
import { useLast } from './ChartView';

export const MTF_TFS: Timeframe[] = ['4h', '1d', '1w', '1M'];
export const mtfLabel = (t: Timeframe) => (t === '1d' ? '1D' : t === '1w' ? '1W' : t);

export interface MtfRow {
  tf: Timeframe;
  /** close that puts this timeframe's RSI at the level (null = would need a price under 0) */
  price: number | null;
  /** RSI now, with the live price as the forming bar's close */
  rsi: number;
  /** RSI now at or under the level */
  over: boolean;
}

export const useRsiMtf = create<{ rows: MtfRow[]; level: number; set: (rows: MtfRow[], level: number) => void }>((set) => ({
  rows: [],
  level: 30,
  set: (rows, level) => set({ rows, level }),
}));

/** one timeframe's row from its closes (last = forming bar) and the live price */
export function mtfRow(tf: Timeframe, closes: number[], live: number | null, period: number, level: number): MtfRow | null {
  if (closes.length < period + 2) return null;
  const c = live != null ? [...closes.slice(0, -1), live] : closes;
  const price = rsiLevelPrice(c, period, level);
  const r = rsiValues(c, period);
  const rsi = r[r.length - 1];
  if (rsi == null) return null;
  return { tf, price, rsi, over: rsi <= level };
}

const cache = new Map<string, { at: number; rows: Candle[] }>();
const FRESH = 5 * 60_000;

/** loads the four timeframes (cached 5 min) and keeps the rows current with the live price */
export function useRsiMtfData(symbol: string, cfg: IndicatorConfig | undefined) {
  const period = cfg?.params.period ?? 14;
  const level = cfg?.params.level ?? 30;
  const on = !!cfg?.visible;
  useEffect(() => {
    const st = useRsiMtf.getState();
    if (!on) return st.set([], level);
    let cancelled = false;
    const data = new Map<Timeframe, number[]>();
    const compute = () => {
      const live = useLast.getState().price;
      const rows = MTF_TFS.map((tf) => (data.has(tf) ? mtfRow(tf, data.get(tf)!, live, period, level) : null)).filter((r): r is MtfRow => !!r);
      if (!cancelled) useRsiMtf.getState().set(rows, level);
    };
    const load = () =>
      MTF_TFS.forEach((tf) => {
        const k = `${symbol}|${tf}`;
        const hit = cache.get(k);
        if (hit && Date.now() - hit.at < FRESH) {
          data.set(tf, hit.rows.map((c) => c.close));
          return compute();
        }
        providerFor(symbol)
          .getCandles(symbol, tf, { limit: 300 })
          .then((rows) => {
            cache.set(k, { at: Date.now(), rows });
            if (cancelled) return;
            data.set(tf, rows.map((c) => c.close));
            compute();
          })
          .catch(() => undefined);
      });
    st.set([], level);
    load();
    // bars close over time: reload every 5 min; the live price moves RSI in between
    const timer = setInterval(load, FRESH);
    let lastPrice = useLast.getState().price;
    const unsub = useLast.subscribe((s) => {
      if (s.price === lastPrice) return;
      lastPrice = s.price;
      compute();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      unsub();
    };
  }, [symbol, on, period, level]);
}
