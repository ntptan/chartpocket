// Creates and updates lightweight-charts series for each indicator config.
import { HistogramSeries, LineSeries, LineStyle, type IChartApi, type ISeriesApi, type SeriesType, type UTCTimestamp } from 'lightweight-charts';
import type { Candle, IndicatorConfig, LinePoint } from '../../types';
import { atr, bollinger, ema, macd, rsi, sma, stochRsi, supertrend, vwap } from '../../lib/indicators';
import { INDICATOR_DEFAULTS } from '../../store/chartStore';
import { nyParts } from '../../lib/data/marketClock';

type Line = { time: UTCTimestamp; value: number; color?: string };
type Pt = Line | { time: UTCTimestamp };

interface Built {
  series: ISeriesApi<SeriesType>[];
  compute: (c: Candle[]) => Pt[][];
}

const T = (t: number) => t as UTCTimestamp;
const lp = (pts: LinePoint[]): Line[] => pts.map((p) => ({ time: T(p.time), value: p.value }));

function line(chart: IChartApi, color: string, pane: number, width: 1 | 2 = 2, title = '') {
  return chart.addSeries(
    LineSeries,
    { color, lineWidth: width, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, title },
    pane,
  );
}

function buildOne(chart: IChartApi, cfg: IndicatorConfig, pane: number, isUs: boolean): Built {
  const p = cfg.params;
  switch (cfg.kind) {
    case 'sma':
      return { series: [line(chart, cfg.color, 0, 2, `SMA ${p.period}`)], compute: (c) => [lp(sma(c, p.period))] };
    case 'ema':
      return { series: [line(chart, cfg.color, 0, 2, `EMA ${p.period}`)], compute: (c) => [lp(ema(c, p.period))] };
    case 'bb': {
      const s = [line(chart, cfg.color, 0, 1), line(chart, cfg.color, 0, 1, `BB ${p.period}`), line(chart, cfg.color, 0, 1)];
      s[1].applyOptions({ lineStyle: LineStyle.Dashed });
      return {
        series: s,
        compute: (c) => {
          const b = bollinger(c, p.period, p.mult);
          return [
            b.map((x) => ({ time: T(x.time), value: x.upper })),
            b.map((x) => ({ time: T(x.time), value: x.middle })),
            b.map((x) => ({ time: T(x.time), value: x.lower })),
          ];
        },
      };
    }
    case 'vwap': {
      // US stocks: session resets each New York trading day; crypto: each UTC day
      const key = isUs ? (t: number) => Number(nyParts(t * 1000).date.replace(/-/g, '')) : undefined;
      return { series: [line(chart, cfg.color, 0, 2, 'VWAP')], compute: (c) => [lp(vwap(c, key))] };
    }
    case 'rsi': {
      const s = line(chart, cfg.color, pane, 2);
      s.createPriceLine({ price: 70, color: '#64748b', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
      s.createPriceLine({ price: 30, color: '#64748b', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
      const b: Built = { series: [s], compute: (c) => [lp(rsi(c, p.period))] };
      return b;
    }
    case 'rsimtf':
      // price lines from other timeframes: drawn by ChartView (useRsiMtf), nothing per bar here
      return { series: [], compute: () => [] };
    case 'macd': {
      const h = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
      const m = line(chart, '#38bdf8', pane, 2);
      const sg = line(chart, '#f97316', pane, 2);
      const b: Built = {
        series: [h, m, sg],
        compute: (c) => {
          const r = macd(c, p.fast, p.slow, p.signal);
          return [
            r
              .filter((x) => x.hist != null)
              .map((x) => ({ time: T(x.time), value: x.hist as number, color: (x.hist as number) >= 0 ? '#22c55e99' : '#ef444499' })),
            r.map((x) => ({ time: T(x.time), value: x.macd })),
            r.filter((x) => x.signal != null).map((x) => ({ time: T(x.time), value: x.signal as number })),
          ];
        },
      };
      return b;
    }
    case 'supertrend': {
      // one line, coloured per point: green under price in an uptrend, red above it in a downtrend
      const s = line(chart, '#22c55e', 0, 2, `ST ${p.period},${p.mult}`);
      return {
        series: [s],
        // a gap where the trend flips, so the two sides aren't joined by a vertical stroke
        compute: (c) =>
          [
            supertrend(c, p.period, p.mult).map((x, i, all) =>
              i > 0 && all[i - 1].up !== x.up ? ({ time: T(x.time) } as Line) : { time: T(x.time), value: x.value, color: x.up ? '#22c55e' : '#ef4444' },
            ),
          ],
      };
    }
    case 'atr':
      return { series: [line(chart, cfg.color, pane, 2)], compute: (c) => [lp(atr(c, p.period))] };
    case 'stochrsi': {
      const k = line(chart, '#38bdf8', pane, 2);
      const d = line(chart, '#f97316', pane, 2);
      k.createPriceLine({ price: 80, color: '#64748b', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
      k.createPriceLine({ price: 20, color: '#64748b', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
      const b: Built = {
        series: [k, d],
        compute: (c) => {
          const r = stochRsi(c, p.rsi, p.stoch, p.k, p.d);
          return [
            r.map((x) => ({ time: T(x.time), value: x.k })),
            r.filter((x) => x.d != null).map((x) => ({ time: T(x.time), value: x.d as number })),
          ];
        },
      };
      return b;
    }
  }
}

export class IndicatorLayer {
  private built: (Built & { id: string })[] = [];
  private lastLen = 0;
  /** indicator id of each lower pane, top to bottom */
  private paneIds: string[] = [];
  /** stretch factors set by the last rebuild, to tell a user drag from the defaults */
  private applied: number[] = [];

  constructor(private chart: IChartApi) {}

  rebuild(configs: IndicatorConfig[], candles: Candle[], isUs: boolean, ratio: Record<string, number> = {}): void {
    this.clear();
    let pane = 1;
    for (const cfg of configs) {
      if (!cfg.visible) continue;
      const isPane = INDICATOR_DEFAULTS[cfg.kind].pane;
      this.built.push({ ...buildOne(this.chart, cfg, isPane ? pane : 0, isUs), id: cfg.id });
      if (isPane) {
        this.paneIds.push(cfg.id);
        pane++;
      }
    }
    // main pane gets most of the space; each indicator pane a fixed share, or the size the user dragged it to
    const panes = this.chart.panes();
    const main = panes.length > 2 ? 2.2 : 3;
    panes[0]?.setStretchFactor(main);
    for (let i = 1; i < panes.length; i++) {
      const r = ratio[this.paneIds[i - 1]];
      panes[i].setStretchFactor(r > 0 ? r * main : 1);
    }
    this.applied = panes.map((p) => p.getStretchFactor());
    this.setAll(candles);
  }

  /** each indicator pane's size as a share of the main pane — empty unless the user dragged a pane border since the last rebuild */
  ratios(): Record<string, number> {
    const panes = this.chart.panes();
    if (panes.length < 2 || panes.every((p, i) => Math.abs(p.getStretchFactor() - (this.applied[i] ?? 0)) < 1e-6)) return {};
    const main = panes[0]?.getStretchFactor() || 1;
    return Object.fromEntries(this.paneIds.map((id, i) => [id, (panes[i + 1]?.getStretchFactor() ?? 0) / main]).filter(([, r]) => (r as number) > 0));
  }

  setAll(candles: Candle[]): void {
    this.lastLen = candles.length;
    for (const b of this.built) {
      const data = b.compute(candles);
      b.series.forEach((s, i) => s.setData(data[i] ?? []));
    }
  }

  /** Live update: recompute and push only the last point (full reset when bars were inserted). */
  update(candles: Candle[]): void {
    if (candles.length - this.lastLen > 1 || candles.length < this.lastLen) return this.setAll(candles);
    this.lastLen = candles.length;
    for (const b of this.built) {
      const data = b.compute(candles);
      b.series.forEach((s, i) => {
        const d = data[i] ?? [];
        const last = d[d.length - 1];
        if (last) s.update(last);
      });
    }
  }

  /** Each indicator's values at the hovered bar (crosshair data), else at its latest point. */
  values(hovered?: Map<ISeriesApi<SeriesType>, unknown>): Record<string, (number | null)[]> {
    const out: Record<string, (number | null)[]> = {};
    for (const b of this.built) {
      out[b.id] = b.series.map((s) => {
        let p: unknown;
        if (hovered) p = hovered.get(s);
        else {
          const d = s.data();
          p = d[d.length - 1];
        }
        const v = (p as { value?: number } | undefined)?.value;
        return typeof v === 'number' && Number.isFinite(v) ? v : null;
      });
    }
    return out;
  }

  clear(): void {
    for (const b of this.built) b.series.forEach((s) => this.chart.removeSeries(s));
    this.built = [];
    this.paneIds = [];
    const panes = this.chart.panes();
    for (let i = panes.length - 1; i >= 1; i--) {
      try {
        this.chart.removePane(i);
      } catch {
        /* already removed */
      }
    }
  }
}
