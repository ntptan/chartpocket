// "Help me count": find turning points with a ZigZag and propose wave counts that pass the Elliott rules.
// A suggestion is a starting point for the user to adjust, never a forecast.
import { analyzeWaves, comboName, waveBreak, waveFit, WAVE_LABELS, type ComboPart, type WaveAnalysis, type WaveKind } from './index';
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

export interface SugPoint {
  index: number;
  time: number;
  price: number;
}

/** one count: what it is and where its points are */
export interface SugCount {
  kind: WaveKind;
  /** 1-5 read as a diagonal (wave 4 may overlap wave 1) */
  variant?: 'diagonal';
  points: SugPoint[];
  /** W-X-Y: what W, Y (, Z) look like, guessed from each leg's own swings */
  combo?: ComboPart[];
}

export type SugConf = 'high' | 'mid' | 'low';

export interface WaveSuggestion extends SugCount {
  /** for ranking only */
  score: number;
  /** 0–1, comparable between charts: how much this looks like a real Elliott structure */
  quality: number;
  conf: SugConf;
  /** what speaks for this count (ratios, time, subwaves, volume, RSI) */
  reasons: string[];
  /** what speaks against it */
  doubts: string[];
  /** the last point is the newest swing: that wave may still be running */
  open?: boolean;
  /** the same points also read as this kind (0-1-2-3 ↔ 0-A-B-C): the classic Elliott ambiguity */
  alt?: WaveKind;
  /** W-X-Y parts for the `alt` reading */
  altCombo?: ComboPart[];
  /** the finished count right before this one (1-5 then A-B-C, or A-B-C then a new 1-5) */
  prior?: SugCount;
  /** the larger-degree count this one sits inside: this count is the subdivision of its last, running wave */
  parent?: SugCount;
  /** the big count's points also read as this kind */
  parentAlt?: WaveKind;
  parentAltCombo?: ComboPart[];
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
  if (n > b && (kind === 'elliott' || kind === 'abc')) {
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

// ratios outside these are legal but too unusual to propose as a draft
type RangeKey = WaveKind | 'diagonal';
const RANGE: Partial<Record<RangeKey, Record<number, [number, number]>>> = {
  elliott: { 2: [0.236, 0.886], 3: [1, 4.236], 4: [0.146, 0.786], 5: [0.382, 2.618] },
  diagonal: { 2: [0.382, 0.95], 3: [0.5, 1.8], 4: [0.382, 0.95], 5: [0.5, 1.8] },
  abc: { 2: [0.236, 1.382], 3: [0.618, 2.618] },
  triangle: { 2: [0.5, 1.05], 3: [0.5, 1.05], 4: [0.5, 1.05], 5: [0.5, 1.05] },
  // X against W (and the second X against Y) · Y and Z against W
  wxy: { 2: [0.382, 1.382], 3: [0.618, 1.618], 4: [0.382, 1.382], 5: [0.618, 1.618] },
};
// triangles worth proposing (an expanding triangle from pivots alone is mostly noise)
const TRI_OK = new Set(['triangle', 'barrier', 'runTriangle']);

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Durations in proportion: neighbouring legs within ~4× of each other is normal, past 8× the pivots
 * most likely belong to different degrees. The running leg may still grow, so only "too long" counts there.
 * Returns 0–1 (null = reject) and the doubts to show.
 */
export function timeFit(kind: WaveKind, idx: number[], running: boolean): { fit: number; doubt: string | null } | null {
  const d = idx.slice(1).map((x, i) => Math.max(1, x - idx[i]));
  const pen: number[] = [];
  let worst = 1;
  let worstAt = 0;
  for (let i = 1; i < d.length; i++) {
    const last = running && i === d.length - 1;
    // the running leg being shorter than the one before is fine: it isn't over
    if (last && d[i] < d[i - 1]) continue;
    const r = Math.max(d[i], d[i - 1]) / Math.min(d[i], d[i - 1]);
    if (r > 8) return null;
    pen.push(Math.min(1, Math.log(r) / Math.log(8)));
    if (r > worst) {
      worst = r;
      worstAt = i;
    }
  }
  const fit = pen.length ? 1 - avg(pen) : 0.6;
  const L = (i: number) => WAVE_LABELS[kind][i];
  const doubt = worst > 4 ? `เวลาคลื่น ${L(worstAt)} กับ ${L(worstAt + 1)} ต่างกัน ${worst.toFixed(0)} เท่า` : null;
  return { fit, doubt };
}

/** how many smaller swings a leg is made of, at a size the leg can show (1 = too small to tell) */
export function subwaves(b: Bar[], from: number, to: number, atr: number): number {
  if (to - from < 4) return 1;
  const move = Math.abs(b[to].close - b[from].close) / b[from].close || Math.abs(b[to].high - b[from].low) / b[from].low;
  const t = Math.max(move * 0.14, atr * 1.5);
  if (t > move * 0.5) return 1;
  const piv = zigzag(b.slice(from, to + 1), t);
  return Math.max(1, piv.length - 1);
}

/** what each leg should subdivide into: 5 (motive) or 3 (corrective) */
function expectedSub(kind: WaveKind, pattern: string, wave: number): 3 | 5 | 0 {
  if (kind === 'elliott') return pattern === 'diagonal' || pattern === 'expDiagonal' ? 0 : wave % 2 ? 5 : 3;
  if (kind === 'abc') return wave === 2 ? 3 : wave === 3 ? 5 : pattern === 'zigzag' ? 5 : 3;
  return 3;
}

/** 0–1: do the legs subdivide the way this pattern says (5-3-5-3-5, 5-3-5, 3-3-5 …) */
function structureFit(kind: WaveKind, pattern: string, idx: number[], b: Bar[], atr: number, running: boolean): number {
  const xs: number[] = [];
  const legs = running ? idx.length - 2 : idx.length - 1;
  for (let i = 1; i <= legs; i++) {
    const want = expectedSub(kind, pattern, i);
    const m = subwaves(b, idx[i - 1], idx[i], atr);
    if (m === 1) xs.push(0.55);
    else if (want === 5) xs.push(m >= 5 ? 1 : m === 3 ? 0.3 : 0.6);
    else if (want === 3) xs.push(m === 3 ? 1 : m >= 5 ? 0.65 : 0.6);
    else xs.push(m % 2 ? 0.85 : 0.6);
  }
  return xs.length ? avg(xs) : 0.55;
}

interface Cand extends WaveSuggestion {
  /** zigzag threshold steps it was found at (0 = smallest) */
  lvls: Set<number>;
  recent: boolean;
  /** quality parts, before robustness is known */
  base: number;
  a: WaveAnalysis;
  /** pieces of the quality, for tuning */
  parts: { fit: number; time: number; sub: number };
}

const keyOf = (c: SugCount) => `${c.kind}${c.variant ?? ''}:${c.points.map((p) => p.index).join(',')}`;
const dirOf = (c: SugCount) => (c.points[1].price > c.points[0].price ? 1 : -1);
const allPoints = (c: WaveSuggestion) => [...(c.parent?.points ?? []), ...(c.prior?.points ?? []), ...c.points].map((p) => p.index);

/** quality → words; the cut-offs are set so random walks rarely reach "high" (see suggest.test) */
export const confOf = (q: number): SugConf => (q >= 0.67 ? 'high' : q >= 0.56 ? 'mid' : 'low');
/** below this nothing on the chart really looks like an Elliott structure */
export const CLEAR_QUALITY = 0.56;

/**
 * Best wave counts in these bars, best first (at most `max`).
 * `later`: bars after these (off screen to the right, up to now) — a count that price has
 * already broken, in `b` or in `later`, is never suggested.
 */
/**
 * What one leg of a combination looks like inside: its three main swings, B against A —
 * short B = Zigzag, B near or past A = Flat. undefined = it doesn't show three swings.
 */
export function guessPart(b: Bar[], from: number, to: number): ComboPart | undefined {
  const seg = b.slice(from, to + 1);
  if (seg.length < 6) return undefined;
  const range = Math.abs(seg[seg.length - 1].close - seg[0].close) / seg[0].close;
  // swings of a quarter of the leg or more: the leg's own a-b-c, not the noise inside them
  for (const f of [0.25, 0.18, 0.12]) {
    const piv = zigzag(seg, Math.max(0.002, range * f));
    // the zigzag usually starts with the leg's own first bar; otherwise put the start in front
    const pts = piv.length && piv[0].index <= 1 ? piv.map((p) => p.price) : [seg[0].close, ...piv.map((p) => p.price)];
    if (pts.length === 4) {
      const A = Math.abs(pts[1] - pts[0]);
      const B = Math.abs(pts[2] - pts[1]);
      return B / A < 0.82 ? 'zigzag' : 'flat';
    }
  }
  return undefined;
}

export function suggestWaves(b: Bar[], max = 3, later: Bar[] = []): WaveSuggestion[] {
  if (b.length < 10) return [];
  const atr = b.reduce((s, x) => s + (x.high - x.low) / x.close, 0) / b.length;
  const all = later.length ? [...b, ...later] : b;
  const cands: Cand[] = [];
  const seen = new Map<string, Cand | null>();
  const LV = [3, 5, 8, 13, 21];

  LV.forEach((k, lvl) => {
    const piv = zigzag(b, Math.max(0.003, k * atr));
    const last = piv.length - 1;
    const tryWindow = (kind: WaveKind, end: number, n: number, diagonal = false) => {
      const start = end - n + 1;
      if (start < 0) return;
      const w = piv.slice(start, end + 1);
      const idx = w.map((p) => p.index);
      const prices = w.map((p) => p.price);
      const recent = end === last;
      const times = idx.map((i) => b[i].time);
      const a = analyzeWaves(kind, prices, { diagonal, times });
      if (a.issues.length) {
        // only wave 4 overlapping wave 1: a diagonal allows it
        if (kind === 'elliott' && !diagonal && a.canBeDiagonal) tryWindow(kind, end, n, true);
        return;
      }
      if (kind === 'triangle' && !TRI_OK.has(a.pattern)) return;
      // the newest leg may still be running: it can only grow, so it just must not be too long already
      const running = recent ? prices.length - 1 : -1;
      const range = RANGE[diagonal ? 'diagonal' : kind];
      for (const r of a.ratios) {
        const [lo, hi] = range?.[r.wave] ?? [0, Infinity];
        if (r.value > hi || (r.wave !== running && r.value < lo)) return;
      }
      const t = timeFit(kind, idx, recent);
      if (!t) return;
      const variant = diagonal ? ('diagonal' as const) : undefined;
      const key = keyOf({ kind, variant, points: idx.map((index) => ({ index, time: 0, price: 0 })) });
      // the same count at another zigzag size: one more sign that it is real
      if (seen.has(key)) return void seen.get(key)?.lvls.add(lvl);
      seen.set(key, null);
      const points = w.map((p) => ({ index: p.index, time: b[p.index].time, price: p.price }));
      if (waveBreak(kind, points, all, { diagonal })) return;
      const fit = waveFit(a.pattern, a.ratios) ?? 0.5;
      const sf = structureFit(kind, a.pattern, idx, b, atr, recent);
      const c = waveConfirm(kind, idx, b);
      // fuller counts say more
      // combinations are rarer than a plain A-B-C: a little less weight for the same picture
      const full = kind === 'elliott' ? [0, 0, 0, 0.55, 0.8, 0.92, 1][n] : kind === 'abc' ? [0, 0, 0, 0.75, 1][n] : kind === 'wxy' ? [0, 0, 0, 0, 0.9, 0, 0.94][n] : 1;
      const base = (0.36 * fit + 0.14 * t.fit + 0.3 * sf + 0.1 * c.bonus - 0.06 * a.notes.length) * full;
      const reasons: string[] = [];
      const doubts: string[] = [];
      if (fit >= 0.7) reasons.push('อัตราส่วนใกล้ Fibonacci ที่พบบ่อย');
      if (t.fit >= 0.7) reasons.push('ระยะเวลาแต่ละคลื่นสมส่วน');
      if (sf >= 0.8) reasons.push(`คลื่นย่อยตรงโครงสร้าง ${a.structure}`);
      reasons.push(...c.reasons);
      if (t.doubt) doubts.push(t.doubt);
      if (sf < 0.5) doubts.push(`คลื่นย่อยไม่ค่อยตรงโครงสร้าง ${a.structure}`);
      for (const x of a.notes) doubts.push(x.text);
      let combo: ComboPart[] | undefined;
      if (kind === 'wxy') {
        // W, Y (, Z) are the even legs: 0→1, 2→3, 4→5 (the last may still run)
        const g = [0, 2, 4].filter((i) => i + 1 < idx.length).map((i) => guessPart(b, idx[i], idx[i + 1]));
        if (g.every((x): x is ComboPart => !!x)) {
          combo = g;
          reasons.push(`ส่วนย่อยดูเป็น ${comboName(g)}`);
        } else doubts.push('บางส่วนแยกไม่ออกว่าเป็น Zigzag หรือ Flat — เลือกเองได้ในแถบล่าง');
      }
      const cand: Cand = { kind, variant, ...(combo ? { combo } : {}), points, open: recent || undefined, score: 0, quality: 0, conf: 'low', reasons, doubts, lvls: new Set([lvl]), recent, base, a, parts: { fit, time: t.fit, sub: sf } };
      seen.set(key, cand);
      cands.push(cand);
    };
    for (const n of [6, 5, 4]) tryWindow('elliott', last, n);
    // a finished impulse followed by a correction that is still unfolding
    for (let e = last - 1; e >= last - 3; e--) tryWindow('elliott', e, 6);
    for (const n of [4, 3]) tryWindow('abc', last, n);
    // a finished correction followed by a new move (as the step before it)
    for (let e = last - 1; e >= last - 2; e--) tryWindow('abc', e, 4);
    // 0-1-2: only worth showing as the other reading of 0-A-B
    tryWindow('elliott', last, 3);
    tryWindow('triangle', last, 6);
    tryWindow('triangle', last - 1, 6);
    // W-X-Y: double (0 W X Y) and triple (… X Z) combinations
    tryWindow('wxy', last, 4);
    tryWindow('wxy', last - 1, 4);
    tryWindow('wxy', last, 6);
  });

  // robust counts show up at several zigzag sizes; ones found at a single size are often chance
  const near = (x: Cand, y: Cand) =>
    x.kind === y.kind &&
    x.points.length === y.points.length &&
    x.points.every((p, i) => Math.abs(p.index - y.points[i].index) <= Math.max(2, (x.points.at(-1)!.index - x.points[0].index) * 0.03));
  // the more windows tried, the better the best one looks by chance alone: take some of that back
  const luck = 0.025 * Math.log(Math.max(1, cands.length / 15));
  for (const c of cands) {
    const lv = new Set(cands.filter((o) => near(c, o)).flatMap((o) => [...o.lvls]));
    const robust = clamp01((lv.size - 1) / 2);
    if (lv.size >= 3) c.reasons.push(`เห็นชัดหลายขนาด (${lv.size} ระดับ)`);
    c.quality = clamp01(c.base + 0.12 * robust - (lv.size === 1 ? 0.04 : 0) - luck);
    c.conf = confOf(c.quality);
    c.score = c.quality * 10 + (c.recent ? 0.6 : 0) + c.points.length * 0.05;
  }

  const out: WaveSuggestion[] = [];
  const strip = (c: Cand): WaveSuggestion => {
    const { lvls: _l, recent: _r, base: _b, a: _a, parts: _p, ...rest } = c;
    return rest;
  };
  const brief = (c: Cand): SugCount => ({ kind: c.kind, variant: c.variant, ...(c.combo ? { combo: c.combo } : {}), points: c.points });

  // 1-5 then A-B-C (or A-B-C then a new 1-5): one picture of both
  const finished = (c: Cand) => !c.recent && ((c.kind === 'elliott' && c.points.length === 6) || (c.kind === 'abc' && c.points.length === 4));
  for (const c of cands) {
    if (!c.recent || c.kind === 'triangle') continue;
    const before = cands
      .filter((p) => finished(p) && p.kind !== c.kind && p.points.at(-1)!.index === c.points[0].index && dirOf(p) !== dirOf(c))
      .sort((x, y) => y.quality - x.quality)[0];
    if (!before) continue;
    const q = clamp01(0.5 * c.quality + 0.5 * before.quality + 0.04);
    out.push({
      ...strip(c),
      prior: brief(before),
      quality: q,
      conf: confOf(q),
      score: q * 10 + 0.8 + c.points.length * 0.05,
      reasons: [`ต่อจาก ${before.kind === 'elliott' ? (before.variant ? 'Diagonal' : '1–5') : 'A–B–C'} ที่จบแล้ว`, ...c.reasons],
      doubts: [...c.doubts],
    });
  }

  // a big count whose last wave is still running, and the smaller count inside that wave
  const ptsKey = (c: SugCount) => c.points.map((x) => x.index).join();
  const best = new Map<string, number>();
  for (const c of cands) best.set(ptsKey(c), Math.max(best.get(ptsKey(c)) ?? -Infinity, c.score));
  const nested = new Set<string>();
  // the better reading of the same points (0-1-2-3 or 0-A-B-C) goes first: it is the one kept as the parent
  for (const p of [...cands].sort((x, y) => y.quality - x.quality)) {
    if (!p.recent || p.kind === 'triangle' || p.points.length < 3 || nested.has(ptsKey(p))) continue;
    const n = p.points.length;
    const from = p.points[n - 2];
    const end = p.points[n - 1];
    // which kind of count the running wave subdivides into: 1, 3, 5 and A, C are motive · B and every part of W-X-Y corrective
    const motive = p.kind === 'elliott' ? (n - 1) % 2 === 1 : p.kind === 'abc' ? n - 1 !== 2 : false;
    const legDir = end.price > from.price ? 1 : -1;
    const kids = cands.filter((c) => {
      const last = c.points.at(-1)!;
      return (
        // at a small zigzag size the latest wiggle may be its own pivot: ending at the big count's last pivot is enough
        (c.recent || Math.abs(last.index - end.index) <= 2) &&
        Math.min(...c.lvls) < Math.max(...p.lvls) &&
        Math.abs(c.points[0].index - from.index) <= 2 &&
        dirOf(c) === legDir &&
        // the small count ends where the big one does, or carries the running wave further
        (Math.abs(last.index - end.index) <= 2 || (last.index > end.index && legDir * (last.price - end.price) >= 0)) &&
        (motive ? c.kind === 'elliott' && c.points.length >= 4 : c.kind !== 'elliott' && c.points.length >= 3)
      );
    });
    const kid = kids.sort((x, y) => y.quality - x.quality)[0];
    if (!kid) continue;
    nested.add(ptsKey(p));
    const last = kid.points.at(-1)!;
    // the running wave has gone further than the big count's last pivot: move that pivot along
    const parent = brief(p);
    if (last.index > end.index) parent.points = [...p.points.slice(0, -1), last];
    const q = clamp01(0.6 * p.quality + 0.4 * kid.quality + 0.03);
    const other = cands.find((o) => o !== p && o.kind !== p.kind && o.kind !== 'triangle' && ptsKey(o) === ptsKey(p));
    out.push({
      ...strip(kid),
      parent,
      ...(other ? { parentAlt: other.kind, ...(other.combo ? { parentAltCombo: other.combo } : {}) } : {}),
      quality: q,
      conf: confOf(q),
      // a decent count inside the running wave says more than the big count alone: show it in its place
      score: kid.quality >= 0.42 ? Math.max(best.get(ptsKey(p))!, q * 10) + 0.3 : q * 10 + 0.7 + n * 0.05,
      reasons: [...p.reasons],
      doubts: [...p.doubts, ...kid.doubts.slice(0, 1)],
    });
  }
  out.push(...cands.map(strip));
  out.sort((x, y) => y.score - x.score);

  // one entry per picture: same points as another kind = "the other reading"; sharing 3+ points with a better one = drop
  const kept: WaveSuggestion[] = [];
  const e3: WaveSuggestion[] = [];
  for (const c of out) {
    const pts = allPoints(c);
    const same = kept.find((k) => !k.parent && !k.prior && !c.parent && !c.prior && k.kind !== c.kind && k.points.map((p) => p.index).join() === c.points.map((p) => p.index).join());
    if (same) {
      if (!same.alt && same.kind !== 'triangle' && c.kind !== 'triangle') {
        same.alt = c.kind;
        if (c.combo) same.altCombo = c.combo;
      }
      continue;
    }
    // 0-1-2 alone is too little to stand as its own count
    if (c.kind === 'elliott' && c.points.length === 3 && !c.parent) {
      e3.push(c);
      continue;
    }
    const set = new Set(pts);
    if (kept.some((k) => allPoints(k).filter((i) => set.has(i)).length >= 3)) continue;
    kept.push(c);
    if (kept.length >= max) break;
  }
  const ix = (c: WaveSuggestion) => c.points.map((p) => p.index).join();
  for (const k of kept) if (k.kind === 'abc' && !k.alt && !k.parent && !k.prior && e3.some((e) => ix(e) === ix(k))) k.alt = 'elliott';
  return kept;
}

export interface SugPart {
  /** main = the count picked; big = the larger count it sits in; prior = the finished count before it */
  role: 'main' | 'big' | 'prior';
  kind: WaveKind;
  variant?: 'diagonal';
  points: { time: number; price: number }[];
  /** nested counts are drawn one degree apart: the big one as 1 2 3 in rings, the small as (1) (2) (3), thinner */
  labels?: 'paren';
  noRing?: boolean;
  width?: 1;
  /** W-X-Y parts (Drawing.parts) */
  parts?: ComboPart[];
}

/** the drawings one suggestion turns into, bigger degree first */
export function suggestionParts(s: WaveSuggestion): SugPart[] {
  const pts = (c: SugCount) => c.points.map((p) => ({ time: p.time, price: p.price }));
  const out: SugPart[] = [];
  const combo = (c: SugCount) => (c.combo ? { parts: c.combo } : {});
  if (s.parent) out.push({ role: 'big', kind: s.parent.kind, variant: s.parent.variant, points: pts(s.parent), ...combo(s.parent) });
  if (s.prior) out.push({ role: 'prior', kind: s.prior.kind, variant: s.prior.variant, points: pts(s.prior), ...combo(s.prior) });
  out.push({
    role: 'main',
    kind: s.kind,
    variant: s.variant,
    points: pts(s),
    ...combo(s),
    ...(s.parent ? { labels: 'paren' as const, noRing: true, width: 1 as const } : {}),
  });
  return out;
}

const KIND_DONE: Record<WaveKind, string> = { elliott: '5 คลื่น', abc: 'A–B–C', triangle: 'A–E', wxy: 'W–X–Y' };

/** where the market is in this suggestion, in words */
export function whereNow(s: WaveSuggestion): { title: string; now: string } {
  const lab = (k: WaveKind, i: number) => WAVE_LABELS[k][i];
  const up = (c: SugCount) => c.points[1].price > c.points[0].price;
  const name = (c: SugCount) =>
    c.kind === 'elliott'
      ? `${c.variant === 'diagonal' ? 'Diagonal' : 'คลื่น 1–5'} ${up(c) ? 'ขาขึ้น' : 'ขาลง'}`
      : c.kind === 'triangle'
        ? 'Triangle (สามเหลี่ยม)'
        : c.kind === 'wxy'
          ? `คลื่นผสม W–X–Y ${up(c) ? 'ขึ้น' : 'ลง'}${c.combo ? ` (${comboName(c.combo)})` : ''}`
          : `ปรับฐาน A–B–C ${up(c) ? 'ขึ้น' : 'ลง'}`;
  const done = (c: SugCount) =>
    (c.kind === 'elliott' && c.points.length === 6) ||
    (c.kind === 'abc' && c.points.length === 4) ||
    (c.kind === 'triangle' && c.points.length === 6) ||
    (c.kind === 'wxy' && (c.points.length === 4 || c.points.length === 6));
  const nowIn = (c: SugCount & { open?: boolean }) => {
    const n = c.points.length;
    const lastL = lab(c.kind, n - 1);
    if (done(c)) {
      const then = c.kind === 'elliott' ? 'รอปรับฐาน A–B–C' : c.kind === 'triangle' ? 'รอพุ่งออกตามทิศเดิม' : 'รอกลับตัว';
      const all = c.kind === 'elliott' ? '5 คลื่น' : c.kind === 'triangle' ? 'A–E' : c.kind === 'wxy' ? (c.points.length === 6 ? 'W–X–Y–X–Z' : 'W–X–Y') : 'A–B–C';
      return c.open ? `คลื่น ${lastL} อาจจบแล้ว · ถ้าจบ ${then}` : `ครบ ${all} แล้ว · ${then}`;
    }
    // the last pivot is the newest extreme: that wave may still be running, or the next one has just begun
    return `อยู่ปลายคลื่น ${lastL} · ต่อไปคลื่น ${lab(c.kind, n)}`;
  };
  if (s.parent) {
    const pn = s.parent.points.length;
    // the small count is drawn one degree down: (1) (2) (3) / (A) (B) (C)
    const small = (i: number) => `(${lab(s.kind, i)})`;
    return {
      title: `${name(s.parent)} · อยู่ในคลื่น ${lab(s.parent.kind, pn - 1)}`,
      now: done(s) ? `คลื่น ${lab(s.parent.kind, pn - 1)} แบ่งย่อยครบ ${s.kind === 'elliott' ? '5 คลื่น' : KIND_DONE[s.kind]} แล้ว · ใกล้จบ` : `ย่อยลงไป: อยู่ปลายคลื่น ${small(s.points.length - 1)} · ต่อไป ${small(s.points.length)}`,
    };
  }
  if (s.prior) return { title: `${name(s.prior)} จบแล้ว → ${name(s)}`, now: nowIn(s) };
  return { title: name(s), now: nowIn(s) };
}
