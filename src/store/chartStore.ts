import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ChartType, IndicatorConfig, Timeframe } from '../types';
import { uid } from '../lib/format';

export const INDICATOR_DEFAULTS: Record<IndicatorConfig['kind'], { params: Record<string, number>; color: string; label: string; pane: boolean }> = {
  sma: { params: { period: 20 }, color: '#f59e0b', label: 'SMA', pane: false },
  ema: { params: { period: 50 }, color: '#38bdf8', label: 'EMA', pane: false },
  bb: { params: { period: 20, mult: 2 }, color: '#a78bfa', label: 'Bollinger Bands', pane: false },
  vwap: { params: {}, color: '#f472b6', label: 'VWAP', pane: false },
  rsi: { params: { period: 14 }, color: '#c084fc', label: 'RSI', pane: true },
  macd: { params: { fast: 12, slow: 26, signal: 9 }, color: '#38bdf8', label: 'MACD', pane: true },
  stochrsi: { params: { rsi: 14, stoch: 14, k: 3, d: 3 }, color: '#38bdf8', label: 'Stoch RSI', pane: true },
};

interface ChartState {
  symbol: string;
  tf: Timeframe;
  chartType: ChartType;
  indicators: IndicatorConfig[];
  setSymbol: (s: string) => void;
  setTf: (tf: Timeframe) => void;
  setChartType: (t: ChartType) => void;
  addIndicator: (kind: IndicatorConfig['kind']) => void;
  updateIndicator: (id: string, p: Partial<IndicatorConfig>) => void;
  removeIndicator: (id: string) => void;
}

export const useChart = create<ChartState>()(
  persist(
    (set) => ({
      symbol: 'BINANCE:BTCUSDT',
      tf: '1h',
      chartType: 'candle',
      indicators: [],
      setSymbol: (symbol) => set({ symbol }),
      setTf: (tf) => set({ tf }),
      setChartType: (chartType) => set({ chartType }),
      addIndicator: (kind) =>
        set((s) => ({
          indicators: [
            ...s.indicators,
            { id: uid(), kind, params: { ...INDICATOR_DEFAULTS[kind].params }, color: INDICATOR_DEFAULTS[kind].color, visible: true },
          ],
        })),
      updateIndicator: (id, p) => set((s) => ({ indicators: s.indicators.map((i) => (i.id === id ? { ...i, ...p } : i)) })),
      removeIndicator: (id) => set((s) => ({ indicators: s.indicators.filter((i) => i.id !== id) })),
    }),
    { name: 'cp-chart', version: 1 },
  ),
);
