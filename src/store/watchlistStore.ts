import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface WatchlistState {
  symbols: string[];
  updatedAt: number;
  add: (s: string) => void;
  remove: (s: string) => void;
  move: (from: number, to: number) => void;
  replace: (symbols: string[], updatedAt: number) => void;
}

export const useWatchlist = create<WatchlistState>()(
  persist(
    (set) => ({
      symbols: ['BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'BINANCE:SOLUSDT'],
      updatedAt: 0,
      add: (s) => set((st) => (st.symbols.includes(s) ? st : { symbols: [...st.symbols, s], updatedAt: Date.now() })),
      remove: (s) => set((st) => ({ symbols: st.symbols.filter((x) => x !== s), updatedAt: Date.now() })),
      move: (from, to) =>
        set((st) => {
          const a = [...st.symbols];
          const [x] = a.splice(from, 1);
          a.splice(to, 0, x);
          return { symbols: a, updatedAt: Date.now() };
        }),
      replace: (symbols, updatedAt) => set({ symbols, updatedAt }),
    }),
    { name: 'cp-watchlist', version: 1 },
  ),
);
