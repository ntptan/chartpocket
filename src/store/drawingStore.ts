import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Drawing, DrawingPoint, DrawingType } from '../types';
import { uid } from '../lib/format';
import { mergeLook, type Look } from '../lib/toolLook';
import { suggestionParts, type WaveSuggestion } from '../lib/elliott/suggest';
import { applyEntry, record, type HistEntry } from '../lib/drawHistory';

/** Corrections (A-B-C, triangle, W-X-Y) get their own color, so they never blend into a 1-5 count drawn over them. */
export const ABC_COLOR = '#f97316';
const IMPULSE_FALLBACK = '#38bdf8';

/** The color a wave drawing should have for its type (other drawings keep what was chosen). */
export function waveColor(type: DrawingType, color: string): string {
  if (type === 'abc' || type === 'triangle' || type === 'wxy') return ABC_COLOR;
  if (type === 'elliott' && color === ABC_COLOR) return IMPULSE_FALLBACK;
  return color;
}

interface DrawingState {
  drawings: Drawing[];
  tool: DrawingType | null;
  pending: DrawingPoint[];
  selectedId: string | null;
  hidden: boolean;
  /** wave counts: draw the next-wave targets / break level / channel (of the count in focus) */
  waveTargets: boolean;
  setWaveTargets: (v: boolean) => void;
  color: string;
  /** per tool: the style its next drawing gets (the last one set in its style card) */
  toolLook: Partial<Record<DrawingType, Look>>;
  rememberLook: (t: DrawingType, p: Partial<Drawing>) => void;
  /** snap points to the nearest open/high/low/close */
  magnet: boolean;
  setMagnet: (m: boolean) => void;
  /** undo the last change to this symbol's drawings (add, move, edit, delete); false = nothing to undo */
  undo: (symbol: string) => boolean;
  redo: (symbol: string) => boolean;
  /** remember these drawings as they are now, as one undo step (before a drag, which then updates silently) */
  checkpoint: (ids: string[]) => void;
  past: HistEntry[];
  future: HistEntry[];
  /** copy / paste a drawing (Ctrl+C / Ctrl+V) */
  clip: Drawing | null;
  copy: (id: string) => void;
  paste: (symbol: string) => Drawing | null;
  /** double-click on a drawing: open its style panel */
  /** the selected drawing's style panel is open (double-click opens it) */
  styling: boolean;
  setStyling: (b: boolean) => void;
  openStyle: () => void;
  setTool: (t: DrawingType | null) => void;
  /** `full`: the finished drawing's points when the tool builds more than it places (long / short) */
  addPoint: (symbol: string, p: DrawingPoint, full?: DrawingPoint[]) => Drawing | null;
  /** wave counts: keep the points placed so far as a finished drawing */
  finish: (symbol: string) => Drawing | null;
  /** start the next count from the end of this one: A-B-C after a 1-5, a new 1-5 after an A-B-C */
  continueFrom: (d: Drawing) => void;
  update: (id: string, p: Partial<Drawing>, opts?: { silent?: boolean }) => void;
  remove: (id: string) => void;
  removeAll: (symbol: string) => void;
  select: (id: string | null) => void;
  setHidden: (h: boolean) => void;
  setColor: (c: string) => void;
  /** "help me count": the chart answers by placing the best count */
  suggestNonce: number;
  /** start the search no later than this time (recounting a count that broke) */
  suggestFrom: number | null;
  requestSuggest: (from?: number, scope?: AssistScope) => void;
  /** "help me count" in progress: the options found (a dashed draft on the chart until one is kept) */
  assist: { list: WaveSuggestion[]; i: number } | 'empty' | 'loading' | null;
  /** how far back the search looks */
  assistScope: AssistScope;
  setAssist: (a: DrawingState['assist']) => void;
  pickAssist: (i: number) => void;
  /** read the option on screen the other way (0-1-2-3 ↔ 0-A-B-C) */
  flipAssistKind: () => void;
  /** keep the option on screen as a real drawing (selected, with the others still a tap away) */
  acceptAssist: (symbol: string) => Drawing | null;
  /** other counts for a suggested drawing, to flip through */
  suggestions: { id: string; list: WaveSuggestion[]; i: number } | null;
  setSuggestions: (s: DrawingState['suggestions']) => void;
  /** used by sync */
  replaceAll: (d: Drawing[]) => void;
}

const MAX_HISTORY = 100;

/** a trend line / ray as an alert line (the alert level follows it); undefined for other drawings */
export function lineOf(d: Drawing): { t1: number; p1: number; t2: number; p2: number } | undefined {
  if ((d.type !== 'trend' && d.type !== 'ray') || d.points.length < 2) return undefined;
  const [a, b] = d.points;
  return { t1: a.time, p1: a.price, t2: b.time, p2: b.price };
}

export type AssistScope = 'screen' | 'more' | 'all';

