// Elliott Wave counting helpers: rule checks, wave ratios and Fibonacci targets for the next wave.
// Pure functions on the prices of the placed points, in order (0, 1, 2, … or 0, A, B, C).

export type WaveKind = 'elliott' | 'abc';

export const WAVE_LABELS: Record<WaveKind, string[]> = {
  elliott: ['0', '1', '2', '3', '4', '5'],
  abc: ['0', 'A', 'B', 'C'],
};

/** How wave numbers are written on the chart: 1 2 3 / A B C · i ii iii / a b c · (1) (2) (3) / (A) (B) (C) */
export type WaveLabelStyle = 'num' | 'minor' | 'paren';
export const WAVE_LABEL_STYLES: [WaveLabelStyle, string, string][] = [
  ['num', '1 2 3', 'A B C'],
  ['minor', 'i ii iii', 'a b c'],
  ['paren', '(1) (2)', '(A) (B)'],
];
const ROMAN = ['0', 'i', 'ii', 'iii', 'iv', 'v'];

export function waveLabel(kind: WaveKind, i: number, style: WaveLabelStyle = 'num'): string {
  const base = WAVE_LABELS[kind][i];
  if (i === 0 || style === 'num') return base;
  if (style === 'paren') return `(${base})`;
  return kind === 'elliott' ? ROMAN[i] : base.toLowerCase();
}

/** fewest points that still make a useful count (enough to project the next wave) */
export const WAVE_MIN_POINTS: Record<WaveKind, number> = { elliott: 3, abc: 2 };

export interface WaveIssue {
  /** wave number: the leg that ends at point `wave` */
  wave: number;
  text: string;
}

export interface WaveRatio {
  wave: number;
  value: number;
  /** "ย่อ 0.618" for retracements, "1.618×" for extensions */
  text: string;
}

export interface WaveTarget {
  ratio: number;
  price: number;
  /** the most common level */
  strong: boolean;
}

export type WavePattern = 'impulse' | 'diagonal' | 'zigzag' | 'flat' | 'expanded';

export const PATTERN_TH: Record<WavePattern, string> = {
  impulse: 'คลื่นขับเคลื่อน',
  diagonal: 'Diagonal (ลิ่ม)',
  zigzag: 'Zigzag',
  flat: 'Flat',
  expanded: 'Expanded Flat',
};

export interface WaveAnalysis {
  /** 1 = the count starts upward, -1 = downward */
  dir: 1 | -1;
  pattern: WavePattern;
  /** hard rules broken */
  issues: WaveIssue[];
  /** guidelines not met: legal, but less likely */
  notes: WaveIssue[];
  /** how well the count fits the usual proportions */
  confidence: 'low' | 'mid' | 'high';
  /** an impulse whose only problem is wave 4 overlapping wave 1: a diagonal would allow it */
  canBeDiagonal: boolean;
  ratios: WaveRatio[];
  /** label of the wave being projected, null when there is nothing to project */
  next: string | null;
  targets: WaveTarget[];
  /** where a second, independent way of projecting lands on one of the targets */
  zone: { lo: number; hi: number; why: string } | null;
  /** price that, if crossed, breaks the count */
  invalid: number | null;
  /** which way crossing `invalid` breaks it: 1 = going above, -1 = going below */
  invalidSide: 1 | -1;
}

