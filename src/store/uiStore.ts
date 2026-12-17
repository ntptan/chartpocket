import { create } from 'zustand';
import type { Quote } from '../lib/data/DataProvider';
import { uid } from '../lib/format';
import { useChart } from './chartStore';

/** Main sections (bottom menu). */
export type Tab = 'markets' | 'chart' | 'portfolio' | 'alerts' | 'settings';
export const TABS: Tab[] = ['portfolio', 'markets', 'chart', 'alerts', 'settings'];

/** Sheets that slide up over the chart. Tab names are accepted by open() and switch the section instead. */
export type SheetName = 'indicators' | 'draw' | 'search' | 'chartType' | 'watchlist' | Tab | null;

export interface Toast {
  id: string;
  text: string;
  kind: 'info' | 'error' | 'alert' | 'success';
}

interface UiState {
  tab: Tab;
  sheet: SheetName;
  sheetArg: Record<string, unknown> | null;
  toasts: Toast[];
  quotes: Record<string, Quote>;
  open: (s: SheetName, arg?: Record<string, unknown> | null) => void;
  goTab: (t: Tab) => void;
  /** Open a symbol on the chart tab. */
  showChart: (symbol: string) => void;
  close: () => void;
  toast: (text: string, kind?: Toast['kind'], ms?: number) => void;
  dismiss: (id: string) => void;
  setQuote: (q: Quote) => void;
}

// F5 / reload stays on the same section; a fresh launch (new tab, home-screen app) still opens on portfolio
const TAB_KEY = 'cp-tab';
const savedTab = (() => {
  try {
    const t = sessionStorage.getItem(TAB_KEY) as Tab | null;
    return t && TABS.includes(t) ? t : null;
  } catch {
    return null;
  }
})();

export const useUi = create<UiState>()((set, get) => ({
  tab: savedTab ?? 'portfolio',
  sheet: null,
  sheetArg: null,
  toasts: [],
  quotes: {},
  open: (sheet, sheetArg = null) => {
    if (sheet === 'watchlist') return set({ tab: 'markets', sheet: null, sheetArg });
    if (sheet && (TABS as string[]).includes(sheet)) return set({ tab: sheet as Tab, sheet: null, sheetArg });
    set({ sheet, sheetArg });
  },
  goTab: (tab) => set({ tab, sheet: null, sheetArg: null }),
  showChart: (symbol) => {
    useChart.getState().setSymbol(symbol);
    set({ tab: 'chart', sheet: null, sheetArg: null });
  },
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

useUi.subscribe((s, p) => {
  if (s.tab === p.tab) return;
  try {
    sessionStorage.setItem(TAB_KEY, s.tab);
  } catch {
    /* storage blocked (private mode) */
  }
});
