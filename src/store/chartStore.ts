import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ChartType, IndicatorConfig, Timeframe } from '../types';
import { uid } from '../lib/format';
import { MAX_COMPARE } from '../lib/compare';

export interface IndicatorDef {
  params: Record<string, number>;
  color: string;
  label: string;
  /** true = drawn in its own pane under the chart */
  pane: boolean;
  /** one line in plain Thai: what it tells you */
  desc: string;
  group: 'trend' | 'momentum' | 'volatility';
}

export const INDICATOR_DEFAULTS: Record<IndicatorConfig['kind'], IndicatorDef> = {
  ema: { params: { period: 50 }, color: '#38bdf8', label: 'EMA', pane: false, group: 'trend', desc: 'เส้นค่าเฉลี่ยที่ตามราคาเร็ว ดูทิศทางแนวโน้ม' },
  sma: { params: { period: 20 }, color: '#f59e0b', label: 'SMA', pane: false, group: 'trend', desc: 'เส้นค่าเฉลี่ยราคาปิดแบบธรรมดา' },
  supertrend: { params: { period: 10, mult: 3 }, color: '#22c55e', label: 'Supertrend', pane: false, group: 'trend', desc: 'เขียว = ขาขึ้น แดง = ขาลง ใช้เป็นจุดตัดขาดทุนได้' },
  vwap: { params: {}, color: '#f472b6', label: 'VWAP', pane: false, group: 'trend', desc: 'ราคาเฉลี่ยถ่วงปริมาณของวัน (เหมาะกับกราฟรายนาที/ชั่วโมง)' },
  rsi: { params: { period: 14 }, color: '#c084fc', label: 'RSI', pane: true, group: 'momentum', desc: 'แรงซื้อขาย เกิน 70 = ร้อนแรง ต่ำกว่า 30 = ถูกขายมาก' },
  rsidiv: {
    params: { period: 5, left: 1, right: 3, min: 5, max: 60, bull: 1, hbull: 1, bear: 1, hbear: 0 },
    color: '#c084fc',
    label: 'RSI Divergence',
    pane: true,
    group: 'momentum',
    desc: 'RSI + เส้นลากจุดกลับตัวที่ราคากับ RSI สวนทางกัน (Bull / Bear และแบบซ่อน H)',
  },
  rsimtf: { params: { period: 14, level: 30, upper: 70 }, color: '#22c55e', label: 'RSI หลาย TF', pane: false, group: 'momentum', desc: 'เส้นราคาที่ RSI ของ 4h / 1D / 1W / 1M เข้าเขต Oversold (เขียว) / Overbought (แดง) บอกว่าเป็นของ TF ไหน' },
  macd: { params: { fast: 12, slow: 26, signal: 9 }, color: '#38bdf8', label: 'MACD', pane: true, group: 'momentum', desc: 'เส้นตัดกันบอกโมเมนตัมเปลี่ยน แท่งเขียว/แดงคือแรงส่ง' },
  stochrsi: { params: { rsi: 14, stoch: 14, k: 3, d: 3 }, color: '#38bdf8', label: 'Stoch RSI', pane: true, group: 'momentum', desc: 'RSI แบบไวขึ้น เกิน 80 / ต่ำกว่า 20 = สุดทาง' },
  bb: { params: { period: 20, mult: 2 }, color: '#a78bfa', label: 'Bollinger Bands', pane: false, group: 'volatility', desc: 'กรอบความผันผวน ราคาชนขอบบน/ล่างบ่อยตอนเหวี่ยงแรง' },
  atr: { params: { period: 14 }, color: '#f97316', label: 'ATR', pane: true, group: 'volatility', desc: 'ราคาแกว่งเฉลี่ยต่อแท่ง ใช้กะระยะตั้ง stop loss' },
};

export const PANE_KINDS = (Object.keys(INDICATOR_DEFAULTS) as IndicatorConfig['kind'][]).filter((k) => INDICATOR_DEFAULTS[k].pane);