export interface WaveOptions {
  /** the user marked this 1-5 as a leading / ending diagonal */
  diagonal?: boolean;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function project(from: number, dir: number, len: number, ratios: number[], strong: number): WaveTarget[] {
  return ratios.map((ratio) => ({
    ratio,
    price: from + dir * len * ratio,
    strong: ratio === strong,
  }));
}

/** ratios seen most often, per pattern and wave (index = wave number) */
const TYPICAL: Record<WavePattern, Record<number, number[]>> = {
  impulse: { 2: [0.5, 0.618], 3: [1.618], 4: [0.382], 5: [1, 0.618] },
  diagonal: { 2: [0.618, 0.786], 3: [0.786, 1.236], 4: [0.618, 0.786], 5: [0.618, 1] },
  zigzag: { 2: [0.5, 0.618], 3: [1, 1.618] },
  flat: { 2: [1], 3: [1] },
  expanded: { 2: [1.236], 3: [1.618] },
};

/** 0–1: how close each ratio sits to its usual values (1 = right on one) */
export function waveFit(pattern: WavePattern, ratios: WaveRatio[]): number | null {
  const xs = ratios.map((r) => {
    const t = TYPICAL[pattern][r.wave];
    if (!t) return null;
    const near = Math.min(...t.map((v) => Math.abs(r.value - v) / v));
    return Math.max(0, 1 - near * 2);
  });
  const ok = xs.filter((x): x is number => x != null);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
}

export function analyzeWaves(kind: WaveKind, p: number[], opts: WaveOptions = {}): WaveAnalysis {
  const dir: 1 | -1 = p.length > 1 && p[1] < p[0] ? -1 : 1;
  const L = (i: number) => Math.abs(p[i] - p[i - 1]);
  const n = p.length;
  const label = (i: number) => WAVE_LABELS[kind][i];
  const issues: WaveIssue[] = [];
  const notes: WaveIssue[] = [];
  const ratios: WaveRatio[] = [];
  const diagonal = kind === 'elliott' && !!opts.diagonal;

  // legs alternate: odd legs go with the trend, even legs against it
  for (let i = 1; i < n; i++) {
    const want = i % 2 ? dir : -dir;
    if (Math.sign(p[i] - p[i - 1]) !== want) issues.push({ wave: i, text: `คลื่น ${label(i)} วิ่งผิดทิศ` });
  }
  const wrongWay = new Set(issues.map((x) => x.wave));
  const flag = (wave: number, text: string) => {
    if (!wrongWay.has(wave)) issues.push({ wave, text });
  };
  const note = (wave: number, text: string) => {
    if (!wrongWay.has(wave)) notes.push({ wave, text });
  };
  const rt = (wave: number, of: number) => (n > wave && L(of) ? L(wave) / L(of) : null);

  const retrace = (wave: number, of: number) => {
    if (n > wave && L(of))
      ratios.push({
        wave,
        value: r3(L(wave) / L(of)),
        text: `ย่อ ${(L(wave) / L(of)).toFixed(3)}`,
      });
  };
  const extend = (wave: number, of: number) => {
    if (n > wave && L(of))
      ratios.push({
        wave,
        value: r3(L(wave) / L(of)),
        text: `${(L(wave) / L(of)).toFixed(3)}×`,
      });
  };

  let pattern: WavePattern;
  let next: string | null = null;
  let targets: WaveTarget[] = [];
  let invalid: number | null = null;
  // the side that breaks the count: most levels break when price goes back against the trend
  let invalidSide: 1 | -1 = dir === 1 ? -1 : 1;
  // a second way of projecting the next wave, to find where two methods agree
  const extras: { price: number; why: string }[] = [];
  let canBeDiagonal = false;

  if (kind === 'elliott') {
    pattern = diagonal ? 'diagonal' : 'impulse';
    // the hard rules
    if (n > 2 && dir * (p[2] - p[0]) <= 0) flag(2, 'คลื่น 2 ย่อเลยจุดเริ่มคลื่น 1');
    if (n > 4 && !diagonal && dir * (p[4] - p[1]) <= 0) flag(4, 'คลื่น 4 ทับโซนคลื่น 1');
    if (n > 4 && diagonal && dir * (p[4] - p[2]) <= 0) flag(4, 'คลื่น 4 ของ Diagonal ลงเลยปลายคลื่น 2');
    if (n > 5 && L(3) < L(1) && L(3) < L(5)) flag(3, 'คลื่น 3 สั้นที่สุด ซึ่งผิดกฎ');
    canBeDiagonal = !diagonal && issues.length === 1 && issues[0].wave === 4 && dir * (p[4] - p[2]) > 0;

    // guidelines
    const r2 = rt(2, 1);
    const r4 = rt(4, 3);
    if (!diagonal) {
      if (r2 != null && r2 < 0.236) note(2, 'คลื่น 2 ย่อตื้นมาก (ปกติ 0.5–0.618)');
      if (r4 != null && r4 > 0.618) note(4, 'คลื่น 4 ย่อลึกกว่าปกติ (ปกติ 0.236–0.5)');
      if (r2 != null && r4 != null && Math.abs(r2 - r4) < 0.15)
        note(4, 'คลื่น 2 กับ 4 ย่อพอๆ กัน — ปกติจะต่างกัน (alternation: ตัวหนึ่งลึก อีกตัวตื้น)');
      if (n > 3 && L(3) < L(1)) note(3, 'คลื่น 3 สั้นกว่าคลื่น 1 — ปกติคลื่น 3 ยาวที่สุด');
    }
    if (n > 5 && dir * (p[5] - p[3]) <= 0) note(5, 'คลื่น 5 ไม่ผ่านปลายคลื่น 3 (truncation) — พบไม่บ่อย');

    retrace(2, 1);
    extend(3, 1);
    retrace(4, 3);
    extend(5, 1);
    if (n === 3) {
      next = '3';
      targets = diagonal ? project(p[2], dir, L(1), [0.618, 0.786, 1], 0.786) : project(p[2], dir, L(1), [1, 1.618, 2.618], 1.618);
      invalid = p[0];
    } else if (n === 4) {
      next = '4';
      if (diagonal) {
        targets = project(p[3], -dir, L(3), [0.5, 0.618, 0.786], 0.618);
        invalid = p[2];
      } else {
        // alternation: after a deep wave 2, wave 4 tends to be shallow, and the other way round
        const strong = r2 != null && r2 >= 0.5 ? 0.382 : 0.5;
        targets = project(p[3], -dir, L(3), [0.236, 0.382, 0.5], strong);
        invalid = p[1];
      }
    } else if (n === 5) {
      next = '5';
      targets = project(p[4], dir, L(1), [0.618, 1, 1.618], 1);
      extras.push({ price: p[4] + dir * 0.618 * Math.abs(p[3] - p[0]), why: '0.618 × ช่วง 0→3' });
      invalid = p[4];
    } else if (n === 6) {
      next = 'A';
      targets = project(p[5], -dir, Math.abs(p[5] - p[0]), [0.382, 0.5, 0.618], 0.5);
      extras.push({ price: p[4], why: 'ปลายคลื่น 4' });
    }
  } else {
    // B relative to A tells the kind of correction
    const rB = rt(2, 1);
    pattern = rB == null || rB < 0.9 ? 'zigzag' : rB <= 1.05 ? 'flat' : 'expanded';
    if (rB != null && rB > 1.382 && !wrongWay.has(2)) flag(2, 'B ยาวเกิน 138% ของ A — ไม่ใช่ A–B–C');
    const rC = rt(3, 1);
    if (rC != null && pattern === 'zigzag' && rC < 0.618) note(3, 'C สั้นกว่าปกติ (มักยาว 0.618–1.618 เท่าของ A)');
    if (rC != null && pattern !== 'zigzag' && rC < 0.9) note(3, 'C ของ Flat มักยาวอย่างน้อยเท่า A');
    retrace(2, 1);
    extend(3, 1);
    if (n === 2) {
      next = 'B';
      targets = project(p[1], -dir, L(1), [0.382, 0.5, 0.618], 0.5);
      // B going beyond 138% of A: neither zigzag nor flat
      invalid = p[1] - dir * 1.382 * L(1);
    } else if (n === 3) {
      next = 'C';
      targets =
        pattern === 'zigzag'
          ? project(p[2], dir, L(1), [0.618, 1, 1.618], 1)
          : pattern === 'flat'
            ? project(p[2], dir, L(1), [1, 1.272, 1.618], 1)
            : project(p[2], dir, L(1), [1.272, 1.618, 2.618], 1.618);
      if (pattern !== 'zigzag') extras.push({ price: p[1], why: 'ปลาย A' });
      // price going back past B means B wasn't finished
      invalid = p[2];
    } else if (n === 4) {
      // a finished correction: the next move turns back, retracing the whole 0→C
      next = 'กลับตัว';
      targets = project(p[3], -dir, Math.abs(p[3] - p[0]), [0.382, 0.618, 1], 0.618);
      extras.push({ price: p[2], why: 'ปลาย B' });
      // price going on past C means C isn't finished yet
      invalid = p[3];
      invalidSide = dir;
    }
  }

  // where two methods agree: the target closest to another way of projecting, within 8% of the move
  let zone: WaveAnalysis['zone'] = null;
  const strongT = targets.find((t) => t.strong);
  if (strongT && extras.length) {
    const tol = 0.08 * Math.abs(strongT.price - p[n - 1]);
    let best = Infinity;
    for (const e of extras)
      for (const t of targets) {
        const d = Math.abs(e.price - t.price);
        if (d <= tol && d < best) {
          best = d;
          zone = { lo: Math.min(e.price, t.price), hi: Math.max(e.price, t.price), why: `เป้า ${t.ratio} ตรงกับ${e.why}` };
        }
      }
  }

  issues.sort((a, b) => a.wave - b.wave);
  notes.sort((a, b) => a.wave - b.wave);
  const f = waveFit(pattern, ratios);
  const score = f == null ? 0.5 : f - notes.length * 0.2;
  const confidence = issues.length ? 'low' : score >= 0.55 ? 'high' : score >= 0.3 ? 'mid' : 'low';
  return { dir, pattern, issues, notes, confidence, canBeDiagonal, ratios, next, targets, zone, invalid, invalidSide };
}

/**
 * Elliott trend channel lines for the count so far, as pairs of points (extend them to the right):
 * after 2: 0–2 and a parallel through 1 (where 3 may end) · after 3: 1–3 and a parallel through 2 (support for 4)
 * after 4 or 5: 2–4 and a parallel through 3 (where 5 may end) · diagonal: the converging 1–3 and 2–4
 * A-B-C: 0–B and a parallel through A (where C may end).
 */
export function waveChannel(
  kind: WaveKind,
  pts: { time: number; price: number }[],
  diagonal = false,
): [{ time: number; price: number }, { time: number; price: number }][] | null {
  const n = pts.length;
  const par = (a: number, b: number, c: number) => {
    const A = pts[a];
    const B = pts[b];
    const C = pts[c];
    return [
      [A, B],
      [C, { time: C.time + (B.time - A.time), price: C.price + (B.price - A.price) }],
    ] as [{ time: number; price: number }, { time: number; price: number }][];
  };
  if (kind === 'abc') return n >= 3 ? par(0, 2, 1) : null;
  if (diagonal && n >= 5) return [
    [pts[1], pts[3]],
    [pts[2], pts[4]],
  ];
  if (n === 3) return par(0, 2, 1);
  if (n === 4) return par(1, 3, 2);
  if (n >= 5) return par(2, 4, 3);
  return null;
}

export interface WaveBreak {
  /** the level that was crossed */
  level: number;
  /** time of the first bar after the last point that crossed it */
  time: number;
  /** furthest price reached past the last point, counter to the count (where the move went) */
  extreme: { time: number; price: number };
}

/**
 * Has price, after the last placed point, already crossed the level that breaks the count?
 * Uses wicks (the low when breaking means going below, the high when above), as the rules do.
 */
export function waveBreak(
  kind: WaveKind,
  points: { time: number; price: number }[],
  bars: { time: number; high: number; low: number }[],
  opts: WaveOptions = {},
): WaveBreak | null {
  const w = analyzeWaves(
    kind,
    points.map((p) => p.price),
    opts,
  );
  if (w.invalid == null || !points.length) return null;
  const after = points[points.length - 1].time;
  let time: number | null = null;
  let extreme: { time: number; price: number } | null = null;
  for (const b of bars) {
    if (b.time <= after) continue;
    const side = w.invalidSide;
    const p = side > 0 ? b.high : b.low;
    if (time == null && side * (p - w.invalid) > 0) time = b.time;
    if (!extreme || side * (p - extreme.price) > 0) extreme = { time: b.time, price: p };
  }
  return time == null || !extreme ? null : { level: w.invalid, time, extreme };
}
