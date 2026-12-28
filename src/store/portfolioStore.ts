import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Trade } from '../types';
import { uid } from '../lib/format';

interface PortfolioState {
  trades: Trade[];
  csvMapping: Record<string, string>;
  add: (t: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>) => Trade;
  addMany: (t: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>[]) => number;
  update: (id: string, p: Partial<Trade>) => void;
  remove: (id: string) => void;
  restore: (id: string) => void;
  /** ids removed for good, kept until sync deletes the server row */
  purged: string[];
  purge: (ids: string[]) => void;
  clearPurged: (ids: string[]) => void;
  setCsvMapping: (m: Record<string, string>) => void;
  replaceAll: (t: Trade[]) => void;
}

export const usePortfolio = create<PortfolioState>()(
  persist(
    (set) => ({
      trades: [],
      csvMapping: {},
      add: (t) => {
        const now = Date.now();
        const tr: Trade = { ...t, id: uid(), createdAt: now, updatedAt: now };
        set((s) => ({ trades: [...s.trades, tr] }));
        return tr;
      },
      addMany: (list) => {
        const now = Date.now();
        const rows = list.map((t, i) => ({ ...t, id: uid(), createdAt: now + i, updatedAt: now }));
        set((s) => ({ trades: [...s.trades, ...rows] }));
        return rows.length;
      },
      update: (id, p) => set((s) => ({ trades: s.trades.map((t) => (t.id === id ? { ...t, ...p, updatedAt: Date.now() } : t)) })),
      remove: (id) =>
        set((s) => ({ trades: s.trades.map((t) => (t.id === id ? { ...t, deletedAt: Date.now(), updatedAt: Date.now() } : t)) })),
      restore: (id) =>
        set((s) => ({ trades: s.trades.map((t) => (t.id === id ? { ...t, deletedAt: undefined, updatedAt: Date.now() } : t)) })),
      purged: [],
      purge: (ids) => set((s) => ({ trades: s.trades.filter((t) => !ids.includes(t.id)), purged: [...new Set([...s.purged, ...ids])] })),
      clearPurged: (ids) => set((s) => ({ purged: s.purged.filter((x) => !ids.includes(x)) })),
      setCsvMapping: (csvMapping) => set({ csvMapping }),
      replaceAll: (trades) => set({ trades }),
    }),
    { name: 'cp-portfolio', version: 1 },
  ),
);

export const liveTrades = (t: Trade[]) => t.filter((x) => !x.deletedAt);
