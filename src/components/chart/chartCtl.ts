// A handle on the one chart on screen, for controls that live outside ChartView
// (desktop toolbar, bottom bar, context menu). ChartView fills these in while it is mounted.
import { create } from 'zustand';
import type { Timeframe } from '../../types';

export const chartCtl = {
  /** show the last `seconds` of time (loads older bars when needed) */
  showRange: (_seconds: number | 'all' | 'ytd') => {},
  /** price + time back to fitted */
  fitAll: () => {},
  /** PNG of the chart with its drawings, saved as a file */
  snapshot: () => {},
  /** remove the crosshair a tap left behind (phone) */
  clearCrosshair: () => {},
};

/** Date-range buttons: each one also picks a timeframe that shows it well */
export const RANGES: { label: string; tf: Timeframe; span: number | 'all' | 'ytd' }[] = [
  { label: '1D', tf: '5m', span: 86400 },
  { label: '5D', tf: '30m', span: 5 * 86400 },
  { label: '1M', tf: '4h', span: 30 * 86400 },
  { label: '3M', tf: '1d', span: 91 * 86400 },
  { label: '6M', tf: '1d', span: 182 * 86400 },
  { label: 'YTD', tf: '1d', span: 'ytd' },
  { label: '1Y', tf: '1d', span: 365 * 86400 },
  { label: '5Y', tf: '1w', span: 5 * 365 * 86400 },
  { label: 'ทั้งหมด', tf: '1M', span: 'all' },
];

/** Values for the legend: the hovered bar's, or the latest when nothing is hovered (indicator id → values) */
export const useLegend = create<{ ind: Record<string, (number | null)[]>; set: (ind: Record<string, (number | null)[]>) => void }>((set) => ({
  ind: {},
  set: (ind) => set({ ind }),
}));