const NEEDED: Record<DrawingType, number> = { hline: 1, vline: 1, trend: 2, ray: 2, rect: 2, fib: 2, measure: 2, prange: 2, elliott: 6, abc: 4, long: 1, short: 1, text: 1, arrow: 2, channel: 3, fibext: 3, triangle: 6, wxy: 6, brush: 1 };

export const useDrawings = create<DrawingState>()(
  persist(
    (set, get) => {
      /** one undo step for these drawings, before they change */
      const hist = (ids: string[], symbol?: string) => {
        if (!ids.length) return;
        const sym = symbol ?? get().drawings.find((d) => d.id === ids[0])?.symbol ?? '';
        set((s) => ({ past: [...s.past, record(s.drawings, ids, sym)].slice(-MAX_HISTORY), future: [] }));
      };
      const step = (symbol: string, from: 'past' | 'future') => {
        const stack = get()[from];
        let i = stack.length - 1;
        while (i >= 0 && stack[i].symbol !== symbol) i--;
        if (i < 0) return false;
        const e = stack[i];
        const r = applyEntry(get().drawings, e, Date.now());
        const to = from === 'past' ? 'future' : 'past';
        set((s) => ({
          drawings: r.drawings,
          [from]: s[from].filter((_, k) => k !== i),
          [to]: [...s[to], r.inverse].slice(-MAX_HISTORY),
          selectedId: null,
          styling: false,
        }));
        return true;
      };
      return {
      drawings: [],
      past: [],
      future: [],
      checkpoint: (ids) => hist(ids),
      redo: (symbol) => step(symbol, 'future'),
      clip: null,
      copy: (id) => set((s) => ({ clip: s.drawings.find((d) => d.id === id && !d.deletedAt) ?? null })),
      paste: (symbol) => {
        const c = get().clip;
        if (!c) return null;
        // a little below the original (on the same chart), so the copy is visibly a second line
        const shift = c.symbol === symbol ? 0.985 : 1;
        const d: Drawing = { ...c, id: uid(), symbol, locked: false, off: undefined, points: c.points.map((p) => ({ time: p.time, price: p.price * shift })), updatedAt: Date.now() };
        delete d.deletedAt;
        hist([d.id], symbol);
        set((s) => ({ drawings: [...s.drawings, d], selectedId: d.id }));
        return d;
      },
      styling: false,
      setStyling: (styling) => set({ styling }),
      openStyle: () => set({ styling: true }),
      tool: null,
      pending: [],
      selectedId: null,
      hidden: false,
      color: '#38bdf8',
      magnet: true,
      suggestNonce: 0,
      suggestFrom: null,
      requestSuggest: (from, scope) =>
        set((s) => ({
          suggestNonce: s.suggestNonce + 1,
          suggestFrom: from ?? (scope ? s.suggestFrom : null),
          assistScope: scope ?? 'screen',
          tool: null,
          pending: [],
          selectedId: null,
          assist: 'loading',
          hidden: false,
        })),
      assist: null,
      assistScope: 'screen',
      setAssist: (assist) => set({ assist }),
      pickAssist: (i) => set((s) => (s.assist && typeof s.assist === 'object' ? { assist: { ...s.assist, i } } : {})),
      flipAssistKind: () =>
        set((s) => {
          if (!s.assist || typeof s.assist !== 'object') return {};
          const a = s.assist;
          const cur = a.list[a.i];
          // a nested count: the big count is the one read the other way
          const next =
            cur.parent && cur.parentAlt
              ? {
                  ...cur,
                  parent: { ...cur.parent, kind: cur.parentAlt, variant: undefined, combo: cur.parentAltCombo },
                  parentAlt: cur.parent.kind,
                  parentAltCombo: cur.parent.combo,
                }
              : cur.alt
                ? { ...cur, kind: cur.alt, alt: cur.kind, variant: undefined, combo: cur.altCombo, altCombo: cur.combo }
                : null;
          if (!next) return {};
          const list = a.list.map((x, k) => (k === a.i ? next : x));
          return { assist: { ...a, list } };
        }),
      acceptAssist: (symbol) => {
        const a = get().assist;
        if (!a || typeof a !== 'object') return null;
        // nested / 1-5 + A-B-C: every count in the picture becomes a drawing; the one picked is selected
        const made: Drawing[] = suggestionParts(a.list[a.i]).map((p, k) => ({
          id: uid(),
          symbol,
          type: p.kind,
          ...(p.variant ? { variant: p.variant } : {}),
          ...(p.labels ? { labels: p.labels } : {}),
          ...(p.noRing ? { noRing: true } : {}),
          ...(p.width ? { width: p.width } : {}),
          ...(p.parts ? { parts: p.parts } : {}),
          points: p.points,
          color: waveColor(p.kind, get().color),
          updatedAt: Date.now() + k,
        }));
        const d = made[made.length - 1];
        hist(
          made.map((x) => x.id),
          symbol,
        );
        set((s) => ({ drawings: [...s.drawings, ...made], selectedId: d.id, assist: null, suggestions: { id: d.id, list: a.list, i: a.i } }));
        return d;
      },
      suggestions: null,
      setSuggestions: (suggestions) => set({ suggestions }),
      setMagnet: (magnet) => set({ magnet }),
      undo: (symbol) => {
        if (step(symbol, 'past')) return true;
        // nothing recorded (e.g. after a reload): take the newest drawing away, as before
        const last = get()
          .drawings.filter((d) => d.symbol === symbol && !d.deletedAt)
          .sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (last) get().remove(last.id);
        return !!last;
      },
      setTool: (tool) => set({ tool, pending: [], selectedId: null }),
      addPoint: (symbol, p, full) => {
        const { tool, pending, color } = get();
        if (!tool) return null;
        let pts = [...pending, p];
        if (pts.length < NEEDED[tool]) {
          set({ pending: pts });
          return null;
        }
        if (full) pts = full;
        const d: Drawing = { id: uid(), symbol, type: tool, points: pts, color: waveColor(tool, color), ...get().toolLook[tool], updatedAt: Date.now() };
        if (tool === 'text') d.text = 'ข้อความ';
        hist([d.id], symbol);
        // a new text opens its editor straight away
        set((s) => ({ drawings: [...s.drawings, d], pending: [], tool: null, selectedId: d.id, styling: tool === 'text' }));
        return d;
      },
      finish: (symbol) => {
        const { tool, pending, color } = get();
        if (!tool || pending.length < 2) return null;
        const d: Drawing = { id: uid(), symbol, type: tool, points: pending, color: waveColor(tool, color), ...get().toolLook[tool], updatedAt: Date.now() };
        hist([d.id], symbol);
        set((s) => ({ drawings: [...s.drawings, d], pending: [], tool: null, selectedId: d.id }));
        return d;
      },
      continueFrom: (d) => {
        const last = d.points[d.points.length - 1];
        set({ tool: d.type === 'elliott' ? 'abc' : 'elliott', pending: [{ time: last.time, price: last.price }], selectedId: null });
      },
      update: (id, p, opts) => {
        if (!opts?.silent) hist([id]);
        set((s) => ({
          drawings: s.drawings.map((d) => {
            if (d.id !== id) return d;
            const n = { ...d, ...p, updatedAt: Date.now() };
            // switching a count between 1-5 and A-B-C switches its color too
            if (p.type && p.type !== d.type && !p.color) n.color = waveColor(p.type, n.color);
            return n;
          }),
        }));
      },
      remove: (id) => {
        hist([id]);
        set((s) => ({
          drawings: s.drawings.map((d) => (d.id === id ? { ...d, deletedAt: Date.now(), updatedAt: Date.now() } : d)),
          selectedId: s.selectedId === id ? null : s.selectedId,
        }));
      },
      removeAll: (symbol) => {
        hist(
          get()
            .drawings.filter((d) => d.symbol === symbol && !d.deletedAt)
            .map((d) => d.id),
          symbol,
        );
        set((s) => ({
          drawings: s.drawings.map((d) =>
            d.symbol === symbol && !d.deletedAt ? { ...d, deletedAt: Date.now(), updatedAt: Date.now() } : d,
          ),
          selectedId: null,
        }));
      },
      select: (selectedId) => set((s) => (s.selectedId === selectedId ? {} : { selectedId, styling: false })),
      setHidden: (hidden) => set({ hidden }),
      waveTargets: true,
      setWaveTargets: (waveTargets) => set({ waveTargets }),
      // the colour picked in the draw sheet: every tool draws in it from now on
      setColor: (color) =>
        set((s) => ({
          color,
          toolLook: Object.fromEntries(Object.entries(s.toolLook).flatMap(([t, l]) => { const m = mergeLook(l, { color: undefined }); return m ? [[t, m]] : []; })) as DrawingState['toolLook'],
        })),
      toolLook: {},
      rememberLook: (t, p) =>
        set((s) => {
          const l = mergeLook(s.toolLook[t], p);
          if (l === s.toolLook[t]) return {};
          const next = { ...s.toolLook };
          if (l) next[t] = l;
          else delete next[t];
          return { toolLook: next };
        }),
      replaceAll: (drawings) => set({ drawings }),
      };
    },
    {
      name: 'cp-drawings',
      version: 2,
      // the last steps of undo history survive a reload
      partialize: (s) => ({ drawings: s.drawings, hidden: s.hidden, color: s.color, toolLook: s.toolLook, magnet: s.magnet, waveTargets: s.waveTargets, past: s.past.slice(-30), future: s.future.slice(-30) }),
      // v2: A-B-C counts drawn before they had their own color
      migrate: (old, from) => {
        const st = old as { drawings?: Drawing[] };
        if (from < 2 && st.drawings)
          st.drawings = st.drawings.map((d) => (d.type === 'abc' && d.color !== ABC_COLOR ? { ...d, color: ABC_COLOR, updatedAt: Date.now() } : d));
        return st as never;
      },
    },
  ),
);

export const NEEDED_POINTS = NEEDED;
