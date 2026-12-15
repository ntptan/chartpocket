import { create } from 'zustand';
import { persist } from 'zustand/middleware';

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
  showTradeMarkers: boolean;
  showAvgCostLine: boolean;
  sound: boolean;
  /** "HH:mm" or '' */
  quietStart: string;
  quietEnd: string;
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
      upColor: '#22c55e',
      downColor: '#ef4444',
      binanceRest: DEFAULT_BINANCE_REST,
      binanceWs: DEFAULT_BINANCE_WS,
      alpacaKey: '',
      alpacaSecret: '',
      alpacaFeed: 'iex',
      holdingsInWatchlist: true,
      showTradeMarkers: true,
      showAvgCostLine: true,
      sound: true,
      quietStart: '',
      quietEnd: '',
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
