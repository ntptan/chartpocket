// "RSI หลาย TF": for 4h / 1D / 1W / 1M, the prices where RSI reaches the oversold and overbought levels,
// and whether that timeframe is in either zone right now. ChartView draws the rows as price lines.
import type { MtfLevel } from '../../lib/rsiMtfView';
import { useEffect } from 'react';
import { create } from 'zustand';
import { rsiZone, type RsiZone } from '../../lib/indicators';
import { providerFor } from '../../lib/data/providers';
import type { Candle, IndicatorConfig, Timeframe } from '../../types';
import { useLast } from './chartState';

export const MTF_TFS: Timeframe[] = ['4h', '1d', '1w', '1M'];
export const mtfLabel = (t: Timeframe) => (t === '1d' ? '1D' : t === '1w' ? '1W' : t);

export interface MtfRow extends RsiZone {
  tf: Timeframe;
}

export const useRsiMtf = create<{ rows: MtfRow[]; low: number; high: number; set: (rows: MtfRow[], low: number, high: number) => void }>((set) => ({
  rows: [],
  low: 30,
  high: 70,
  set: (rows, low, high) => set({ rows, low, high }),
}));

const cache = new Map<string, { at: number; rows: Candle[] }>();
const FRESH = 5 * 60_000;

/** loads the four timeframes (cached 5 min) and keeps the rows current with the live price */
export function useRsiMtfData(symbol: string, cfg: IndicatorConfig | undefined) {
  const period = cfg?.params.period ?? 14;
  const low = cfg?.params.level ?? 30;
  const high = cfg?.params.upper ?? 70;
  const on = !!cfg?.visible;
  useEffect(() => {
    const st = useRsiMtf.getState();
    if (!on) return st.set([], low, high);
    let cancelled = false;
    const data = new Map<Timeframe, number[]>();
    const compute = () => {
      const live = useLast.getState().price;
      const rows: MtfRow[] = [];
      for (const tf of MTF_TFS) {
        const z = data.has(tf) ? rsiZone(data.get(tf)!, live, period, low, high) : null;
        if (z) rows.push({ ...z, tf });
      }
      if (!cancelled) useRsiMtf.getState().set(rows, low, high);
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
    st.set([], low, high);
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
  }, [symbol, on, period, low, high]);
}

/** rows → the price levels drawn on the chart (oversold / overbought per timeframe) */
export function mtfLevels(rows: MtfRow[]): MtfLevel[] {
  const out: MtfLevel[] = [];
  for (const r of rows) {
    const tf = mtfLabel(r.tf);
    if (r.os != null) out.push({ key: `${r.tf}|os`, tf, side: 'os', price: r.os, on: r.state === 'os' });
    if (r.ob != null) out.push({ key: `${r.tf}|ob`, tf, side: 'ob', price: r.ob, on: r.state === 'ob' });
  }
  return out;
}