interface ChartState {
  symbol: string;
  tf: Timeframe;
  chartType: ChartType;
  indicators: IndicatorConfig[];
  /** price axis: normal / logarithmic / percent from the first visible bar */
  scaleMode: 'normal' | 'log' | 'pct';
  setScaleMode: (m: ChartState['scaleMode']) => void;
  setSymbol: (s: string) => void;
  setTf: (tf: Timeframe) => void;
  setChartType: (t: ChartType) => void;
  addIndicator: (kind: IndicatorConfig['kind'], params?: Record<string, number>, color?: string) => void;
  clearIndicators: () => void;
  updateIndicator: (id: string, p: Partial<IndicatorConfig>) => void;
  removeIndicator: (id: string) => void;
  /** move an indicator pane (RSI, MACD…) one pane up (-1) or down (+1) */
  movePane: (id: string, dir: -1 | 1) => void;
  /** indicator pane height as a share of the main pane (id → ratio), kept after the user drags a pane border */
  paneRatio: Record<string, number>;
  setPaneRatio: (r: Record<string, number>) => void;
  /** horizontal zoom (bar spacing in px) per timeframe, kept across reopen */
  zoom: Record<string, number>;
  setZoom: (tf: string, barSpacing: number) => void;
  /** other symbols drawn over this one as % lines */
  compare: string[];
  addCompare: (s: string) => void;
  removeCompare: (s: string) => void;
  /** the user's own indicator sets */
  templates: IndicatorTemplate[];
  saveTemplate: (name: string) => void;
  applyTemplate: (id: string) => void;
  removeTemplate: (id: string) => void;
  /** when templates / compare last changed here (sync: newest wins) */
  prefsAt: number;
  replacePrefs: (p: { templates?: IndicatorTemplate[]; compare?: string[] }, at: number) => void;
}

export interface IndicatorTemplate {
  id: string;
  name: string;
  items: Omit<IndicatorConfig, 'id'>[];
}

export const useChart = create<ChartState>()(
  persist(
    (set) => ({
      symbol: 'BINANCE:BTCUSDT',
      tf: '1h',
      chartType: 'candle',
      indicators: [],
      scaleMode: 'normal',
      setScaleMode: (scaleMode) => set({ scaleMode }),
      setSymbol: (symbol) => set({ symbol }),
      setTf: (tf) => set({ tf }),
      setChartType: (chartType) => set({ chartType }),
      addIndicator: (kind, params, color) =>
        set((s) => ({
          indicators: [
            ...s.indicators,
            { id: uid(), kind, params: { ...INDICATOR_DEFAULTS[kind].params, ...params }, color: color ?? INDICATOR_DEFAULTS[kind].color, visible: true },
          ],
        })),
      clearIndicators: () => set({ indicators: [] }),
      updateIndicator: (id, p) => set((s) => ({ indicators: s.indicators.map((i) => (i.id === id ? { ...i, ...p } : i)) })),
      removeIndicator: (id) => set((s) => ({ indicators: s.indicators.filter((i) => i.id !== id) })),
      movePane: (id, dir) =>
        set((s) => {
          const list = [...s.indicators];
          const onPane = (i: IndicatorConfig) => i.visible && INDICATOR_DEFAULTS[i.kind].pane;
          const at = list.findIndex((i) => i.id === id);
          let to = at + dir;
          while (to >= 0 && to < list.length && !onPane(list[to])) to += dir;
          if (at < 0 || to < 0 || to >= list.length) return s;
          [list[at], list[to]] = [list[to], list[at]];
          return { indicators: list };
        }),
      compare: [],
      addCompare: (c) =>
        set((s) => (s.compare.includes(c) || c === s.symbol || s.compare.length >= MAX_COMPARE ? {} : { compare: [...s.compare, c], prefsAt: Date.now() })),
      removeCompare: (c) => set((s) => ({ compare: s.compare.filter((x) => x !== c), prefsAt: Date.now() })),
      templates: [],
      saveTemplate: (name) =>
        set((s) => ({
          templates: [...s.templates.filter((t) => t.name !== name), { id: uid(), name, items: s.indicators.map(({ id: _id, ...rest }) => rest) }],
          prefsAt: Date.now(),
        })),
      applyTemplate: (id) =>
        set((s) => {
          const t = s.templates.find((x) => x.id === id);
          return t ? { indicators: t.items.map((i) => ({ ...i, id: uid() })) } : {};
        }),
      removeTemplate: (id) => set((s) => ({ templates: s.templates.filter((t) => t.id !== id), prefsAt: Date.now() })),
      paneRatio: {},
      zoom: {},
      setZoom: (tf, barSpacing) => set((s) => (Math.abs((s.zoom[tf] ?? 0) - barSpacing) < 0.01 ? s : { zoom: { ...s.zoom, [tf]: barSpacing } })),
      // keep only indicators that still exist
      setPaneRatio: (r) =>
        set((s) => ({ paneRatio: Object.fromEntries(Object.entries({ ...s.paneRatio, ...r }).filter(([id]) => s.indicators.some((c) => c.id === id))) })),
      prefsAt: 0,
      replacePrefs: (p, at) =>
        set((s) => ({
          templates: Array.isArray(p.templates) ? p.templates : s.templates,
          // a compare symbol equal to the chart's own symbol would draw over itself
          compare: Array.isArray(p.compare) ? p.compare.filter((c) => c !== s.symbol).slice(0, MAX_COMPARE) : s.compare,
          prefsAt: at,
        })),
    }),
    { name: 'cp-chart', version: 1 },
  ),
);
