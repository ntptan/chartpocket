import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { create } from 'zustand';
import type { Candle, Drawing, DrawingPoint, DrawingType } from '../../types';
import { TF_SECONDS } from '../../types';
import { useChart } from '../../store/chartStore';
import { useSettings } from '../../store/settingsStore';
import { useReplay } from '../../store/replayStore';
import { lineOf, useDrawings, waveColor } from '../../store/drawingStore';
import { defaultPosition } from '../../lib/position';
import { WaveAssist } from './drawings/WaveAssist';
import { suggestionParts, suggestWaves } from '../../lib/elliott/suggest';
import { isWaveType, pivotSide } from '../../lib/elliott';
import { useAlerts } from '../../store/alertStore';
import { usePortfolio } from '../../store/portfolioStore';
import { useUi, toast } from '../../store/uiStore';
import { providerFor } from '../../lib/data/providers';
import { isUS } from '../../lib/data/symbols';
import { ProviderError } from '../../lib/data/DataProvider';
import { heikinAshi, nextHeikin } from '../../lib/heikinAshi';
import { computePortfolio, splitFactorAfter } from '../../lib/portfolio';
import { crosshairLabel, tickLabel, zonedToUtc } from '../../lib/time';
import { fmtPrice, fmtQty, vibrate } from '../../lib/format';
import { IndicatorLayer } from './indicatorSeries';
import { PaneControls } from './PaneControls';
import { DrawingsPrimitive } from './drawings/DrawingsPrimitive';
import { Icon } from '../common/Icon';
import { DrawOverlay, type DrawMods } from './drawings/DrawOverlay';
import { chartCtl, useLegend } from './chartCtl';
import { ChartLegend } from './ChartLegend';
import { ChartMenu, type MenuAt } from './ChartMenu';
import { shortName } from '../../lib/data/symbols';
import { mtfLabel, mtfLevels, useRsiMtf, useRsiMtfData } from './rsiMtf';
import { MoodWindow } from './MoodWindow';
import { tradeLabels, type TradeLabel } from './tradeLabels';
import { anchorPrice } from '../../lib/drawAlerts';
import { labelledLevels, offscreenLevels, rangeToShow, type MtfLevel } from '../../lib/rsiMtfView';
import { useDesktop } from '../../lib/hooks/useDesktop';
import { alignCompare, closeAt, COMPARE_COLORS, mergeBar } from '../../lib/compare';

/**
 * Price-scale margins while a drawing is selected: on a phone, room for the drawing's strip at the bottom.
 * A computer keeps the chart still (a line that jumps away on click can't be dragged or double-clicked).
 */
function selMargins(t: DrawingType | null): { top: number; bottom: number } {
  if (!t || window.matchMedia('(min-width: 1024px)').matches) return { top: 0.08, bottom: 0.22 };
  // phone: the drawing's strip sits at the bottom (taller for wave counts / long-short)
  return { top: 0.08, bottom: isWaveType(t) || t === 'long' || t === 'short' ? 0.36 : 0.28 };
}

/** keep alerts linked to a horizontal / trend line on it after the line moves */
export function syncLinkedAlerts(d: Drawing) {
  // zone edge / Fib level: the level moves with the drawing
  for (const a of useAlerts.getState().alerts.filter((a) => a.drawingId === d.id && !a.deletedAt && (a.params.edge || a.params.level != null))) {
    const price = anchorPrice(d, a.params);
    if (price != null) useAlerts.getState().update(a.id, { params: { ...a.params, price }, lastPrice: undefined });
  }
  const line = lineOf(d);
  if (d.type !== 'hline' && !line) return;
  for (const a of useAlerts.getState().alerts.filter((a) => a.drawingId === d.id && !a.deletedAt))
    useAlerts.getState().update(a.id, { params: line ? { ...a.params, line } : { ...a.params, price: d.points[0].price }, lastPrice: undefined });
}

// undo / redo moves lines back and forth: their alerts follow
useDrawings.subscribe((s, prev) => {
  const undo = s.future.length > prev.future.length;
  const redo = s.past.length > prev.past.length && s.future.length < prev.future.length;
  if (!undo && !redo) return;
  const ids = new Set(useAlerts.getState().alerts.filter((a) => a.drawingId && !a.deletedAt).map((a) => a.drawingId));
  for (const d of s.drawings) if (ids.has(d.id) && !d.deletedAt) syncLinkedAlerts(d);
});

/** two-point tools whose angle Shift can lock */
const SNAP_TOOLS = new Set<DrawingType>(['trend', 'ray', 'measure', 'arrow']);

// show the "drag to move" tip only the first few times a drawing is selected
const TIP_KEY = 'cp-drag-tip';
const dragTips = () => Number(localStorage.getItem(TIP_KEY) ?? 0);
const bumpDragTips = () => localStorage.setItem(TIP_KEY, String(dragTips() + 1));
import { DrawingToolbar } from './drawings/DrawingToolbar';

const MAX_BARS = 5000;
const T = (t: number) => t as UTCTimestamp;

/** Hovered bar (long-press crosshair) for the OHLC legend. */
export const useHover = create<{ bar: Candle | null; price: number | null; set: (b: Candle | null, p: number | null) => void }>((set) => ({
  bar: null,
  price: null,
  set: (bar, price) => set({ bar, price }),
}));

/** Last price / change for the header; the latest bar for the desktop legend. */
export const useLast = create<{
  price: number | null;
  ref: number | null;
  bar: Candle | null;
  prev: Candle | null;
  set: (p: number | null, r: number | null) => void;
  setBars: (c: Candle[]) => void;
}>((set) => ({
  price: null,
  ref: null,
  bar: null,
  prev: null,
  set: (price, ref) => set({ price, ref }),
  setBars: (c) => set({ bar: c[c.length - 1] ? { ...c[c.length - 1] } : null, prev: c[c.length - 2] ?? null }),
}));

export function themeOptions(dark: boolean) {
  return {
    layout: {
      background: { type: ColorType.Solid, color: dark ? '#0f1115' : '#ffffff' },
      textColor: dark ? '#9aa3b2' : '#4b5563',
      panes: { separatorColor: dark ? '#2a2f3a' : '#e5e7eb' },
    },
    grid: {
      vertLines: { color: dark ? '#1b1f27' : '#f1f3f6' },
      horzLines: { color: dark ? '#1b1f27' : '#f1f3f6' },
    },
    rightPriceScale: { borderColor: dark ? '#2a2f3a' : '#e5e7eb' },
    timeScale: { borderColor: dark ? '#2a2f3a' : '#e5e7eb' },
  };
}

/** Puts the "fit" button at the bottom of the main price pane (36px above its edge). */
function fitButtonStyle(chart: IChartApi | null): CSSProperties {
  const panes = chart?.panes() ?? [];
  if (panes.length < 2) return { bottom: 36 };
  return { top: Math.max(8, panes[0].getHeight() - 44) };
}

