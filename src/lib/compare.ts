// Compare another symbol on the chart: its closes put on the main symbol's bar times only,
// so the shared time scale (and everything drawn by bar index) stays as it is.
import type { Candle } from '../types';

export function alignCompare(mainTimes: number[], other: Pick<Candle, 'time' | 'close'>[]): { time: number; value: number }[] {
  const out: { time: number; value: number }[] = [];
  let j = -1;
  for (const t of mainTimes) {
    while (j + 1 < other.length && other[j + 1].time <= t) j++;
    if (j >= 0) out.push({ time: t, value: other[j].close });
  }
  return out;
}

export const COMPARE_COLORS = ['#f472b6', '#a3e635', '#fb923c'];
export const MAX_COMPARE = 3;
