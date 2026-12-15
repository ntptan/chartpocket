import { create } from 'zustand';
import type { Quote } from '../lib/data/DataProvider';
import { uid } from '../lib/format';

export type SheetName =
  | 'indicators'
  | 'draw'
  | 'watchlist'
  | 'alerts'
  | 'settings'
  | 'portfolio'
  | 'search'
  | 'chartType'
  | null;

export interface Toast {
  id: string;
  text: string;
  kind: 'info' | 'error' | 'alert' | 'success';
}

interface UiState {
  sheet: SheetName;
  sheetArg: Record<string, unknown> | null;
  toasts: Toast[];
  quotes: Record<string, Quote>;
  open: (s: SheetName, arg?: Record<string, unknown> | null) => void;
  close: () => void;
  toast: (text: string, kind?: Toast['kind'], ms?: number) => void;
  dismiss: (id: string) => void;
  setQuote: (q: Quote) => void;
}

export const useUi = create<UiState>()((set, get) => ({
  sheet: null,
  sheetArg: null,
  toasts: [],
  quotes: {},
  open: (sheet, sheetArg = null) => set({ sheet, sheetArg }),
  close: () => set({ sheet: null, sheetArg: null }),
  toast: (text, kind = 'info', ms = 3500) => {
    const id = uid();
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
    if (ms > 0) setTimeout(() => get().dismiss(id), ms);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setQuote: (q) => set((s) => ({ quotes: { ...s.quotes, [q.symbol]: q } })),
}));

export const toast = (text: string, kind?: Toast['kind'], ms?: number) => useUi.getState().toast(text, kind, ms);