export function ChartView() {
  const host = useRef<HTMLDivElement>(null);
  const desk = useDesktop();
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const candlesRef = useRef<Candle[]>([]);
  /** replay: every bar (candlesRef then holds only the ones shown so far) */
  const fullRef = useRef<Candle[] | null>(null);
  const replayRef = useRef({ enter: (_t: number) => {} });
  const haRef = useRef<Candle[]>([]);
  const indRef = useRef<IndicatorLayer | null>(null);
  const primRef = useRef<DrawingsPrimitive | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const tradeTextRef = useRef<TradeLabel[]>([]);
  const linesRef = useRef<IPriceLine[]>([]);
  const loadingMore = useRef(false);
  const exhausted = useRef(false);
  const pendingFlush = useRef(false);
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);

  const symbol = useChart((s) => s.symbol);
  const tf = useChart((s) => s.tf);
  const chartType = useChart((s) => s.chartType);
  const indicators = useChart((s) => s.indicators);
  const theme = useSettings((s) => s.theme);
  // computer: the market-mood card lives under the right panel; floats on the chart only when that panel is closed
  const deskPanel = useSettings((s) => s.deskPanel);
  const upColor = useSettings((s) => s.upColor);
  const downColor = useSettings((s) => s.downColor);
  const tz = useSettings((s) => s.timezone);
  const alpacaKey = useSettings((s) => s.alpacaKey);
  const tfRef = useRef(tf);
  tfRef.current = tf;
  const typeRef = useRef(chartType);
  typeRef.current = chartType;

  // ---------- chart instance ----------
  useEffect(() => {
    const el = host.current!;
    const chart = createChart(el, {
      autoSize: true,
      ...themeOptions(useSettings.getState().theme === 'dark'),
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { scaleMargins: { top: 0.08, bottom: 0.22 } },
      // minBarSpacing below the default 0.5 so a long wave count fits on a short timeframe ("ไปที่คลื่น")
      timeScale: { rightOffset: 6, barSpacing: 7, minBarSpacing: 0.1, timeVisible: true, secondsVisible: false },
      handleScale: { axisPressedMouseMove: true, pinch: true, mouseWheel: true },
      // drag moves the chart any way, like other chart apps; dragging the price axis stretches it
      handleScroll: { horzTouchDrag: true, vertTouchDrag: true, pressedMouseMove: true, mouseWheel: true },
      kineticScroll: { touch: true, mouse: false },
    });
    chartRef.current = chart;
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volRef.current = vol;
    indRef.current = new IndicatorLayer(chart);
    primRef.current = new DrawingsPrimitive(
      () => candlesRef.current,
      () => TF_SECONDS[tfRef.current],
    );

    const onDbl = (p: MouseEventParams<Time>) => {
      // a double-click on a drawing opens its style instead (see the drag effect)
      if (p.point && primRef.current?.hit(p.point.x, p.point.y, el.clientWidth)) return;
      chart.timeScale().resetTimeScale();
      chart.priceScale('right').setAutoScale(true);
      setAutoFit(true);
    };
    chart.subscribeDblClick(onDbl);
    return () => {
      chart.unsubscribeDblClick(onDbl);
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  // ---------- price fit ----------
  // dragging up/down (or stretching the price axis) turns auto-fit off; show a button to bring it back
  const [autoFit, setAutoFit] = useState(true);
  useEffect(() => {
    const el = host.current!;
    const check = () => setAutoFit(chartRef.current?.priceScale('right').options().autoScale ?? true);
    el.addEventListener('pointerup', check);
    el.addEventListener('touchend', check);
    el.addEventListener('wheel', check, { passive: true });
    return () => {
      el.removeEventListener('pointerup', check);
      el.removeEventListener('touchend', check);
      el.removeEventListener('wheel', check);
    };
  }, []);
  // the chart library only drags prices once auto-fit is off, so the first up/down drag turns it off and moves the prices itself
  useEffect(() => {
    const el = host.current!;
    let g: { id: number; x: number; y: number; from: number; to: number; perPx: number; vertical: boolean | null } | null = null;
    const down = (e: PointerEvent) => {
      const chart = chartRef.current;
      const s = mainRef.current;
      if (!chart || !s || g || useDrawings.getState().tool) return;
      const ps = chart.priceScale('right');
      if (!ps.options().autoScale) return; // already free: the library drags it
      const r = el.getBoundingClientRect();
      const y = e.clientY - r.top;
      // main pane only, and not on the price axis (dragging there stretches)
      if (y > chart.panes()[0].getHeight() || e.clientX - r.left > r.width - ps.width()) return;
      const range = ps.getVisibleRange();
      const a = s.coordinateToPrice(0);
      const b = s.coordinateToPrice(100);
      if (!range || a == null || b == null) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, from: range.from, to: range.to, perPx: ((a as number) - (b as number)) / 100, vertical: null };
    };
    const move = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (g.vertical === null) {
        if (Math.hypot(dx, dy) < 8) return;
        // mostly sideways: leave it to the library and keep auto-fit
        g.vertical = Math.abs(dy) > Math.abs(dx) * 0.5;
        if (!g.vertical) return void (g = null);
        chartRef.current?.priceScale('right').setAutoScale(false);
        setAutoFit(false);
      }
      chartRef.current?.priceScale('right').setVisibleRange({ from: g.from + dy * g.perPx, to: g.to + dy * g.perPx });
    };
    const end = (e: PointerEvent) => {
      if (g && e.pointerId === g.id) g = null;
    };
    const second = (e: PointerEvent) => {
      // a second finger means pinch: stop
      if (g && e.pointerId !== g.id) g = null;
    };
    el.addEventListener('pointerdown', second, true);
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      el.removeEventListener('pointerdown', second, true);
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);
  const fitPrice = () => {
    chartRef.current?.priceScale('right').setAutoScale(true);
    setAutoFit(true);
  };
  // a new symbol or timeframe starts fitted
  useEffect(fitPrice, [symbol, tf]);

  // ---------- theme / colors / time zone ----------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      ...themeOptions(theme === 'dark'),
      localization: {
        timeFormatter: (t: Time) => crosshairLabel(t as number, tz, TF_SECONDS[tfRef.current] < 86400),
      },
      timeScale: { tickMarkFormatter: (t: Time, type: number) => tickLabel(t as number, type, tz) },
    });
    mainRef.current?.applyOptions(
      chartType === 'candle' || chartType === 'heikin'
        ? { upColor, downColor, borderUpColor: upColor, borderDownColor: downColor, wickUpColor: upColor, wickDownColor: downColor }
        : {},
    );
    setDataVersion((v) => v + 1); // repaint volume colors
  }, [theme, upColor, downColor, tz, chartType]);

  // ---------- main series by chart type ----------
  const toMain = useCallback(
    (c: Candle[]) => {
      if (chartType === 'heikin') return heikinAshi(c).map((x) => ({ time: T(x.time), open: x.open, high: x.high, low: x.low, close: x.close }));
      if (chartType === 'candle') return c.map((x) => ({ time: T(x.time), open: x.open, high: x.high, low: x.low, close: x.close }));
      return c.map((x) => ({ time: T(x.time), value: x.close }));
    },
    [chartType],
  );

  const toMainRef = useRef(toMain);
  toMainRef.current = toMain;

  useEffect(() => {
    const chart = chartRef.current!;
    const { upColor: up, downColor: down } = useSettings.getState();
    let s: ISeriesApi<SeriesType>;
    if (chartType === 'line') s = chart.addSeries(LineSeries, { color: '#3b82f6', lineWidth: 2 });
    else if (chartType === 'area')
      s = chart.addSeries(AreaSeries, { lineColor: '#3b82f6', topColor: '#3b82f655', bottomColor: '#3b82f605', lineWidth: 2 });
    else
      s = chart.addSeries(CandlestickSeries, {
        upColor: up,
        downColor: down,
        borderUpColor: up,
        borderDownColor: down,
        wickUpColor: up,
        wickDownColor: down,
      });
    s.attachPrimitive(primRef.current!);
    mainRef.current = s;
    markersRef.current = createSeriesMarkers(s, []);
    const tradeText = tradeLabels(chart, s, tradeTextRef.current);
    s.attachPrimitive(tradeText);
    if (candlesRef.current.length) {
      s.setData(toMain(candlesRef.current));
      haRef.current = heikinAshi(candlesRef.current);
    }
    setDataVersion((v) => v + 1);
    return () => {
      s.detachPrimitive(primRef.current!);
      markersRef.current?.detach();
      markersRef.current = null;
      s.detachPrimitive(tradeText);
      linesRef.current = [];
      chart.removeSeries(s);
      mainRef.current = null;
    };
  }, [chartType, toMain]);

  // ---------- data: history + live ----------
  const volData = useCallback((c: Candle[]) => {
    const { upColor: up, downColor: down } = useSettings.getState();
    return c.map((x) => ({ time: T(x.time), value: x.volume, color: (x.close >= x.open ? up : down) + '66' }));
  }, []);

  const flush = useCallback(() => {
    pendingFlush.current = false;
    const c = candlesRef.current;
    const last = c[c.length - 1];
    if (!last || !mainRef.current) return;
    const type = typeRef.current;
    if (type === 'heikin') {
      const ha = haRef.current;
      if (ha.length && ha[ha.length - 1].time === last.time) ha[ha.length - 1] = nextHeikin(ha[ha.length - 2], last);
      else ha.push(nextHeikin(ha[ha.length - 1], last));
      const h = ha[ha.length - 1];
      mainRef.current.update({ time: T(h.time), open: h.open, high: h.high, low: h.low, close: h.close });
    } else if (type === 'candle') {
      mainRef.current.update({ time: T(last.time), open: last.open, high: last.high, low: last.low, close: last.close });
    } else {
      mainRef.current.update({ time: T(last.time), value: last.close });
    }
    const { upColor: up, downColor: down } = useSettings.getState();
    volRef.current?.update({ time: T(last.time), value: last.volume, color: (last.close >= last.open ? up : down) + '66' });
    indRef.current?.update(c);
    cmpLastRef.current();
    useLast.getState().set(last.close, useLast.getState().ref);
    useLast.getState().setBars(c);
    if (!useHover.getState().bar && indRef.current) useLegend.getState().set(indRef.current.values());
  }, []);

  useEffect(() => {
    let cancelled = false;
    const provider = providerFor(symbol);
    exhausted.current = false;
    if (fullRef.current || useReplay.getState().mode !== 'off') {
      fullRef.current = null;
      useReplay.getState().set({ mode: 'off', playing: false, time: null, hidden: 0 });
    }
    candlesRef.current = [];
    haRef.current = [];
    setStatus('loading');
    setError('');
    useLast.getState().set(null, null);
    useLast.getState().setBars([]);
    useHover.getState().set(null, null);
    // drop the previous symbol's bars right away so they never show under a new name
    mainRef.current?.setData([]);
    volRef.current?.setData([]);
    indRef.current?.setAll([]);

    let unsub: (() => void) | null = null;
    provider
      .getCandles(symbol, tf, { limit: 500 })
      .then((rows) => {
        if (cancelled) return;
        candlesRef.current = rows;
        haRef.current = heikinAshi(rows);
        mainRef.current?.setData(toMainRef.current(rows));
        volRef.current?.setData(volData(rows));
        chartRef.current?.timeScale().resetTimeScale();
        chartRef.current?.priceScale('right').setAutoScale(true);
        setStatus('ok');
        setDataVersion((v) => v + 1);
        const last = rows[rows.length - 1];
        if (last) useLast.getState().set(last.close, null);
        useLast.getState().setBars(rows);
        unsub = provider.subscribeCandles(symbol, tf, (c) => {
          // replaying: new bars join the hidden part, the chart stays where the replay is
          const replaying = fullRef.current;
          const arr = replaying ?? candlesRef.current;
          const lastC = arr[arr.length - 1];
          if (lastC && c.time === lastC.time) arr[arr.length - 1] = c;
          else if (!lastC || c.time > lastC.time) {
            arr.push(c);
            if (arr.length > MAX_BARS) {
              arr.splice(0, arr.length - MAX_BARS);
              haRef.current = heikinAshi(arr);
            }
          } else return;
          if (replaying) return useReplay.getState().set({ hidden: arr.length - candlesRef.current.length });
          if (!pendingFlush.current) {
            pendingFlush.current = true;
            requestAnimationFrame(flush);
          }
        });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setStatus('error');
        setError(e instanceof ProviderError || e instanceof Error ? e.message : 'โหลดข้อมูลกราฟไม่ได้');
      });

    // reference price for % change in the header (24h open / previous close)
    provider
      .getQuotes([symbol])
      .then((q) => !cancelled && q[0] && useLast.getState().set(useLast.getState().price ?? q[0].price, q[0].ref))
      .catch(() => undefined);

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [symbol, tf, reload, alpacaKey, volData, flush]);

  // ---------- older bars: infinite scroll, and "ไปที่คลื่น" when a count is further back ----------
  /** loads one page of older bars: >0 = bars added, 0 = no more, -1 = busy / not now */
  const loadOlder = useCallback((): Promise<number> => {
    const c = candlesRef.current;
    if (loadingMore.current || fullRef.current) return Promise.resolve(-1);
    if (exhausted.current || !c.length || c.length >= MAX_BARS) return Promise.resolve(0);
    const chart = chartRef.current!;
    loadingMore.current = true;
    const sym = useChart.getState().symbol;
    const ctf = useChart.getState().tf;
    return providerFor(sym)
      .getCandles(sym, ctf, { endTime: c[0].time, limit: 500 })
      .then((older) => {
        if (sym !== useChart.getState().symbol || ctf !== useChart.getState().tf) return -1;
        const fresh = older.filter((o) => o.time < c[0].time);
        if (!fresh.length) {
          exhausted.current = true;
          return 0;
        }
        const vr = chart.timeScale().getVisibleLogicalRange();
        const merged = [...fresh, ...candlesRef.current].slice(0, MAX_BARS);
        candlesRef.current = merged;
        haRef.current = heikinAshi(merged);
        mainRef.current?.setData(toMainRef.current(merged));
        volRef.current?.setData(volData(merged));
        indRef.current?.setAll(merged);
        if (vr) chart.timeScale().setVisibleLogicalRange({ from: vr.from + fresh.length, to: vr.to + fresh.length });
        setDataVersion((v) => v + 1);
        return fresh.length;
      })
      .catch(() => 0)
      .finally(() => {
        // simple debounce so fast swipes don't hammer the API
        setTimeout(() => (loadingMore.current = false), 400);
      });
  }, [volData]);

  useEffect(() => {
    const chart = chartRef.current!;
    const onRange = (range: { from: number; to: number } | null) => {
      if (!range || range.from > 30) return;
      void loadOlder();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    return () => chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
  }, [loadOlder]);

  // the latest wave count of this symbol, when none of it is on screen (switched to a shorter timeframe, scrolled away)
  const [offWave, setOffWave] = useState<{ id: string; side: 'left' | 'right' } | null>(null);
  useEffect(() => {
    const chart = chartRef.current!;
    let raf = 0;
    const check = () => {
      raf = 0;
      const geo = primRef.current?.geo;
      const st = useDrawings.getState();
      const sym = useChart.getState().symbol;
      let d: (typeof st.drawings)[number] | null = null;
      for (const x of st.drawings)
        if (x.symbol === sym && !x.deletedAt && !x.off && isWaveType(x.type) && (!d || x.updatedAt > d.updatedAt)) d = x;
      if (!geo || !d || st.hidden || !candlesRef.current.length || useReplay.getState().mode !== 'off') return setOffWave(null);
      const w = chart.timeScale().width();
      const xs = d.points.map((p) => geo.x(p.time));
      const id = d.id;
      const side = xs.every((x) => x == null || x < 0) ? 'left' : xs.every((x) => x != null && x > w) ? 'right' : null;
      setOffWave((o) => (side == null ? null : o?.id === id && o.side === side ? o : { id, side }));
    };
    const later = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    later();
    chart.timeScale().subscribeVisibleLogicalRangeChange(later);
    const unsub = useDrawings.subscribe((s, p) => (s.drawings !== p.drawings || s.hidden !== p.hidden) && later());
    return () => {
      cancelAnimationFrame(raf);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(later);
      unsub();
    };
  }, [dataVersion, symbol, tf]);

  const jumpToWave = async (id: string) => {
    const d = useDrawings.getState().drawings.find((x) => x.id === id);
    const chart = chartRef.current;
    if (!d || !chart) return;
    const t0 = Math.min(...d.points.map((p) => p.time));
    const t1 = Math.max(...d.points.map((p) => p.time));
    // the count starts before the loaded bars: fetch older pages until it is covered
    for (let k = 0; k < 40 && candlesRef.current.length && candlesRef.current[0].time > t0; k++) {
      const n = await loadOlder();
      if (n === 0) break;
      if (n < 0) await new Promise((r) => setTimeout(r, 250));
    }
    const geo = primRef.current?.geo;
    const c = candlesRef.current;
    if (!geo || !c.length) return;
    const l0 = geo.bars(c[0].time, t0);
    const l1 = geo.bars(c[0].time, t1);
    if (l0 == null || l1 == null) return;
    const span = Math.max(l1 - l0, 5);
    // room on the right for the next wave's targets
    chart.timeScale().setVisibleLogicalRange({ from: l0 - span * 0.15, to: l1 + Math.max(span * 0.45, 8) });
    fitPrice();
    useDrawings.getState().select(id);
  };

  // ---------- indicators ----------
  // bumped after each rebuild so the pane buttons re-measure the new panes
  const [paneVer, setPaneVer] = useState(0);
  useEffect(() => {
    if (status !== 'ok') return;
    indRef.current?.rebuild(indicators, candlesRef.current, isUS(symbol), useChart.getState().paneRatio);
    useLegend.getState().set(indRef.current?.values() ?? {});
    setPaneVer((v) => v + 1);
  }, [indicators, status, symbol, tf]);
  // remember pane heights after the user drags a border between panes (kept across symbol / tf / reload)
  useEffect(() => {
    const save = () => {
      const r = indRef.current?.ratios() ?? {};
      const old = useChart.getState().paneRatio;
      if (Object.entries(r).some(([id, v]) => Math.abs(v - (old[id] ?? 0)) > 0.01)) useChart.getState().setPaneRatio(r);
    };
    window.addEventListener('pointerup', save);
    return () => window.removeEventListener('pointerup', save);
  }, []);
  const indOff = useMemo(() => indicators.filter((c) => !c.visible).length, [indicators]);
  useEffect(() => {
    if (indRef.current && !useHover.getState().bar) useLegend.getState().set(indRef.current.values());
  }, [dataVersion]);

  // ---------- price axis mode (desktop bottom bar: % / log) ----------
  const scaleMode = useChart((s) => s.scaleMode);
  const compare = useChart((s) => s.compare);

  // ---------- compare: other symbols as % lines on the same axis ----------
  const cmpRows = useRef(new Map<string, Candle[]>());
  const cmpSeries = useRef(new Map<string, ISeriesApi<'Line'>>());
  /** when each cached series was last fresh (fetch or live tick) — stale ones are fetched again */
  const cmpAt = useRef(new Map<string, number>());
  const [cmpTick, setCmpTick] = useState(0);
  /** the compare point on the main chart's last bar: follows live ticks of either side */
  const cmpLast = useCallback((sym?: string) => {
    const c = candlesRef.current;
    const t = c[c.length - 1]?.time;
    if (t == null || fullRef.current) return;
    for (const [s, ser] of cmpSeries.current) {
      if (sym && s !== sym) continue;
      const rows = cmpRows.current.get(`${s}|${tfRef.current}`);
      const v = rows && closeAt(rows, t);
      if (v == null || !ser.data().length) continue;
      try {
        ser.update({ time: T(t), value: v });
      } catch {
        /* older than the series' last point: the next full redraw fixes it */
      }
    }
  }, []);
  const cmpLastRef = useRef(cmpLast);
  useEffect(() => {
    let cancelled = false;
    const unsubs: (() => void)[] = [];
    for (const sym of compare) {
      const k = `${sym}|${tf}`;
      const provider = providerFor(sym);
      const live = () => {
        if (cancelled) return;
        unsubs.push(
          provider.subscribeCandles(sym, tf, (c) => {
            const rows = cmpRows.current.get(k);
            if (cancelled || !rows) return;
            const added = rows.length && c.time > rows[rows.length - 1].time;
            if (!mergeBar(rows, c)) return;
            cmpAt.current.set(k, Date.now());
            if (added) setCmpTick((n) => n + 1);
            else cmpLast(sym);
          }),
        );
      };
      // cached and fresh: no refetch; otherwise bars missed while away would leave a gap
      if (cmpRows.current.has(k) && Date.now() - (cmpAt.current.get(k) ?? 0) < 60_000) {
        live();
        continue;
      }
      provider
        .getCandles(sym, tf, { limit: 1000 })
        .then((rows) => {
          if (cancelled) return;
          cmpRows.current.set(k, rows);
          cmpAt.current.set(k, Date.now());
          setCmpTick((n) => n + 1);
          live();
        })
        .catch(() => !cancelled && toast(`โหลดกราฟ ${shortName(sym)} มาเทียบไม่ได้`, 'error', 2500));
    }
    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [compare, tf, cmpLast]);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const map = cmpSeries.current;
    for (const [sym, ser] of map)
      if (!compare.includes(sym)) {
        chart.removeSeries(ser);
        map.delete(sym);
      }
    const times = candlesRef.current.map((c) => c.time);
    compare.forEach((sym, i) => {
      const color = COMPARE_COLORS[i % COMPARE_COLORS.length];
      let ser = map.get(sym);
      if (!ser) {
        ser = chart.addSeries(LineSeries, { color, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, title: shortName(sym), crosshairMarkerVisible: false });
        map.set(sym, ser);
      }
      ser.applyOptions({ color });
      const rows = cmpRows.current.get(`${sym}|${tf}`);
      ser.setData(rows ? alignCompare(times, rows).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })) : []);
    });
    // comparing only makes sense in % from the first bar on screen
    const mode = compare.length || scaleMode === 'pct' ? PriceScaleMode.Percentage : scaleMode === 'log' ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal;
    chart.priceScale('right').applyOptions({ mode });
  }, [compare, cmpTick, dataVersion, tf, scaleMode]);

  // ---------- controls outside the chart: date ranges, fit, snapshot ----------
  const [rangeReq, setRangeReq] = useState<{ span: number | 'all' | 'ytd'; n: number } | null>(null);
  useEffect(() => {
    chartCtl.showRange = (span) => setRangeReq({ span, n: Date.now() });
    chartCtl.fitAll = () => {
      chartRef.current?.timeScale().resetTimeScale();
      fitPrice();
    };
    chartCtl.snapshot = () => {
      const chart = chartRef.current;
      if (!chart) return;
      const canvas = chart.takeScreenshot();
      const { symbol: sym, tf: t } = useChart.getState();
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${shortName(sym)}-${t}-${stamp}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        toast('บันทึกภาพกราฟแล้ว', 'success', 1800);
      }, 'image/png');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // a range asked for: once this timeframe's bars are in, load back far enough and show it
  useEffect(() => {
    const c = candlesRef.current;
    const chart = chartRef.current;
    if (!rangeReq || status !== 'ok' || !c.length || !chart || fullRef.current) return;
    const req = rangeReq;
    setRangeReq(null);
    void (async () => {
      const lastT = c[c.length - 1].time;
      const from =
        req.span === 'all'
          ? -Infinity
          : req.span === 'ytd'
            ? Date.UTC(new Date(lastT * 1000).getUTCFullYear(), 0, 1) / 1000
            : lastT - req.span;
      for (let k = 0; k < 30 && candlesRef.current.length && candlesRef.current[0].time > from; k++) {
        const n = await loadOlder();
        if (n === 0) break;
        if (n < 0) await new Promise((r) => setTimeout(r, 250));
      }
      const all = candlesRef.current;
      if (!all.length) return;
      const first = all.findIndex((x) => x.time >= from);
      const i0 = first < 0 ? 0 : first;
      chart.timeScale().setVisibleLogicalRange({ from: i0 - 0.5, to: all.length - 1 + 4 });
      fitPrice();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeReq, status, dataVersion]);

  // ---------- crosshair legend ----------
  useEffect(() => {
    const chart = chartRef.current!;
    const onMove = (p: MouseEventParams<Time>) => {
      const ind = indRef.current;
      if (!p.time || !p.point) {
        useHover.getState().set(null, null);
        if (ind) useLegend.getState().set(ind.values());
        return;
      }
      const t = p.time as number;
      const bar = candlesRef.current.find((c) => c.time === t) ?? null;
      const price = mainRef.current?.coordinateToPrice(p.point.y) ?? null;
      useHover.getState().set(bar, price as number | null);
      if (ind) useLegend.getState().set(ind.values(p.seriesData as Map<ISeriesApi<SeriesType>, unknown>));
    };
    chart.subscribeCrosshairMove(onMove);
    // phone: a tap leaves the crosshair (and the OHLC row in place of the header's tool buttons) on screen.
    // Take it away a while after the finger lifts; while the finger is down it stays (reading values).
    const el = host.current;
    const touch = window.matchMedia('(hover: none)').matches;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let down = false;
    const clear = () => {
      clearTimeout(timer);
      chart.clearCrosshairPosition();
      useHover.getState().set(null, null);
      if (indRef.current) useLegend.getState().set(indRef.current.values());
    };
    chartCtl.clearCrosshair = clear;
    const onDown = () => {
      down = true;
      clearTimeout(timer);
    };
    const onUp = () => {
      down = false;
      clearTimeout(timer);
      timer = setTimeout(() => !down && clear(), 3500);
    };
    if (touch && el) {
      el.addEventListener('pointerdown', onDown, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    }
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      clearTimeout(timer);
      el?.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
  }, []);

  // ---------- drawings ----------
  const drawings = useDrawings((s) => s.drawings);
  const tool = useDrawings((s) => s.tool);
  const pending = useDrawings((s) => s.pending);
  const selectedId = useDrawings((s) => s.selectedId);
  const hidden = useDrawings((s) => s.hidden);
  const waveTargets = useDrawings((s) => s.waveTargets);
  // lines hidden one by one on this chart: a chip brings them back (the menu may be out of reach)
  const offCount = useMemo(() => drawings.filter((d) => d.symbol === symbol && !d.deletedAt && d.off).length, [drawings, symbol]);

  // the option "help me count" is showing: a dashed draft, drawn last so its targets are the ones on screen
  const assistNow = useDrawings((s) => s.assist);
  const preview = useMemo(() => {
    if (!assistNow || typeof assistNow !== 'object') return [];
    const color = useDrawings.getState().color;
    // the picked count last (it is the one whose targets show); a nested count's big count / the count before it under it
    return suggestionParts(assistNow.list[assistNow.i]).map((p, k, all) => ({
      id: k === all.length - 1 ? '_assist' : `_assist${k}`,
      symbol,
      type: p.kind,
      variant: p.variant,
      labels: p.labels,
      noRing: p.noRing,
      width: p.width,
      parts: p.parts,
      points: p.points,
      color: waveColor(p.kind, color),
      dash: 'dashed' as const,
      updatedAt: Number.MAX_SAFE_INTEGER - (all.length - 1 - k),
    }));
  }, [assistNow, symbol]);
  useEffect(() => {
    const own = drawings.filter((d) => d.symbol === symbol && !d.deletedAt);
    primRef.current?.setState({
      drawings: preview.length ? [...own, ...preview] : own,
      pending,
      pendingType: tool,
      selectedId,
      hidden,
      waveTargets,
    });
  }, [drawings, preview, pending, tool, selectedId, hidden, waveTargets, symbol, dataVersion]);

  // tap to select a drawing / handle (when no tool is active)
  useEffect(() => {
    const chart = chartRef.current!;
    const onClick = (p: MouseEventParams<Time>) => {
      if (useReplay.getState().mode === 'pick') {
        if (p.time != null) replayRef.current.enter(p.time as number);
        return;
      }
      // while picking from "help me count" the draft isn't a drawing yet: taps don't select anything
      if (!p.point || useDrawings.getState().tool || useDrawings.getState().assist) return;
      const w = host.current?.clientWidth ?? 0;
      const hit = primRef.current?.hit(p.point.x, p.point.y, w);
      if (!hit) return useDrawings.getState().select(null);
      const d = useDrawings.getState().drawings.find((x) => x.id === hit.id);
      if (hit.id === useDrawings.getState().selectedId) return;
      useDrawings.getState().select(hit.id);
      if (d && !d.locked && dragTips() < 3) {
        bumpDragTips();
        toast('ลากเส้นเพื่อย้าย · ลากจุดเพื่อปรับ', 'info', 2200);
      }
    };
    chart.subscribeClick(onClick);
    return () => chart.unsubscribeClick(onClick);
  }, []);

  // while a drawing is selected its strip sits at the bottom of the chart: leave room so the drawing isn't hidden underneath
  const selType = useDrawings((s) => s.drawings.find((d) => d.id === s.selectedId)?.type ?? null);
  useEffect(() => {
    chartRef.current?.priceScale('right').applyOptions({ scaleMargins: selMargins(selType) });
  }, [selType]);

  // "help me count": find the best Elliott counts and show them as a dashed draft to pick from (WaveAssist)
  const suggestNonce = useDrawings((s) => s.suggestNonce);
  const handledSuggest = useRef(0);
  useEffect(() => {
    if (!suggestNonce || handledSuggest.current === suggestNonce) return;
    // after "try a bigger timeframe" the new bars may still be on their way: wait for them
    if (status !== 'ok' || !candlesRef.current.length || fullRef.current) return;
    handledSuggest.current = suggestNonce;
    const nonce = suggestNonce;
    void (async () => {
      const st = useDrawings.getState();
      const scope = st.assistScope;
      const vr = chartRef.current?.timeScale().getVisibleLogicalRange();
      const onScreen = vr ? Math.max(40, Math.ceil(vr.to - Math.max(0, vr.from))) : 200;
      // looking further back than what is loaded: fetch older bars first
      const want = scope === 'all' ? 1500 : scope === 'more' ? Math.max(onScreen * 3, 300) : 0;
      for (let k = 0; k < 6 && candlesRef.current.length < want; k++) {
        const n = await loadOlder();
        if (n === 0) break;
        if (n < 0) await new Promise((r) => setTimeout(r, 250));
      }
      if (useDrawings.getState().suggestNonce !== nonce) return;
      const all = candlesRef.current;
      const vr2 = chartRef.current?.timeScale().getVisibleLogicalRange();
      // from the left edge of the screen (or further back) up to the latest bar: a count has to hold up to now
      let start = scope === 'all' ? 0 : scope === 'more' ? Math.max(0, all.length - want) : vr2 ? Math.max(0, Math.floor(vr2.from)) : 0;
      // recounting a broken count: look at least as far back as where it began
      const from = useDrawings.getState().suggestFrom;
      if (from != null) {
        const i = all.findIndex((c) => c.time >= from);
        if (i >= 0) start = Math.min(start, Math.max(0, i - 5));
      }
      if (all.length - start < 40) start = Math.max(0, all.length - 200);
      const list = suggestWaves(all.slice(start), 6);
      useDrawings.getState().setAssist(list.length ? { list, i: 0 } : 'empty');
      if (list.length) vibrate(15);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestNonce, status, dataVersion]);

  // the option on screen: bring all of it into view, with room for its targets
  const assist = useDrawings((s) => s.assist);
  const assistPick = assist && typeof assist === 'object' ? assist.list[assist.i] : null;
  useEffect(() => {
    const chart = chartRef.current;
    const c = candlesRef.current;
    if (!assistPick || !chart || !c.length) return;
    const idx = (t: number) => {
      let lo = 0;
      let hi = c.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (c[m].time < t) lo = m + 1;
        else hi = m;
      }
      return lo;
    };
    // the whole picture: a nested count's big count / the count before it start earlier
    const a = idx(Math.min(...suggestionParts(assistPick).map((p) => p.points[0].time)));
    const b = Math.max(idx(assistPick.points[assistPick.points.length - 1].time), c.length - 1);
    const span = Math.max(b - a, 10);
    const desk = window.innerWidth >= 1024;
    // the option card covers the top of the chart on a phone (leave room above), the top-left on a computer (start the count right of it)
    chart.timeScale().setVisibleLogicalRange({ from: a - span * (desk ? 1.1 : 0.08), to: b + span * (desk ? 0.35 : 0.25) });
    chart.priceScale('right').applyOptions({ scaleMargins: { top: desk ? 0.08 : 0.38, bottom: 0.22 } });
    fitPrice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistPick]);
  useEffect(() => {
    if (assist) return;
    chartRef.current?.priceScale('right').applyOptions({ scaleMargins: selMargins(selType) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assist]);
  // another symbol or timeframe: the draft no longer belongs here
  useEffect(() => {
    const st = useDrawings.getState();
    // ...unless a search is waiting for this timeframe's bars ("ลองกราฟ 4h")
    if (handledSuggest.current === st.suggestNonce) st.setAssist(null);
  }, [symbol, tf]);

  // ---------- replay: hide the bars after a point, then bring them back one by one ----------
  const showBars = useCallback(() => {
    const c = candlesRef.current;
    haRef.current = heikinAshi(c);
    mainRef.current?.setData(toMainRef.current(c));
    volRef.current?.setData(volData(c));
    indRef.current?.setAll(c);
    const last = c[c.length - 1];
    if (last) useLast.getState().set(last.close, useLast.getState().ref);
    useLast.getState().setBars(c);
    setDataVersion((v) => v + 1);
  }, [volData]);

  const replayInfo = () => {
    const c = candlesRef.current;
    useReplay.getState().set({ time: c[c.length - 1]?.time ?? null, hidden: (fullRef.current?.length ?? 0) - c.length });
  };

  replayRef.current.enter = (t: number) => {
    const all = fullRef.current ?? candlesRef.current;
    let i = all.length - 1;
    while (i > 0 && all[i].time > t) i--;
    if (i < 10) return toast('เลือกแท่งที่มีประวัติก่อนหน้าอย่างน้อย 10 แท่ง', 'info', 2400);
    if (i >= all.length - 1) return toast('แท่งนี้คือแท่งล่าสุดแล้ว — เลือกแท่งที่เก่ากว่านี้', 'info', 2400);
    fullRef.current = all;
    candlesRef.current = all.slice(0, i + 1);
    useDrawings.getState().select(null);
    showBars();
    chartRef.current?.timeScale().setVisibleLogicalRange({ from: i - 80, to: i + 12 });
    useReplay.getState().set({ mode: 'on', playing: false });
    replayInfo();
    vibrate(10);
  };

  const replayCmd = useReplay((s) => s.cmd);
  useEffect(() => {
    const full = fullRef.current;
    if (!replayCmd || !full) return;
    const c = candlesRef.current;
    if (replayCmd.type === 'step') {
      if (c.length >= full.length) {
        useReplay.getState().set({ playing: false });
        return toast('ถึงแท่งล่าสุดแล้ว', 'info', 1800);
      }
      c.push(full[c.length]);
      flush();
    } else if (replayCmd.type === 'back') {
      if (c.length <= 11) return;
      c.pop();
      showBars();
    } else {
      candlesRef.current = full;
      fullRef.current = null;
      showBars();
      chartRef.current?.timeScale().scrollToRealTime();
      useReplay.getState().set({ mode: 'off', playing: false, time: null, hidden: 0 });
      return;
    }
    replayInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayCmd]);

  const playing = useReplay((s) => s.playing);
  const speed = useReplay((s) => s.speed);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => useReplay.getState().send('step'), 1000 / speed);
    return () => clearInterval(id);
  }, [playing, speed]);

  // leaving the chart tab while replaying: stop playing
  useEffect(() => () => useReplay.getState().set({ playing: false }), []);

  // drag the selected drawing (whole) or one of its handles; anything else still pans the chart
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let drag: { id: string; handle: number | null; start: DrawingPoint; orig: DrawingPoint[]; moved: boolean; pid: number; done?: boolean } | null = null;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const block = (e: Event) => {
      if (drag) {
        e.stopPropagation();
        if (e.cancelable) e.preventDefault();
      }
    };
    const down = (e: PointerEvent) => {
      const st = useDrawings.getState();
      if (st.tool || st.assist || drag) return;
      const mouse = e.pointerType === 'mouse';
      if (mouse && e.button !== 0) return;
      // touch: only the selected drawing moves (a drag elsewhere pans the chart)
      // mouse: press on any unlocked drawing selects it and drags it straight away, like desktop chart apps
      if (!mouse && !st.selectedId) return;
      const { x, y } = local(e);
      const prim = primRef.current;
      let hit = prim?.hit(x, y, el.clientWidth) ?? null;
      if (mouse && hit && hit.handle == null && hit.id !== st.selectedId) hit = prim?.hit(x, y, el.clientWidth, hit.id) ?? hit;
      if (!hit || (!mouse && hit.id !== st.selectedId)) return;
      const d = st.drawings.find((z) => z.id === hit!.id);
      if (!d || d.locked) return;
      const start = prim?.geo?.toPoint(x, y, false);
      if (!start) return;
      if (d.id !== st.selectedId) st.select(d.id);
      drag = { id: d.id, handle: hit.handle, start, orig: d.points.map((p) => ({ ...p })), moved: false, pid: e.pointerId };
      e.stopPropagation();
      e.preventDefault();
    };
    // mouse hover: highlight the drawing under the pointer and show what a press would do
    let hoverId: string | null = null;
    const setHover = (id: string | null, cursor: string) => {
      el.dataset.cursor = cursor;
      if (id === hoverId) return;
      hoverId = id;
      primRef.current?.setState({ hoverId: id });
    };
    const hover = (e: PointerEvent) => {
      if (drag || e.pointerType !== 'mouse' || e.buttons) return;
      const st = useDrawings.getState();
      if (st.tool || st.assist || !el.contains(e.target as Node)) return setHover(null, '');
      const { x, y } = local(e);
      const prim = primRef.current;
      let hit = prim?.hit(x, y, el.clientWidth) ?? null;
      if (hit && hit.handle == null) hit = prim?.hit(x, y, el.clientWidth, hit.id) ?? hit;
      if (!hit) return setHover(null, '');
      const d = st.drawings.find((z) => z.id === hit!.id);
      setHover(hit.id, !d || d.locked ? 'pointer' : hit.handle != null ? (d.type === 'hline' ? 'ns-resize' : d.type === 'vline' ? 'ew-resize' : 'grab') : d.type === 'hline' ? 'ns-resize' : d.type === 'vline' ? 'ew-resize' : 'move');
    };
    const leave = () => setHover(null, '');
    // double-click a drawing: its style panel (instead of resetting the view)
    const dbl = (e: MouseEvent) => {
      const st = useDrawings.getState();
      if (st.tool || st.assist) return;
      const r = el.getBoundingClientRect();
      const hit = primRef.current?.hit(e.clientX - r.left, e.clientY - r.top, el.clientWidth);
      if (!hit) return;
      e.stopPropagation();
      st.select(hit.id);
      st.openStyle();
    };
    const move = (e: PointerEvent) => {
      // released (drag is cleared a tick later): a move right after the click must not keep dragging
      if (!drag || drag.done) return hover(e);
      if (e.pointerId !== drag.pid) return;
      // mouse button let go somewhere we never heard about (outside the window): end the drag
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) return up(e);
      e.stopPropagation();
      const { x, y } = local(e);
      const geo = primRef.current?.geo;
      const d = useDrawings.getState().drawings.find((z) => z.id === drag!.id);
      if (!geo || !d) return;
      let pts: DrawingPoint[];
      if (drag.handle != null) {
        const mag = useDrawings.getState().magnet;
        let pt = geo.toPoint(x, y, mag);
        if (!pt) return;
        // a wave point dragged near a swing: onto its high / low (side from the neighbouring point)
        if (mag && isWaveType(d.type)) {
          const o = drag.orig;
          const h = drag.handle;
          pt = geo.toPivot(x, y, pivotSide(geo.toPoint(x, y, false)?.price ?? pt.price, o[h - 1]?.price, o[h + 1]?.price)) ?? pt;
        }
        if (d.type === 'long' || d.type === 'short') {
          // entry moves on its own; the stop and the target share the box's right edge
          const o = drag.orig;
          if (drag.handle === 0) pts = [pt, o[1], o[2]];
          else {
            const end = Math.max(pt.time, o[0].time + TF_SECONDS[tfRef.current]);
            pts = o.map((p, i) => (i === 0 ? p : { time: end, price: i === drag!.handle ? pt.price : p.price }));
          }
        } else pts = drag.orig.map((p, i) => (i === drag!.handle ? (d.type === 'hline' ? { ...p, price: pt.price } : d.type === 'vline' ? { ...p, time: pt.time } : pt) : p));
      } else {
        const pt = geo.toPoint(x, y, false);
        if (!pt) return;
        const dt = d.type === 'hline' ? 0 : pt.time - drag.start.time;
        const dp = d.type === 'vline' ? 0 : pt.price - drag.start.price;
        pts = drag.orig.map((p) => ({ time: p.time + dt, price: p.price + dp }));
      }
      if (!drag.moved) {
        drag.moved = true;
        vibrate(10);
        // one undo step for the whole drag
        useDrawings.getState().checkpoint([d.id]);
        if (e.pointerType === 'mouse') el.dataset.cursor = drag.handle != null ? 'grabbing' : el.dataset.cursor || 'move';
      }
      useDrawings.getState().update(d.id, { points: pts }, { silent: true });
    };
    const up = (e: PointerEvent) => {
      if (!drag || drag.done || e.pointerId !== drag.pid) return;
      drag.done = true;
      e.stopPropagation();
      const d = useDrawings.getState().drawings.find((z) => z.id === drag!.id);
      // keep a linked alert on its line
      if (drag.moved && d) syncLinkedAlerts(d);
      // let the touchend / click that follows pass to the chart only after this one is done
      setTimeout(() => (drag = null), 0);
      if (e.pointerType === 'mouse') setTimeout(() => hover(e), 0);
    };
    const opts = { capture: true, passive: false } as const;
    el.addEventListener('pointerdown', down, opts);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('dblclick', dbl, true);
    window.addEventListener('pointermove', move, opts);
    window.addEventListener('pointerup', up, opts);
    window.addEventListener('pointercancel', up, opts);
    for (const t of ['touchstart', 'touchmove', 'mousedown', 'mousemove'] as const) el.addEventListener(t, block, opts);
    return () => {
      el.removeEventListener('pointerdown', down, opts);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('dblclick', dbl, true);
      window.removeEventListener('pointermove', move, opts);
      window.removeEventListener('pointerup', up, opts);
      window.removeEventListener('pointercancel', up, opts);
      for (const t of ['touchstart', 'touchmove', 'mousedown', 'mousemove'] as const) el.removeEventListener(t, block, opts);
    };
  }, []);

  // ---------- alert lines ----------
  const alerts = useAlerts((s) => s.alerts);
  const trades = usePortfolio((s) => s.trades);
  const showMarkers = useSettings((s) => s.showTradeMarkers);
  const showAvg = useSettings((s) => s.showAvgCostLine);

  useEffect(() => {
    const s = mainRef.current;
    if (!s) return;
    for (const l of linesRef.current) s.removePriceLine(l);
    linesRef.current = [];
    const holding = computePortfolio(trades).holdings[symbol];
    for (const a of alerts) {
      if (a.deletedAt || !a.active || a.symbol !== symbol) continue;
      let price: number | undefined;
      if ((a.type === 'price' || a.type === 'hline') && !a.params.line) price = a.params.price;
      if (a.type === 'avg_cost' && holding?.qty && a.params.pct !== undefined) price = holding.avgCost * (1 + a.params.pct / 100);
      if (price === undefined) continue;
      linesRef.current.push(
        s.createPriceLine({ price, color: '#eab308', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, title: '🔔' }),
      );
    }
    if (showAvg && holding && holding.qty > 0) {
      linesRef.current.push(
        s.createPriceLine({ price: holding.avgCost, color: '#e5b442', lineStyle: LineStyle.Dotted, lineWidth: 2, axisLabelVisible: true, title: 'AVG' }),
      );
    }
  }, [alerts, trades, symbol, showAvg, dataVersion]);

  // ---------- RSI หลาย TF: price where each timeframe turns oversold ----------
  const mtfCfg = indicators.find((c) => c.kind === 'rsimtf');
  useRsiMtfData(symbol, mtfCfg);
  const mtfRows = useRsiMtf((s) => s.rows);
  const mtfLines = useRef<{ series: ISeriesApi<SeriesType> | null; lines: Map<string, IPriceLine> }>({ series: null, lines: new Map() });
  useEffect(() => {
    const s = mainRef.current;
    const m = mtfLines.current;
    if (m.series !== s) {
      if (m.series)
        for (const l of m.lines.values())
          try {
            m.series.removePriceLine(l);
          } catch {
            /* series already removed (chart type changed) */
          }
      m.lines.clear();
      m.series = s;
    }
    if (!s) return;
    // per timeframe: the oversold line under price (green) and the overbought line over it (red);
    // in a zone the line is solid and marks where price leaves it
    const want = new Map<string, Parameters<ISeriesApi<SeriesType>['createPriceLine']>[0]>();
    const levels = mtfLevels(mtfCfg?.visible ? mtfRows : []);
    // 8 lines would bury the price axis: only in-zone levels and the nearest one each side are drawn
    // (the full list is in MoodWindow); unlabelled lines only confused people
    const px = useLast.getState().price ?? null;
    const named = labelledLevels(levels, px);
    for (const lv of levels) {
      if (!named.has(lv.key)) continue;
      const r = mtfRows.find((x) => mtfLabel(x.tf) === lv.tf)!;
      // same hues as --os / --ob (dark theme); canvas can't read CSS vars
      const rgb = lv.side === 'os' ? '#22d3ee' : '#e879f9';
      // short Latin titles: long / Thai text drew as a wide empty box on iPhone and covered the candles
      const pct = px ? ` ${lv.price >= px ? '+' : '-'}${Math.abs((lv.price / px - 1) * 100).toFixed(1)}%` : '';
      want.set(lv.key, {
        price: lv.price,
        color: lv.on ? rgb : rgb + 'a6',
        lineStyle: lv.on ? LineStyle.Solid : LineStyle.Dashed,
        lineWidth: lv.on ? 2 : 1,
        axisLabelVisible: true,
        title: lv.on ? `${lv.tf} ${lv.side.toUpperCase()} ${Math.round(r.rsi)}` : `${lv.tf} ${lv.side.toUpperCase()}${pct}`,
      });
    }
    for (const [k, l] of m.lines)
      if (!want.has(k)) {
        s.removePriceLine(l);
        m.lines.delete(k);
      }
    for (const [k, opts] of want) {
      const l = m.lines.get(k);
      if (l) l.applyOptions(opts);
      else m.lines.set(k, s.createPriceLine(opts));
    }
  }, [mtfRows, mtfCfg, dataVersion]);

  // levels outside the visible price range: a small marker at the top / bottom edge; tap = show it
  const [mtfEdge, setMtfEdge] = useState<{ up: MtfLevel | null; down: MtfLevel | null }>({ up: null, down: null });
  useEffect(() => {
    const chart = chartRef.current;
    const levels = mtfLevels(mtfCfg?.visible ? mtfRows : []);
    if (!chart || !levels.length) return setMtfEdge({ up: null, down: null });
    let raf = 0;
    const calc = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const s = mainRef.current;
        const h = chart.panes()[0]?.getHeight() ?? 0;
        const top = s?.coordinateToPrice(0);
        const bottom = s?.coordinateToPrice(h);
        if (top == null || bottom == null || !h) return;
        const o = offscreenLevels(levels, top as number, bottom as number);
        setMtfEdge((p) => (p.up?.key === o.up?.key && p.down?.key === o.down?.key && p.up?.price === o.up?.price && p.down?.price === o.down?.price ? p : o));
      });
    };
    calc();
    const ts = chart.timeScale();
    ts.subscribeVisibleLogicalRangeChange(calc);
    const el = host.current;
    el?.addEventListener('pointerup', calc);
    el?.addEventListener('wheel', calc, { passive: true });
    const iv = setInterval(calc, 1500);
    return () => {
      cancelAnimationFrame(raf);
      ts.unsubscribeVisibleLogicalRangeChange(calc);
      el?.removeEventListener('pointerup', calc);
      el?.removeEventListener('wheel', calc);
      clearInterval(iv);
    };
  }, [mtfRows, mtfCfg, dataVersion]);
  const showLevel = (price: number) => {
    const chart = chartRef.current;
    const s = mainRef.current;
    if (!chart || !s) return;
    const h = chart.panes()[0]?.getHeight() ?? 0;
    const top = s.coordinateToPrice(0);
    const bottom = s.coordinateToPrice(h);
    if (top == null || bottom == null) return;
    const ps = chart.priceScale('right');
    ps.applyOptions({ autoScale: false });
    ps.setVisibleRange(rangeToShow(top as number, bottom as number, price));
    setAutoFit(false);
  };

  // ---------- trade markers ----------
  useEffect(() => {
    const m = markersRef.current;
    if (!m) return;
    const c = candlesRef.current;
    const text = tradeTextRef.current;
    text.length = 0;
    if (!showMarkers || !c.length) return m.setMarkers([]);
    const own = trades.filter((t) => !t.deletedAt && t.symbol === symbol && (t.type === 'buy' || t.type === 'sell'));
    const out: SeriesMarker<Time>[] = [];
    for (const t of own) {
      const ts = Math.floor(zonedToUtc(t.date, t.time, tz) / 1000);
      // bar that contains the trade time
      let lo = 0;
      let hi = c.length - 1;
      if (ts < c[0].time || ts > c[hi].time + TF_SECONDS[tf]) continue;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (c[mid].time <= ts) lo = mid;
        else hi = mid - 1;
      }
      const f = splitFactorAfter(trades, symbol, t.id);
      const buy = t.type === 'buy';
      out.push({
        time: T(c[lo].time),
        position: buy ? 'belowBar' : 'aboveBar',
        shape: buy ? 'arrowUp' : 'arrowDown',
        color: buy ? '#22c55e' : '#ef4444',
      });
      text.push({
        time: T(c[lo].time),
        price: buy ? c[lo].low : c[lo].high,
        buy,
        lines: [`${buy ? 'ซื้อ' : 'ขาย'} ${fmtQty(t.qty * f)}`, `@ ${fmtPrice(t.price / f)}`],
      });
    }
    out.sort((a, b) => (a.time as number) - (b.time as number));
    m.setMarkers(out);
  }, [trades, symbol, tf, tz, showMarkers, dataVersion]);

  // ---------- right-click menu (mouse only: a long press on a phone stays the crosshair) ----------
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  useEffect(() => {
    const el = host.current!;
    const fine = window.matchMedia?.('(hover: hover) and (pointer: fine)');
    const onCtx = (e: MouseEvent) => {
      if (!fine?.matches || useDrawings.getState().tool) return;
      e.preventDefault();
      const chart = chartRef.current;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const inMain = !!chart && y < (chart.panes()[0]?.getHeight() ?? 0) && x < r.width - chart.priceScale('right').width();
      const price = inMain ? ((mainRef.current?.coordinateToPrice(y) as number | null) ?? null) : null;
      const time = inMain ? ((chart!.timeScale().coordinateToTime(x) as number | null) ?? null) : null;
      const hit = inMain ? primRef.current?.hit(x, y, el.clientWidth) : null;
      if (hit) useDrawings.getState().select(hit.id);
      setMenu({ x: e.clientX, y: e.clientY, price, time, drawingId: hit?.id ?? null });
    };
    el.addEventListener('contextmenu', onCtx);
    return () => el.removeEventListener('contextmenu', onCtx);
  }, []);

  // ---------- placing points ----------
  // Ctrl / ⌘ flips the magnet for this point; Shift locks a two-point line to 0° / 45° / 90°
  const pointAt = useCallback((x: number, y: number, mods?: DrawMods): DrawingPoint | null => {
    const geo = primRef.current?.geo;
    if (!geo) return null;
    const st = useDrawings.getState();
    const magnet = st.magnet !== !!mods?.ctrl;
    if (mods?.shift && st.tool && SNAP_TOOLS.has(st.tool) && st.pending.length === 1) {
      const a = st.pending[0];
      const ax = geo.x(a.time);
      const ay = geo.y(a.price);
      if (ax != null && ay != null) {
        const dx = x - ax;
        const dy = y - ay;
        const step = Math.PI / 4;
        const ang = Math.round(Math.atan2(dy, dx) / step) * step;
        const c = Math.round(Math.cos(ang) * 1e6) / 1e6;
        const sn = Math.round(Math.sin(ang) * 1e6) / 1e6;
        const len = dx * c + dy * sn;
        const pt = geo.toPoint(ax + len * c, ay + len * sn, false);
        if (!pt) return null;
        if (sn === 0) return { time: pt.time, price: a.price };
        if (c === 0) return { time: a.time, price: pt.price };
        return pt;
      }
    }
    // wave points sit on a swing high or low: snap to the most extreme bar nearby
    if (magnet && st.tool && isWaveType(st.tool)) {
      const at = geo.toPoint(x, y, false);
      const prev = st.pending.at(-1)?.price;
      const pv = at ? geo.toPivot(x, y, pivotSide(at.price, prev)) : null;
      if (pv) return pv;
    }
    return geo.toPoint(x, y, magnet);
  }, []);

  const onPlace = useCallback(
    (x: number, y: number, mods?: DrawMods) => {
      const pt = pointAt(x, y, mods);
      if (!pt) return;
      vibrate(20);
      const st = useDrawings.getState();
      let full: DrawingPoint[] | undefined;
      if (st.tool === 'long' || st.tool === 'short') {
        // stop from the recent bar ranges, target at 2R
        const c = candlesRef.current;
        const last = c.slice(-14);
        const avg = last.length ? last.reduce((a, b) => a + (b.high - b.low), 0) / last.length : 0;
        full = defaultPosition(st.tool, pt, avg, TF_SECONDS[tfRef.current]);
      }
      const made = st.addPoint(useChart.getState().symbol, pt, full);
      if (made) toast(window.matchMedia('(pointer: fine)').matches ? 'วาดแล้ว — ลากเพื่อย้าย · ดับเบิลคลิกเพื่อแก้รูปแบบ' : 'วาดแล้ว — ลากเพื่อย้าย แตะที่ว่างเมื่อเสร็จ', 'success', 2200);
    },
    [pointAt],
  );

  const onStroke = useCallback((px: { x: number; y: number }[]) => {
    const geo = primRef.current?.geo;
    const pts = px.map((p) => geo?.toFree(p.x, p.y)).filter((p): p is DrawingPoint => !!p);
    if (pts.length < 2) return;
    useDrawings.getState().addPoint(useChart.getState().symbol, pts[0], pts);
  }, []);

  const onHover = useCallback(
    (x: number | null, y: number | null, mods?: DrawMods) => {
      const pt = x == null || y == null ? null : pointAt(x, y, mods);
      primRef.current?.setState({ hoverPoint: pt });
    },
    [pointAt],
  );

  const placing = !!tool;

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={host} className="chart-host absolute inset-0" />
      {placing && (
        <DrawOverlay
          chart={() => chartRef.current}
          priceAt={(y) => (mainRef.current?.coordinateToPrice(y) as number | null) ?? null}
          onPlace={onPlace}
          onStroke={onStroke}
          onHover={onHover}
          onCancel={() => useDrawings.getState().setTool(null)}
        />
      )}
      {!placing && selectedId && <DrawingToolbar bars={() => candlesRef.current} tick={dataVersion} />}
      {!placing && !selectedId && !assistNow && <ChartLegend />}
      {assistNow && !placing && <WaveAssist />}
      {menu && <ChartMenu at={menu} onClose={closeMenu} />}
      {/* chips over the chart: one row that wraps (phone: left to right, the market window last on the right ·
          computer: centred at the top, the legend being top-left, the market window top-right on its own) */}
      {!placing && !selectedId && !assistNow && (
        <div
          className="pointer-events-none absolute top-2 left-2 z-[6] flex flex-wrap items-start gap-1.5 lg:inset-x-0 lg:top-3 lg:justify-center lg:gap-2"
          // phone: stop short of the price axis, however wide its labels are (6-digit prices)
          style={desk ? undefined : { right: (chartRef.current?.priceScale('right').width() ?? 60) + 8 }}
        >
          {offWave && (
            <button
              className={`pointer-events-auto flex min-h-9 items-center gap-1.5 rounded-full bg-accent px-3 text-[12px] font-semibold text-on-accent shadow-lg lg:min-h-10 lg:px-3.5 lg:text-[13px] ${offWave.side === 'right' ? 'order-3' : ''}`}
              onClick={() => void jumpToWave(offWave.id)}
            >
              {offWave.side === 'left' && <Icon name="back" size={16} />}
              <Icon name="wave" size={16} /> ไปที่คลื่น
              {offWave.side === 'right' && <Icon name="next" size={16} />}
            </button>
          )}
          {offCount > 0 && !hidden && (
            <button
              className="pointer-events-auto flex min-h-9 items-center gap-1.5 rounded-full bg-panel/95 px-3 text-[12px] font-semibold shadow-lg ring-1 ring-line lg:min-h-10 lg:px-3.5 lg:text-[13px]"
              onClick={() => {
                const st = useDrawings.getState();
                for (const d of st.drawings) if (d.symbol === symbol && !d.deletedAt && d.off) st.update(d.id, { off: undefined });
                toast(`แสดง ${offCount} เส้นที่ซ่อนไว้แล้ว`, 'info', 1800);
              }}
            >
              <Icon name="eye" size={16} /> แสดงเส้นที่ซ่อน ({offCount})
            </button>
          )}
          {/* phone: the only way back for a pane hidden from its own buttons (the computer legend lists hidden ones) */}
          {indOff > 0 && (
            <button
              className="pointer-events-auto flex min-h-9 items-center gap-1.5 rounded-full bg-panel/95 px-3 text-[12px] font-semibold shadow-lg ring-1 ring-line lg:hidden"
              onClick={() => {
                const st = useChart.getState();
                for (const c of st.indicators) if (!c.visible) st.updateIndicator(c.id, { visible: true });
                toast(`แสดงอินดิเคเตอร์ ${indOff} ตัวแล้ว`, 'info', 1800);
              }}
            >
              <Icon name="eye" size={16} /> แสดงอินดิเคเตอร์ที่ซ่อน ({indOff})
            </button>
          )}
          {!desk && <MoodWindow className="pointer-events-auto order-4 ml-auto" />}
        </div>
      )}
      {(() => {
        // RSI levels off screen + "fit": same pill, lined up against the price axis (never on it, so the
        // axis price labels stay readable); the down chip shares the bottom row with the fit button
        const axisW = chartRef.current?.priceScale('right').width() ?? 64;
        const chips = !placing && !selectedId && !assistNow;
        const pill =
          "flex h-8 items-center gap-1 rounded-full bg-panel px-2.5 text-[12px] font-semibold tabular-nums shadow-md ring-1 ring-line before:absolute before:-inset-1.5 before:content-[''] relative active:bg-panel2 lg:hover:bg-panel2";
        const edge = (side: 'up' | 'down') => {
          const lv = mtfEdge[side];
          if (!chips || !lv) return null;
          const last = useLast.getState().price;
          const pct = last ? ((lv.price - last) / last) * 100 : null;
          const tone = lv.side === 'os' ? 'text-os' : 'text-ob';
          return (
            <button
              className={pill}
              aria-label={`${lv.tf} ${lv.side === 'os' ? 'Oversold' : 'Overbought'} ที่ ${fmtPrice(lv.price)}${pct != null ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)` : ''} อยู่นอกจอ แตะเพื่อดู`}
              title={`${lv.tf} ${lv.side === 'os' ? 'Oversold' : 'Overbought'} ${fmtPrice(lv.price)}`}
              onClick={() => showLevel(lv.price)}
            >
              <span className={`${side === 'up' ? 'rotate-180' : ''} ${tone}`}>
                <Icon name="chevron" size={12} />
              </span>
              <span className={tone}>{lv.tf}</span>
              {pct != null && <span className="font-medium text-muted">{`${pct > 0 ? '+' : ''}${Math.abs(pct) >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%`}</span>}
            </button>
          );
        };
        const fit = !autoFit && !placing && !selectedId;
        const down = edge('down');
        const up = edge('up');
        // computer with the right panel folded: F&G / RSI card floats here, in one row with the up chip
        const mood = desk && !deskPanel && chips;
        return (
          <>
            {/* mobile: under the chip row (F&G / hidden lines) that runs across the top */}
            {(up || mood) && (
              <div className="absolute z-[7] flex items-start gap-1.5" style={{ top: desk ? 8 : 50, right: axisW + 8 }}>
                {up}
                {mood && <MoodWindow />}
              </div>
            )}
            {(fit || down) && (
              // bottom of the price pane, above any indicator panes (hidden while a drawing is selected: its strip sits there)
              <div className="absolute z-[6] flex items-center gap-1.5" style={{ ...fitButtonStyle(chartRef.current), right: axisW + 8 }}>
                {fit && (
                  <button className={`${pill} font-medium`} onClick={fitPrice}>
                    <span className="text-muted">
                      <Icon name="refresh" size={13} />
                    </span>
                    พอดีจอ
                  </button>
                )}
                {down}
              </div>
            )}
          </>
        );
      })()}
      {!placing && <PaneControls chart={chartRef.current} host={host.current} version={paneVer} />}
      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted">กำลังโหลด…</div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 z-[5] flex flex-col items-center justify-center gap-3 bg-bg p-6 text-center">
          <p className="text-sm text-muted">{error}</p>
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => setReload((r) => r + 1)}>
              ลองใหม่
            </button>
            {isUS(symbol) && (
              <button className="btn-primary" onClick={() => useUi.getState().open('settings')}>
                ไปที่ตั้งค่า
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
