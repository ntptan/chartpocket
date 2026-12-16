import { useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickSeries, createChart, CrosshairMode, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import type { Candle, Timeframe } from '../../types';
import { TF_SECONDS, TIMEFRAMES } from '../../types';
import { useChart } from '../../store/chartStore';
import { useSettings, type DeskSlot } from '../../store/settingsStore';
import { useDrawings } from '../../store/drawingStore';
import { useUi } from '../../store/uiStore';
import { providerFor } from '../../lib/data/providers';
import { isUS, shortName } from '../../lib/data/symbols';
import { fmtPrice } from '../../lib/format';
import { crosshairLabel, tickLabel } from '../../lib/time';
import { INDICATOR_DEFAULTS } from '../../store/chartStore';
import { IndicatorLayer } from './indicatorSeries';
import { DrawingsPrimitive } from './drawings/DrawingsPrimitive';
import { themeOptions } from './ChartView';
import { tfLabel } from './ChartLegend';
import { Icon } from '../common/Icon';

const T = (t: number) => t as UTCTimestamp;

/** set one of the extra charts */
export function setSlot(i: number, p: Partial<DeskSlot>) {
  const st = useSettings.getState();
  st.set({ deskSlots: st.deskSlots.map((s, k) => (k === i ? { ...s, ...p } : s)) });
}

/**
 * An extra chart beside the main one (computer layout 2 / 4): its own symbol and timeframe,
 * the overlay indicators and the drawings of that symbol, live. Editing happens on the main chart:
 * "ทำเป็นกราฟหลัก" swaps it in.
 */
export function MiniChart({ index }: { index: number }) {
  const slot = useSettings((s) => s.deskSlots[index]);
  const mainSymbol = useChart((s) => s.symbol);
  const mainTf = useChart((s) => s.tf);
  const symbol = slot?.symbol ?? mainSymbol;
  const tf: Timeframe = slot?.tf ?? '1d';
  const theme = useSettings((s) => s.theme);
  const tz = useSettings((s) => s.timezone);
  const upColor = useSettings((s) => s.upColor);
  const downColor = useSettings((s) => s.downColor);
  const indicators = useChart((s) => s.indicators);
  const overlays = useMemo(() => indicators.filter((c) => !INDICATOR_DEFAULTS[c.kind].pane), [indicators]);
  const allDrawings = useDrawings((s) => s.drawings);
  const drawings = useMemo(() => allDrawings.filter((d) => d.symbol === symbol && !d.deletedAt && !d.off), [allDrawings, symbol]);

  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const indRef = useRef<IndicatorLayer | null>(null);
  const primRef = useRef<DrawingsPrimitive | null>(null);
  const candles = useRef<Candle[]>([]);
  const tfRef = useRef(tf);
  tfRef.current = tf;
  const [last, setLast] = useState<Candle | null>(null);
  const [first, setFirst] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [ver, setVer] = useState(0);

  useEffect(() => {
    const chart = createChart(host.current!, {
      autoSize: true,
      ...themeOptions(useSettings.getState().theme === 'dark'),
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { scaleMargins: { top: 0.1, bottom: 0.08 } },
      timeScale: { rightOffset: 4, barSpacing: 6, timeVisible: true, secondsVisible: false },
    });
    chartRef.current = chart;
    const { upColor: up, downColor: down } = useSettings.getState();
    seriesRef.current = chart.addSeries(CandlestickSeries, { upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down });
    indRef.current = new IndicatorLayer(chart);
    primRef.current = new DrawingsPrimitive(
      () => candles.current,
      () => TF_SECONDS[tfRef.current],
    );
    seriesRef.current.attachPrimitive(primRef.current);
    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.applyOptions({
      ...themeOptions(theme === 'dark'),
      localization: { timeFormatter: (t: number) => crosshairLabel(t, tz, TF_SECONDS[tfRef.current] < 86400) },
      timeScale: { tickMarkFormatter: (t: number, type: number) => tickLabel(t, type, tz) },
    } as never);
    seriesRef.current?.applyOptions({ upColor, downColor, borderUpColor: upColor, borderDownColor: downColor, wickUpColor: upColor, wickDownColor: downColor });
  }, [theme, tz, upColor, downColor]);

  // data: load, then follow live
  useEffect(() => {
    let cancelled = false;
    let unsub: (() => void) | null = null;
    const provider = providerFor(symbol);
    candles.current = [];
    seriesRef.current?.setData([]);
    setError(false);
    setLast(null);
    provider
      .getCandles(symbol, tf, { limit: 300 })
      .then((rows) => {
        if (cancelled) return;
        candles.current = rows;
        seriesRef.current?.setData(rows.map((c) => ({ time: T(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));
        chartRef.current?.timeScale().resetTimeScale();
        setLast(rows[rows.length - 1] ?? null);
        setFirst(rows.length > 1 ? rows[rows.length - 2].close : null);
        setVer((v) => v + 1);
        unsub = provider.subscribeCandles(symbol, tf, (c) => {
          const arr = candles.current;
          const l = arr[arr.length - 1];
          if (l && c.time === l.time) arr[arr.length - 1] = c;
          else if (!l || c.time > l.time) arr.push(c);
          else return;
          seriesRef.current?.update({ time: T(c.time), open: c.open, high: c.high, low: c.low, close: c.close });
          indRef.current?.update(arr);
          setLast(c);
        });
      })
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [symbol, tf]);

  useEffect(() => {
    indRef.current?.rebuild(overlays, candles.current, isUS(symbol));
  }, [overlays, ver, symbol]);

  useEffect(() => {
    primRef.current?.setState({ drawings, selectedId: null, hidden: false });
  }, [drawings, ver]);

  // make this the main chart: the main one takes this slot's place
  const promote = () => {
    const m = useChart.getState();
    setSlot(index, { symbol: slot?.symbol == null ? null : m.symbol, tf: m.tf });
    if (symbol !== m.symbol) m.setSymbol(symbol);
    if (tf !== m.tf) m.setTf(tf);
  };

  const ch = last && first ? ((last.close - first) / first) * 100 : null;
  return (
    <div className="flex min-h-0 min-w-0 flex-col bg-bg">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-1.5 text-[12px]">
        <button
          className="flex h-7 items-center gap-1 rounded-md px-1.5 font-semibold hover:bg-panel2"
          title="เปลี่ยนหุ้น"
          aria-label={`เปลี่ยนหุ้นของกราฟที่ ${index + 2} (${shortName(symbol)})`}
          onClick={() => useUi.getState().open('search', { slot: index })}
        >
          {shortName(symbol)}
          {slot?.symbol == null && <span className="font-normal text-muted">· ตามกราฟหลัก</span>}
        </button>
        <select
          className="h-7 rounded-md bg-transparent px-1 text-[12px] font-semibold text-accent-ink hover:bg-panel2"
          value={tf}
          aria-label="timeframe ของกราฟนี้"
          onChange={(e) => setSlot(index, { tf: e.target.value as Timeframe })}
        >
          {TIMEFRAMES.map((t) => (
            <option key={t} value={t}>
              {tfLabel(t)}
            </option>
          ))}
        </select>
        {last && (
          <span className="num ml-1 truncate">
            {fmtPrice(last.close)}{' '}
            {ch != null && (
              <b className={ch >= 0 ? 'text-up' : 'text-down'}>
                {ch >= 0 ? '+' : ''}
                {ch.toFixed(2)}%
              </b>
            )}
          </span>
        )}
        <span className="flex-1" />
        {symbol === mainSymbol && tf === mainTf && <span className="text-[11px] text-muted">เหมือนกราฟหลัก</span>}
        <button className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-panel2 hover:text-fg" title="ทำเป็นกราฟหลัก (แก้เส้น / ตั้งเตือนได้)" aria-label="ทำเป็นกราฟหลัก" onClick={promote}>
          <Icon name="expand" size={15} />
        </button>
      </div>
      <div className="relative min-h-0 flex-1" onDoubleClick={promote}>
        <div ref={host} className="absolute inset-0" />
        {error && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted">โหลดกราฟไม่ได้</p>}
      </div>
    </div>
  );
}
