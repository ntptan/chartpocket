// "Help me count": find turning points with a ZigZag and propose wave counts that pass the Elliott rules.
// A suggestion is a starting point for the user to adjust, never a forecast.
import { analyzeWaves, waveBreak, waveFit, type WaveKind } from './index';
import { rsiValues } from '../indicators';

export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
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
  /** what speaks for this count besides the ratios (volume, RSI) */
  reasons: string[];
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

// ratios outside these are legal but too unusual to propose as a draft
const RANGE: Partial<Record<WaveKind, Record<number, [number, number]>>> = {
  elliott: { 2: [0.236, 0.886], 3: [1, 4.236], 4: [0.146, 0.786], 5: [0.382, 2.618] },
  abc: { 2: [0.236, 1.382], 3: [0.618, 2.618] },
};

function score(kind: WaveKind, prices: number[], recent: boolean): number | null {
  const a = analyzeWaves(kind, prices);
  if (a.issues.length) return null;
  // the newest leg may still be running: it can only grow, so it just must not be too long already
  const running = recent ? prices.length - 1 : -1;
  for (const r of a.ratios) {
    const [lo, hi] = RANGE[kind]?.[r.wave] ?? [0, Infinity];
    if (r.value > hi || (r.wave !== running && r.value < lo)) return null;
  }
  // closeness to the usual ratios for this pattern (zigzag / flat / impulse ...), less for each guideline missed
  const f = waveFit(a.pattern, a.ratios) ?? 0;
  // fuller counts and counts that reach today are more useful
  return f * a.ratios.length - a.notes.length * 0.3 + prices.length * 0.3 + (recent ? 1 : 0);
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * What else supports a count, from the bars between its points (`idx` = bar index of each point):
 * wave 3 on the heaviest volume, and RSI weakening into the end of wave 5 or C (divergence).
 */
export function waveConfirm(kind: WaveKind, idx: number[], bars: Bar[]): { bonus: number; reasons: string[] } {
  const reasons: string[] = [];
  let bonus = 0;
  const n = idx.length;
  if (n < 2) return { bonus, reasons };
  const dir = bars[idx[1]].close > bars[idx[0]].close ? 1 : -1;
  const legVol = (i: number) => avg(bars.slice(idx[i - 1] + 1, idx[i] + 1).map((b) => b.volume ?? 0));
  if (kind === 'elliott' && n >= 4) {
    const v3 = legVol(3);
    const others = [legVol(1), ...(n >= 6 ? [legVol(5)] : [])];
    if (v3 > 0 && v3 > Math.max(...others) * 1.1) {
      bonus += 0.5;
      reasons.push('วอลุ่มคลื่น 3 สูงสุด');
    }
  }
  // RSI divergence: price goes further, RSI does not
  const [a, b] = kind === 'elliott' ? [3, 5] : [1, 3];
  if (n > b) {
    const rsi = rsiValues(bars.map((x) => x.close));
    const ra = rsi[idx[a]];
    const rb = rsi[idx[b]];
    const further = dir * (bars[idx[b]].close - bars[idx[a]].close) > 0;
    if (ra != null && rb != null && further && dir * (rb - ra) < -2) {
      bonus += 0.5;
      reasons.push(`RSI อ่อนแรงที่${kind === 'elliott' ? 'คลื่น 5' : ' C'} (divergence)`);
    }
  }
  return { bonus, reasons };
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
      const c = waveConfirm(
        kind,
        w.map((p) => p.index),
        b,
      );
      out.push({ kind, score: sc + c.bonus, points, reasons: c.reasons });
    };
    for (const n of [6, 5, 4, 3]) tryWindow('elliott', last, n);
    // a finished impulse followed by a correction that is still unfolding
    for (let e = last - 1; e >= last - 3; e--) tryWindow('elliott', e, 6);
    for (const n of [4, 3]) tryWindow('abc', last, n);
  }
  return out.sort((x, y) => y.score - x.score).slice(0, max);
}
