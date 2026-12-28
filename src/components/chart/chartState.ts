// Chart state other modules read, kept out of ChartView so the chart (and lightweight-charts) can load lazily.
import { create } from 'zustand';
import type { Candle } from '../../types';

/** Hovered bar (long-press crosshair) for the OHLC legend. */
export const useHover = create<{ bar: Candle | null; price: number | null; set: (b: Candle | null, p: number | null) => void }>((set) => ({
  bar: null,
  price: null,
  set: (bar, price) => set({ bar, price }),
}));

/** Last price / change for the header; the latest bar for the desktop legend. */
export const useLast = create<{
  price: number | null;
  ref: number | null;
  bar: Candle | null;
  prev: Candle | null;
  set: (p: number | null, r: number | null) => void;
  setBars: (c: Candle[]) => void;
}>((set) => ({
  price: null,
  ref: null,
  bar: null,
  prev: null,
  set: (price, ref) => set({ price, ref }),
  setBars: (c) => set({ bar: c[c.length - 1] ? { ...c[c.length - 1] } : null, prev: c[c.length - 2] ?? null }),
}));
