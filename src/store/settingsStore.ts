import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Timeframe } from '../types';

/** a small extra chart on the computer layout; symbol null = the same symbol as the main chart */
export interface DeskSlot {
  symbol: string | null;
  tf: Timeframe;
}

export interface SettingsState {
  theme: 'dark' | 'light';
  timezone: string;
  upColor: string;
  downColor: string;
  binanceRest: string;
  binanceWs: string;
  alpacaKey: string;
  alpacaSecret: string;
  alpacaFeed: 'iex' | 'sip';
  holdingsInWatchlist: boolean;
  /** computer layout: watchlist column beside the chart (old; deskPanel replaced it) */
  deskWatch: boolean;
  /** computer layout: which panel is open right of the chart (null = only the icon strip) */
  deskPanel: 'watch' | 'info' | 'alerts' | 'objects' | null;
  /** long / short tool: money at risk per trade (USD), for the position size */
  riskAmount: number;
  /** portfolio goal: reach `amount` (in `currency`) by `date` (YYYY-MM), assuming `returnPct` a year */
  goal: { amount: number; currency: 'USD' | 'THB'; date: string; returnPct: number } | null;
  /** growth chart: "what if the same money went into" this symbol (null = off) */
  benchmark: string | null;
  /** target allocation, symbol → % (sums to 100) */
  targets: Record<string, number>;
  /** flag the portfolio when a holding is this many % points off its target */
  targetDrift: number;
  /** computer chart page: 1, 2 or 4 charts */
  deskLayout: 1 | 2 | 4;
  deskSlots: DeskSlot[];
  showTradeMarkers: boolean;
  /** chart: Fear & Greed / RSI-by-timeframe window */
  showMood: boolean;
  showAvgCostLine: boolean;
  sound: boolean;
  /** "HH:mm" or '' */
  quietStart: string;
  quietEnd: string;
  /** device-only display preferences */
  hideAmounts: boolean;
  displayCcy: 'USD' | 'THB';
  holdingSort: 'value' | 'pnl' | 'pct' | 'name';
  /** how a sell's cost is counted: average cost (default) or oldest shares first */
  costMethod: 'avg' | 'fifo';
  updatedAt: number;
  set: (p: Partial<Omit<SettingsState, 'set'>>) => void;
}

export const DEFAULT_BINANCE_REST = 'https://data-api.binance.vision';
export const DEFAULT_BINANCE_WS = 'wss://data-stream.binance.vision/ws';

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'dark',
      timezone: 'Asia/Bangkok',
      upColor: '#2fbf87',
      downColor: '#f2626f',
      binanceRest: DEFAULT_BINANCE_REST,
      binanceWs: DEFAULT_BINANCE_WS,
      alpacaKey: '',
      alpacaSecret: '',
      alpacaFeed: 'iex',
      holdingsInWatchlist: true,
      deskWatch: true,
      deskPanel: 'watch',
      riskAmount: 100,
      goal: null,
      benchmark: 'US:SPY',
      targets: {},
      targetDrift: 5,
      deskLayout: 1,
      deskSlots: [
        { symbol: null, tf: '4h' },
        { symbol: null, tf: '1w' },
        { symbol: null, tf: '1h' },
      ],
      showTradeMarkers: true,
      showMood: true,
      showAvgCostLine: true,
      sound: true,
      quietStart: '',
      quietEnd: '',
      hideAmounts: false,
      displayCcy: 'USD',
      holdingSort: 'value',
      costMethod: 'avg',
      updatedAt: 0,
      set: (p) => set({ ...p, updatedAt: Date.now() }),
    }),
    { name: 'cp-settings', version: 1 },
  ),
);

export const hasAlpaca = (): boolean => {
  const s = useSettings.getState();
  return !!(s.alpacaKey && s.alpacaSecret);
};

/** Changes one of the extra desktop charts (layout 2 / 4). */
export function setSlot(i: number, p: Partial<DeskSlot>) {
  const st = useSettings.getState();
  st.set({ deskSlots: st.deskSlots.map((s, k) => (k === i ? { ...s, ...p } : s)) });
}
