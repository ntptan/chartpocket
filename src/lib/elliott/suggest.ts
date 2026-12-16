// "Help me count": find turning points with a ZigZag and propose wave counts that pass the Elliott rules.
// A suggestion is a starting point for the user to adjust, never a forecast.
import { analyzeWaves, waveBreak, type WaveKind } from './index';

export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface Pivot {
  index: number;
  price: number;
  kind: 'high' | 'low';
  /** the newest extreme: the move from it may still extend */
  open?: boolean;
}

export interface WaveSuggestion {
  kind: WaveKind;
  points: { index: number; time: number; price: number }[];
  score: number;
}

/** Turning points of every move of at least `t` (0.05 = 5%), on highs and lows. */
export function zigzag(b: Bar[], t: number): Pivot[] {
  const piv: Pivot[] = [];
  if (b.length < 2) return piv;
  let dir = 0;
  let hi = 0;
  let lo = 0;
  let ext = 0;
  for (let i = 1; i < b.length; i++) {
    if (dir === 0) {
      if (b[i].high > b[hi].high) hi = i;
      if (b[i].low < b[lo].low) lo = i;
      if (b[hi].high >= b[lo].low * (1 + t)) {
        if (lo < hi) {
          piv.push({ index: lo, price: b[lo].low, kind: 'low' });
          dir = 1;
          ext = hi;
        } else {
          piv.push({ index: hi, price: b[hi].high, kind: 'high' });
          dir = -1;
          ext = lo;
        }
      }
    } else if (dir === 1) {
      if (b[i].high >= b[ext].high) ext = i;
      else if (b[i].low <= b[ext].high * (1 - t)) {
        piv.push({ index: ext, price: b[ext].high, kind: 'high' });
        dir = -1;
        ext = i;
      }
    } else {
      if (b[i].low <= b[ext].low) ext = i;
      else if (b[i].high >= b[ext].low * (1 + t)) {
        piv.push({ index: ext, price: b[ext].low, kind: 'low' });
        dir = 1;
        ext = i;
      }
    }
  }
  if (dir !== 0) piv.push({ index: ext, price: dir === 1 ? b[ext].high : b[ext].low, kind: dir === 1 ? 'high' : 'low', open: true });
  return piv;
}

// ratios that show up most often, per wave (index = wave number)
const TYPICAL: Record<WaveKind, Record<number, number[]>> = {
  elliott: { 2: [0.5, 0.618], 3: [1.618], 4: [0.382], 5: [1, 0.618] },
  abc: { 2: [0.5, 0.618], 3: [1, 1.618] },
};

// ratios outside these are legal but too unusual to propose as a draft
const RANGE: Record<WaveKind, Record<number, [number, number]>> = {
  elliott: { 2: [0.236, 0.886], 3: [1, 4.236], 4: [0.146, 0.786], 5: [0.382, 2.618] },
  abc: { 2: [0.236, 1], 3: [0.618, 2.618] },
};

function score(kind: WaveKind, prices: number[], recent: boolean): number | null {
  const a = analyzeWaves(kind, prices);
  if (a.issues.length) return null;
  // the newest leg may still be running: it can only grow, so it just must not be too long already
  const running = recent ? prices.length - 1 : -1;
  for (const r of a.ratios) {
    const [lo, hi] = RANGE[kind][r.wave] ?? [0, Infinity];
    if (r.value > hi || (r.wave !== running && r.value < lo)) return null;
  }
  let s = 0;
  for (const r of a.ratios) {
    const near = Math.min(...(TYPICAL[kind][r.wave] ?? [r.value]).map((t) => Math.abs(r.value - t) / t));
    s += Math.max(0, 1 - near * 2);
  }
  // fuller counts and counts that reach today are more useful
  return s + prices.length * 0.3 + (recent ? 1 : 0);
}

/**
 * Best wave counts in these bars, best first (at most `max`).
 * `later`: bars after these (off screen to the right, up to now) — a count that price has
 * already broken, in `b` or in `later`, is never suggested.
 */
export function suggestWaves(b: Bar[], max = 3, later: Bar[] = []): WaveSuggestion[] {
  if (b.length < 10) return [];
  const atr = b.reduce((s, x) => s + (x.high - x.low) / x.close, 0) / b.length;
  const all = later.length ? [...b, ...later] : b;
  const out: WaveSuggestion[] = [];
  const seen = new Set<string>();
  for (const k of [3, 5, 8, 13, 21]) {
    const piv = zigzag(b, Math.max(0.003, k * atr));
    const last = piv.length - 1;
    const tryWindow = (kind: WaveKind, end: number, n: number) => {
      const start = end - n + 1;
      if (start < 0) return;
      const w = piv.slice(start, end + 1);
      const sc = score(
        kind,
        w.map((p) => p.price),
        end === last,
      );
      if (sc == null) return;
      const key = `${kind}:${w.map((p) => p.index).join(',')}`;
      if (seen.has(key)) return;
      seen.add(key);
      const points = w.map((p) => ({ index: p.index, time: b[p.index].time, price: p.price }));
      if (waveBreak(kind, points, all)) return;
      out.push({ kind, score: sc, points });
    };
    for (const n of [6, 5, 4, 3]) tryWindow('elliott', last, n);
    // a finished impulse followed by a correction that is still unfolding
    for (let e = last - 1; e >= last - 3; e--) tryWindow('elliott', e, 6);
    for (const n of [4, 3]) tryWindow('abc', last, n);
  }
  return out.sort((x, y) => y.score - x.score).slice(0, max);
}
