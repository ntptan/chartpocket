// Crypto Fear & Greed index (alternative.me, daily, CORS open). Stocks have no free open source for this.
import { readCache, writeCache } from './symbols';

export interface FngPoint {
  value: number;
  /** unix seconds (start of the day it is for) */
  time: number;
}

export type FngZone = 'xfear' | 'fear' | 'neutral' | 'greed' | 'xgreed';

/** the index's own bands: 0–24 / 25–46 / 47–54 / 55–75 / 76–100 */
export function fngZone(v: number): FngZone {
  if (v < 25) return 'xfear';
  if (v < 47) return 'fear';
  if (v < 55) return 'neutral';
  if (v < 76) return 'greed';
  return 'xgreed';
}

export const FNG_TH: Record<FngZone, string> = {
  xfear: 'กลัวสุดขีด',
  fear: 'กลัว',
  neutral: 'กลางๆ',
  greed: 'โลภ',
  xgreed: 'โลภสุดขีด',
};

export const FNG_COLOR: Record<FngZone, string> = {
  xfear: '#ef4444',
  fear: '#f97316',
  neutral: '#eab308',
  greed: '#84cc16',
  xgreed: '#22c55e',
};

/** value n days before the latest (history newest first); null when the history is shorter */
export function fngAgo(hist: FngPoint[], days: number): number | null {
  if (!hist.length) return null;
  const want = hist[0].time - days * 86400;
  const p = hist.find((h) => h.time <= want + 3600);
  return p ? p.value : null;
}

const KEY = 'cp-fng';
export async function fetchFng(): Promise<FngPoint[]> {
  const hit = readCache<FngPoint[]>(KEY, 30 * 60_000);
  if (hit) return hit;
  const r = await fetch('https://api.alternative.me/fng/?limit=31');
  if (!r.ok) throw new Error(`fng ${r.status}`);
  const j = (await r.json()) as { data?: { value: string; timestamp: string }[] };
  const out = (j.data ?? []).map((d) => ({ value: Number(d.value), time: Number(d.timestamp) })).filter((d) => Number.isFinite(d.value));
  out.sort((a, b) => b.time - a.time);
  if (out.length) writeCache(KEY, out);
  return out;
}
