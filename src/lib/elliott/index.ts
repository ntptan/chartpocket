// Elliott Wave counting helpers: rule checks, wave ratios and Fibonacci targets for the next wave.
// Pure functions on the prices of the placed points, in order (0, 1, 2, … or 0, A, B, C).

export type WaveKind = 'elliott' | 'abc' | 'triangle' | 'wxy';
export const WAVE_KINDS: WaveKind[] = ['elliott', 'abc', 'triangle', 'wxy'];
export const isWaveType = (t: string): t is WaveKind => (WAVE_KINDS as string[]).includes(t);
/** corrective counts (A-B-C, triangle, W-X-Y) share the corrective colour and letter labels */
export const isCorrective = (k: WaveKind) => k !== 'elliott';

export const WAVE_LABELS: Record<WaveKind, string[]> = {
  elliott: ['0', '1', '2', '3', '4', '5'],
  abc: ['0', 'A', 'B', 'C'],
  triangle: ['0', 'A', 'B', 'C', 'D', 'E'],
  wxy: ['0', 'W', 'X', 'Y', 'X', 'Z'],
};

/** short name of a count, used on the chart and in lists */
export const KIND_TAG: Record<WaveKind, string> = { elliott: '1–5', abc: 'A–B–C', triangle: 'Triangle', wxy: 'W–X–Y' };

/**
 * How wave labels are written. Motive / corrective:
 * num 1 / A · paren (1) / (A) · minor i / a · mparen (i) / (a) · roman I / a · rparen (I) / (a)
 */
export type WaveLabelStyle = 'num' | 'paren' | 'minor' | 'mparen' | 'roman' | 'rparen';
export const WAVE_LABEL_STYLES: [WaveLabelStyle, string, string][] = [
  ['num', '1 2 3', 'A B C'],
  ['paren', '(1) (2)', '(A) (B)'],
  ['minor', 'i ii iii', 'a b c'],
  ['mparen', '(i) (ii)', '(a) (b)'],
  ['roman', 'I II III', 'a b c'],
  ['rparen', '(I) (II)', '(a) (b)'],
];
const ROMAN = ['0', 'i', 'ii', 'iii', 'iv', 'v'];

export function waveLabel(kind: WaveKind, i: number, style: WaveLabelStyle = 'num'): string {
  const base = WAVE_LABELS[kind][i];
  if (i === 0 || style === 'num') return base;
  if (style === 'paren') return `(${base})`;
  const motive = kind === 'elliott';
  const lower = motive ? ROMAN[i] : base.toLowerCase();
  const txt = style === 'roman' || style === 'rparen' ? (motive ? lower.toUpperCase() : lower) : lower;
  return style === 'mparen' || style === 'rparen' ? `(${txt})` : txt;
}

/**
 * The nine wave degrees, largest first, as the usual label + ring notation
 * (ring = the label is drawn in a circle).
 */
export const DEGREES: { en: string; th: string; labels: WaveLabelStyle; ring: boolean }[] = [
  { en: 'Grand Supercycle', th: 'หลายศตวรรษ', labels: 'roman', ring: true },
  { en: 'Supercycle', th: 'หลายสิบปี', labels: 'rparen', ring: false },
  { en: 'Cycle', th: 'หลายปี', labels: 'roman', ring: false },
  { en: 'Primary', th: 'หลายเดือน–ปี', labels: 'num', ring: true },
  { en: 'Intermediate', th: 'หลายสัปดาห์–เดือน', labels: 'paren', ring: false },
  { en: 'Minor', th: 'หลายสัปดาห์', labels: 'num', ring: false },
  { en: 'Minute', th: 'หลายวัน', labels: 'minor', ring: true },
  { en: 'Minuette', th: 'หลายชั่วโมง', labels: 'mparen', ring: false },
  { en: 'Subminuette', th: 'หลายนาที', labels: 'minor', ring: false },
];

/** index into DEGREES for a drawing's label look, -1 when it matches none */
export function degreeOf(labels: WaveLabelStyle | undefined, noRing: boolean | undefined): number {
  const l = labels ?? 'num';
  return DEGREES.findIndex((d) => d.labels === l && d.ring === !noRing);
}

/** the wave a finished correction ends with ("not finished if passed"), or null while the count is still open */
export function endWave(kind: WaveKind, n: number): string | null {
  if ((kind === 'abc' && n === 4) || (kind === 'wxy' && (n === 4 || n === 6))) return WAVE_LABELS[kind][n - 1];
  return null;
}

/** analysis options stored on a drawing: diagonal + its role, W-X-Y parts, point times */
export function drawingWaveOpts(d: {
  type: string;
  variant?: 'diagonal';
  role?: 'leading' | 'ending';
  parts?: ComboPart[];
  points: { time: number }[];
}): WaveOptions {
  const diagonal = d.type === 'elliott' && d.variant === 'diagonal';
  return { diagonal, role: diagonal ? d.role : undefined, parts: d.parts, times: d.points.map((p) => p.time) };
}

/** fewest points that still make a useful count (enough to project the next wave) */
export const WAVE_MIN_POINTS: Record<WaveKind, number> = { elliott: 3, abc: 2, triangle: 4, wxy: 3 };

/** what each part of a combination (W, Y, Z) is made of: the user picks it, pivots alone can't tell */
export type ComboPart = 'zigzag' | 'flat' | 'triangle';
export const COMBO_TH: Record<ComboPart, string> = { zigzag: 'Zigzag', flat: 'Flat', triangle: 'Triangle' };
export const comboName = (parts: ComboPart[]) => parts.map((x) => COMBO_TH[x]).join(' + ');
/** a triangle can only be the last part of a combination */
export function comboIssue(parts: ComboPart[]): string | null {
  const i = parts.indexOf('triangle');
  return i >= 0 && i < parts.length - 1 ? 'Triangle อยู่ได้เฉพาะส่วนสุดท้ายของคลื่นผสม' : null;
}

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

export type WavePattern =
  | 'impulse'
  | 'diagonal'
  | 'expDiagonal'
  | 'zigzag'
  | 'flat'
  | 'expanded'
  | 'running'
  | 'triangle'
  | 'barrier'
  | 'expTriangle'
  | 'runTriangle'
  | 'doubleZigzag'
  | 'doubleThree'
  | 'tripleZigzag'
  | 'tripleThree';

export const PATTERN_TH: Record<WavePattern, string> = {
  impulse: 'คลื่นขับเคลื่อน',
  diagonal: 'Diagonal (ลิ่ม)',
  expDiagonal: 'Diagonal ขยาย',
  zigzag: 'Zigzag',
  flat: 'Flat',
  expanded: 'Expanded Flat',
  running: 'Running Flat',
  triangle: 'Triangle บีบ',
  barrier: 'Barrier Triangle',
  expTriangle: 'Triangle ขยาย',
  runTriangle: 'Running Triangle',
  doubleZigzag: 'Double Zigzag',
  doubleThree: 'Double Three',
  tripleZigzag: 'Triple Zigzag',
  tripleThree: 'Triple Three',
};

/** how each wave of the pattern subdivides (motive = 5, corrective = 3) */
const STRUCTURE: Record<WavePattern, string> = {
  impulse: '5-3-5-3-5',
  diagonal: '3-3-3-3-3',
  expDiagonal: '3-3-3-3-3',
  zigzag: '5-3-5',
  flat: '3-3-5',
  expanded: '3-3-5',
  running: '3-3-5',
  triangle: '3-3-3-3-3',
  barrier: '3-3-3-3-3',
  expTriangle: '3-3-3-3-3',
  runTriangle: '3-3-3-3-3',
  doubleZigzag: '3-3-3 (W-X-Y)',
  doubleThree: '3-3-3 (W-X-Y)',
  tripleZigzag: '3-3-3-3-3 (W-X-Y-X-Z)',
  tripleThree: '3-3-3-3-3 (W-X-Y-X-Z)',
};

export interface TimeTarget {
  ratio: number;
  time: number;
  strong: boolean;
}

export interface WaveAnalysis {
  /** 1 = the count starts upward, -1 = downward */
  dir: 1 | -1;
  pattern: WavePattern;
  /** how the waves subdivide, e.g. 5-3-5 */
  structure: string;
  /** hard rules broken */
  issues: WaveIssue[];
  /** guidelines not met: legal, but less likely */
  notes: WaveIssue[];
  /** what fits: extension, alternation, equality, time ratios (shown as plain information) */
  facts: string[];
  /** how well the count fits the usual proportions */
  confidence: 'low' | 'mid' | 'high';
  /** an impulse whose only problem is wave 4 overlapping wave 1: a diagonal would allow it */
  canBeDiagonal: boolean;
  /** impulse: the extended wave, when one is clearly longer than the other two */
  extended: 1 | 3 | 5 | null;
  /** impulse: wave 5 ended short of wave 3 */
  truncated: boolean;
  /** impulse with wave 3 shorter than 1: wave 5 must stay inside this price, or wave 3 becomes the shortest */
  cap: number | null;
  ratios: WaveRatio[];
  /** label of the wave being projected, null when there is nothing to project */
  next: string | null;
  targets: WaveTarget[];
  /** when the next wave may end, from Fibonacci ratios of an earlier leg's duration (needs opts.times) */
  timeTargets: TimeTarget[];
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
  /** time of each point (any unit), for Fibonacci time relationships */
  times?: number[];
  /** diagonal: where it sits — leading (wave 1 / A) or ending (wave 5 / C); unknown when missing */
  role?: 'leading' | 'ending';
  /** W-X-Y: what each part is made of (only for the name) */
  parts?: ComboPart[];
}

const PATTERN_EN: Record<WavePattern, string> = {
  impulse: 'Impulse',
  diagonal: 'Contracting Diagonal',
  expDiagonal: 'Expanding Diagonal',
  zigzag: 'Zigzag',
  flat: 'Regular Flat',
  expanded: 'Expanded Flat',
  running: 'Running Flat',
  triangle: 'Contracting Triangle',
  barrier: 'Barrier Triangle',
  expTriangle: 'Expanding Triangle',
  runTriangle: 'Running Triangle',
  doubleZigzag: 'Double Zigzag',
  doubleThree: 'Double Three',
  tripleZigzag: 'Triple Zigzag',
  tripleThree: 'Triple Three',
};

/**
 * The name of what is being counted, in the usual English terms:
 * "Impulse · Wave 5 Extension", "Leading Diagonal (Contracting)", "Running Flat", "Double Three (Zigzag + Flat)".
 */
export function waveName(kind: WaveKind, w: WaveAnalysis, opts: WaveOptions = {}): string {
  if (w.pattern === 'diagonal' || w.pattern === 'expDiagonal') {
    const shape = w.pattern === 'diagonal' ? 'Contracting' : 'Expanding';
    return opts.role ? `${opts.role === 'leading' ? 'Leading' : 'Ending'} Diagonal (${shape})` : PATTERN_EN[w.pattern];
  }
  if (w.pattern === 'impulse') {
    if (w.truncated) return 'Impulse · Truncated 5th';
    return w.extended ? `Impulse · Wave ${w.extended} Extension` : 'Impulse';
  }
  if (kind === 'wxy' && opts.parts?.length) return `${PATTERN_EN[w.pattern]} (${comboName(opts.parts)})`;
  return PATTERN_EN[w.pattern];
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
const TRI = { 2: [0.618, 0.786], 3: [0.618, 0.786], 4: [0.618, 0.786], 5: [0.618, 0.786] };
const TYPICAL: Record<WavePattern, Record<number, number[]>> = {
  impulse: { 2: [0.5, 0.618], 3: [1.618], 4: [0.382], 5: [1, 0.618] },
  diagonal: { 2: [0.618, 0.786], 3: [0.786, 1.236], 4: [0.618, 0.786], 5: [0.618, 1] },
  expDiagonal: { 2: [0.618, 0.786], 3: [1.236, 1.618], 4: [0.618, 0.786], 5: [1.618, 2.618] },
  zigzag: { 2: [0.5, 0.618], 3: [1, 1.618] },
  flat: { 2: [1], 3: [1] },
  expanded: { 2: [1.236], 3: [1.618] },
  running: { 2: [1.236], 3: [0.618, 0.786] },
  triangle: TRI,
  barrier: TRI,
  expTriangle: { 2: [1.236, 1.618], 3: [1.236, 1.618], 4: [1.236, 1.618], 5: [1.236, 1.618] },
  runTriangle: { 2: [1.236, 1.382], 3: [0.618, 0.786], 4: [0.618, 0.786], 5: [0.618, 0.786] },
  doubleZigzag: { 2: [0.5, 0.618], 3: [1, 1.618], 4: [0.5, 0.618], 5: [1] },
  doubleThree: { 2: [0.786, 1], 3: [1], 4: [0.786, 1], 5: [1] },
  tripleZigzag: { 2: [0.5, 0.618], 3: [1, 1.618], 4: [0.5, 0.618], 5: [1] },
  tripleThree: { 2: [0.786, 1], 3: [1], 4: [0.786, 1], 5: [1] },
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

const FIB_T = [0.382, 0.618, 1, 1.618, 2.618];

export function analyzeWaves(kind: WaveKind, p: number[], opts: WaveOptions = {}): WaveAnalysis {
  const dir: 1 | -1 = p.length > 1 && p[1] < p[0] ? -1 : 1;
  const L = (i: number) => Math.abs(p[i] - p[i - 1]);
  const n = p.length;
  const label = (i: number) => WAVE_LABELS[kind][i];
  const issues: WaveIssue[] = [];
  const notes: WaveIssue[] = [];
  const facts: string[] = [];
  const ratios: WaveRatio[] = [];
  const diagonal = kind === 'elliott' && !!opts.diagonal;

  // legs alternate: odd legs go with the first leg, even legs against it
  for (let i = 1; i < n; i++) {
    const want = i % 2 ? dir : -dir;
    if (Math.sign(p[i] - p[i - 1]) !== want) issues.push({ wave: i, text: `คลื่น ${label(i)} วิ่งผิดทิศ` });
  }
  const wrongWay = new Set(issues.map((x) => x.wave));
  const flag = (wave: number, text: string) => {
    if (!wrongWay.has(wave) && !issues.some((x) => x.wave === wave)) issues.push({ wave, text });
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
  let extended: WaveAnalysis['extended'] = null;
  let truncated = false;
  let cap: number | null = null;
  // the earlier leg whose duration the next wave is timed against
  let timeRef: number | null = null;
  // pairs [wave, reference wave] whose durations are compared
  let timePairs: [number, number][] = [];

  if (kind === 'elliott') {
    // a diagonal whose waves keep getting longer is expanding; otherwise it is read as the usual contracting one
    const expanding = diagonal && n > 3 && L(3) > L(1) && (n < 6 || L(5) > L(3));
    pattern = diagonal ? (expanding ? 'expDiagonal' : 'diagonal') : 'impulse';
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
      if (r2 != null && r2 > 0.786 && dir * (p[2] - p[0]) > 0) note(2, 'คลื่น 2 ย่อลึกมาก (เกิน 0.786) — ยังไม่ผิดกฎ แต่ใกล้จุดเริ่มแล้ว');
      if (r4 != null && r4 > 0.618) note(4, 'คลื่น 4 ย่อลึกกว่าปกติ (ปกติ 0.236–0.5)');
      if (r2 != null && r4 != null && Math.abs(r2 - r4) < 0.15)
        note(4, 'คลื่น 2 กับ 4 ย่อพอๆ กัน — ปกติจะต่างกัน (alternation: ตัวหนึ่งลึก อีกตัวตื้น)');
      if (r2 != null && r4 != null && Math.abs(r2 - r4) >= 0.15 && !wrongWay.has(4))
        facts.push(`Alternation: คลื่น 2 ย่อ${r2 > r4 ? 'ลึก' : 'ตื้น'} (${r2.toFixed(2)}) · คลื่น 4 ย่อ${r4 > r2 ? 'ลึก' : 'ตื้น'} (${r4.toFixed(2)})`);
      if (n > 3 && L(3) < L(1)) note(3, 'คลื่น 3 สั้นกว่าคลื่น 1 — ปกติคลื่น 3 ยาวที่สุด');
    } else {
      if (n > 4 && dir * (p[4] - p[1]) > 0) note(4, 'คลื่น 4 ไม่ทับคลื่น 1 — Diagonal มักทับ อาจเป็น Impulse ธรรมดา');
      if (n > 4 && !expanding && L(3) < L(1) && L(4) >= L(2)) note(4, 'Diagonal บีบ: คลื่น 4 มักสั้นกว่าคลื่น 2');
      if (n > 5 && !expanding && L(3) < L(1) && L(5) >= L(3)) note(5, 'Diagonal บีบ: คลื่น 5 มักสั้นกว่าคลื่น 3');
      if (n > 5 && !expanding && L(3) >= L(1)) note(5, 'ความยาวคลื่นไม่บีบหรือขยายสม่ำเสมอ — ลิ่มมักชัดกว่านี้');
    }
    if (n > 5 && dir * (p[5] - p[3]) <= 0) {
      truncated = true;
      note(5, 'คลื่น 5 ไม่ผ่านปลายคลื่น 3 (truncated / failed fifth) — แรงหมด มักกลับตัวแรง');
    }

    // extensions: one of 1, 3, 5 clearly longer than the other two
    if (n > 5 && !diagonal) {
      const lens: [1 | 3 | 5, number][] = [
        [1, L(1)],
        [3, L(3)],
        [5, L(5)],
      ];
      lens.sort((a, b) => b[1] - a[1]);
      if (lens[1][1] > 0 && lens[0][1] >= 1.618 * lens[1][1]) {
        extended = lens[0][0];
        facts.push(`คลื่น ${extended} ยืด (extension) — ยาว ${(lens[0][1] / lens[1][1]).toFixed(2)} เท่าของคลื่นที่ยาวรองลงมา`);
      }
      if (lens[0][0] !== 3 && lens[1][0] !== 3) {
        // wave 3 is the shortest of the motive waves, already flagged; nothing to add
      } else if (!extended && Math.abs(L(5) - L(1)) / Math.max(L(1), L(5)) < 0.1) {
        facts.push('คลื่น 1 กับ 5 ยาวพอๆ กัน (wave equality)');
      }
    }
    if (n === 5 && !diagonal) {
      if (L(3) >= 1.618 * L(1)) {
        extended = 3;
        facts.push('คลื่น 3 ยืด → คลื่น 5 มักยาวเท่าคลื่น 1 (wave equality)');
      } else if (L(3) < L(1)) {
        cap = p[4] + dir * L(3);
        facts.push('คลื่น 3 สั้นกว่าคลื่น 1 → คลื่น 5 ต้องสั้นกว่าคลื่น 3 ไม่งั้นคลื่น 3 จะสั้นที่สุด');
      } else {
        facts.push('คลื่น 3 ไม่ได้ยืดมาก → คลื่น 5 อาจเป็นคลื่นยืด (ถึง 1.618 เท่าคลื่น 1)');
      }
    }

    retrace(2, 1);
    extend(3, 1);
    retrace(4, 3);
    extend(5, 1);
    timePairs = [
      [2, 1],
      [3, 1],
      [4, 2],
      [5, 1],
    ];
    if (n === 3) {
      next = '3';
      targets = diagonal ? project(p[2], dir, L(1), [0.618, 0.786, 1], 0.786) : project(p[2], dir, L(1), [1, 1.618, 2.618], 1.618);
      invalid = p[0];
      timeRef = 1;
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
      timeRef = 2;
    } else if (n === 5) {
      next = '5';
      targets = project(p[4], dir, L(1), [0.618, 1, 1.618], 1);
      extras.push({ price: p[4] + dir * 0.618 * Math.abs(p[3] - p[0]), why: '0.618 × ช่วง 0→3' });
      invalid = p[4];
      timeRef = 1;
    } else if (n === 6) {
      if (diagonal && opts.role === 'leading') {
        // a leading diagonal is wave 1 (or A) of a new move: wave 2 retraces deep, but not past its start
        next = '2';
        targets = project(p[5], -dir, Math.abs(p[5] - p[0]), [0.5, 0.618, 0.786], 0.618);
        invalid = p[0];
        facts.push('Leading Diagonal = คลื่น 1 (หรือ A) ของเทรนด์ใหม่ → คลื่น 2 มักย่อลึก 0.618–0.786 แต่ห้ามเลยจุดเริ่มลิ่ม');
      } else if (diagonal) {
        // an ending diagonal is usually retraced fast, back to where it started
        next = 'กลับตัว';
        targets = project(p[5], -dir, Math.abs(p[5] - p[0]), [0.618, 0.786, 1], 1);
        facts.push(
          opts.role === 'ending'
            ? 'Ending Diagonal = คลื่น 5 (หรือ C) ที่แรงหมด → มักกลับตัวเร็วถึงจุดเริ่มลิ่ม'
            : 'ถ้าเป็น Ending Diagonal (คลื่น 5 / C) มักกลับตัวเร็วถึงจุดเริ่มลิ่ม · ถ้าเป็น Leading (คลื่น 1 / A) คลื่นถัดไปมักย่อลึก 0.618–0.786',
        );
      } else {
        next = 'A';
        targets = project(p[5], -dir, Math.abs(p[5] - p[0]), [0.382, 0.5, 0.618], 0.5);
        extras.push({ price: p[4], why: 'ปลายคลื่น 4' });
        if (extended === 5) facts.push('หลังคลื่น 5 ยืด ราคามักย้อนเร็วถึงจุดเริ่มของคลื่น 5 ที่ยืด');
      }
    }
  } else if (kind === 'abc') {
    // B relative to A tells the kind of correction
    const rB = rt(2, 1);
    pattern = rB == null || rB < 0.9 ? 'zigzag' : rB <= 1.05 ? 'flat' : 'expanded';
    // running flat: B beyond the start of A, and C fails to reach the end of A
    if (pattern === 'expanded' && n > 3 && dir * (p[3] - p[1]) < 0 && !wrongWay.has(3)) pattern = 'running';
    if (rB != null && rB > 1.382 && !wrongWay.has(2)) flag(2, 'B ยาวเกิน 138% ของ A — ไม่ใช่ A–B–C');
    const rC = rt(3, 1);
    if (rC != null && pattern === 'zigzag' && rC < 0.618) note(3, 'C สั้นกว่าปกติ (มักยาว 0.618–1.618 เท่าของ A)');
    if (rC != null && (pattern === 'flat' || pattern === 'expanded') && rC < 0.9) note(3, 'C ของ Flat มักยาวอย่างน้อยเท่า A');
    if (n > 3 && pattern === 'zigzag' && dir * (p[3] - p[1]) <= 0 && !wrongWay.has(3)) note(3, 'C ไม่ผ่านปลาย A (truncated C) — Zigzag มักไปเลยปลาย A');
    if (n === 3 && pattern === 'expanded') facts.push('ถ้า C ไม่ผ่านปลาย A จะเป็น Running Flat — สะท้อนเทรนด์หลักที่แรง');
    if (pattern === 'running') facts.push('Running Flat: B เลยจุดเริ่ม แต่ C ไม่ถึงปลาย A — เทรนด์หลักแรง มักไปต่อเร็ว');
    if (n === 4 && pattern === 'zigzag' && rC != null && Math.abs(rC - 1) < 0.08) facts.push('C ยาวเท่า A พอดี (wave equality)');
    retrace(2, 1);
    extend(3, 1);
    timePairs = [
      [2, 1],
      [3, 1],
    ];
    if (n === 2) {
      next = 'B';
      targets = project(p[1], -dir, L(1), [0.382, 0.5, 0.618], 0.5);
      // B going beyond 138% of A: neither zigzag nor flat
      invalid = p[1] - dir * 1.382 * L(1);
      timeRef = 1;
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
      timeRef = 1;
    } else if (n === 4) {
      // a finished correction: the next move turns back, retracing the whole 0→C
      next = 'กลับตัว';
      targets = project(p[3], -dir, Math.abs(p[3] - p[0]), [0.382, 0.618, 1], 0.618);
      extras.push({ price: p[2], why: 'ปลาย B' });
      // price going on past C means C isn't finished yet
      invalid = p[3];
      invalidSide = dir;
    }
  } else if (kind === 'triangle') {
    // each boundary: C vs the end of A, D vs B, E vs C (−1 = inside = contracting, 1 = beyond = expanding)
    const tol = 0.04 * (L(1) || 1);
    const side = (i: number, ref: number, d: number) => (n > i ? Math.sign(d * (p[i] - p[ref])) : 0);
    const barrier = n > 4 && Math.abs(p[4] - p[2]) <= tol;
    const sides = [side(3, 1, dir), barrier ? -1 : side(4, 2, -dir), side(5, 3, dir)].slice(0, Math.max(0, n - 3));
    const expanding = sides.length > 0 && sides[0] > 0;
    const mixed = sides.findIndex((x) => (expanding ? x <= 0 : x > 0));
    if (mixed >= 0) flag(mixed + 3, `ขอบ Triangle ${expanding ? 'ขยาย' : 'บีบ'}ไม่สม่ำเสมอ — คลื่น ${label(mixed + 3)} ${expanding ? 'ไม่ผ่าน' : 'เลย'}ปลายคลื่น ${label(mixed + 1)}`);
    const running = !expanding && n > 2 && dir * (p[2] - p[0]) < 0;
    pattern = expanding ? 'expTriangle' : running ? 'runTriangle' : barrier && n > 5 ? 'barrier' : 'triangle';
    if (!expanding)
      for (let i = 2; i < n; i++) {
        const r = rt(i, i - 1);
        if (r != null && r < 0.382 && !(running && i === 2)) note(i, `คลื่น ${label(i)} สั้นมาก (${r.toFixed(2)} ของคลื่นก่อน) — Triangle มักราว 0.618–0.786`);
      }
    if (n > 3) facts.push('Triangle มักเป็นคลื่น 4, B หรือ X — ช่วงพักก่อนไปต่อทางเดิม');
    if (barrier) facts.push('Barrier: B กับ D อยู่ระดับเดียวกัน — ทะลุเส้นนั้นมักพุ่งแรง');
    if (running) facts.push('Running: B เลยจุดเริ่มของ A — เทรนด์เดิมแรงมาก');
    for (let i = 2; i < n; i++) retrace(i, i - 1);
    timePairs = [2, 3, 4, 5].map((i) => [i, i - 1] as [number, number]);
    if (n >= 2 && n <= 5) {
      // the next leg of the triangle, measured on the one before it
      const k = n - 1;
      next = label(n);
      // legs alternate: B (n = 2) goes against A, C with it …
      const legDir: 1 | -1 = n % 2 === 0 ? (dir === 1 ? -1 : 1) : dir;
      targets = expanding ? project(p[k], legDir, L(k), [1.236, 1.382, 1.618], 1.236) : project(p[k], legDir, L(k), [0.618, 0.786, 0.886], 0.618);
      // contracting: D must not pass B, E must not pass C
      if (!expanding && n >= 4) {
        invalid = p[n - 2];
        invalidSide = legDir;
      }
      timeRef = k;
    } else if (n === 6) {
      // thrust out of the triangle, back the way the trend went before it (against leg A), about its widest part
      next = 'พุ่งออก';
      const width = expanding ? L(5) : L(1);
      targets = project(p[5], -dir, width, expanding ? [0.382, 0.618, 1] : [0.618, 1, 1.618], expanding ? 0.618 : 1);
      facts.push(`หลังจบ E มักพุ่งออกเร็ว ประมาณช่วงกว้างสุดของ Triangle${expanding ? ' (Triangle ขยายมักพุ่งไม่ไกล)' : ''}`);
      if (!expanding) {
        invalid = p[3];
        invalidSide = dir;
      }
    }
  } else {
    // W-X-Y(-X-Z): two or three corrections joined by X
    const rX = rt(2, 1);
    const rX2 = rt(4, 3);
    if (rX != null && rX > 1.382) flag(2, 'X ยาวเกิน 138% ของ W — น่าจะเป็นเทรนด์ใหม่ ไม่ใช่คลื่นผสม');
    if (rX2 != null && rX2 > 1.382) flag(4, 'X ตัวที่สองยาวเกิน 138% ของ Y');
    const trending = (rX ?? 0) < 0.786 && (n <= 3 || dir * (p[3] - p[1]) > 0) && (n <= 5 || dir * (p[5] - p[3]) > 0);
    const triple = n > 4;
    pattern = trending ? (triple ? 'tripleZigzag' : 'doubleZigzag') : triple ? 'tripleThree' : 'doubleThree';
    const rY = rt(3, 1);
    if (rY != null && trending && rY < 0.618) note(3, 'Y สั้นกว่าปกติ (มักยาว 0.618–1 เท่าของ W)');
    if (triple) facts.push('คลื่นผสม 3 ชุดพบน้อยมาก — ตรวจซ้ำว่าไม่ใช่เทรนด์ใหม่');
    if (n >= 3) facts.push(trending ? 'Double Zigzag: Y มักยาวเท่า W และไปต่อทางเดิม' : 'Double Three: ไปทางข้าง Y มักจบใกล้ปลาย W');
    retrace(2, 1);
    extend(3, 1);
    retrace(4, 3);
    extend(5, 1);
    timePairs = [
      [3, 1],
      [5, 3],
    ];
    if (n === 2) {
      next = 'X';
      targets = project(p[1], -dir, L(1), [0.5, 0.618, 0.786], 0.618);
      invalid = p[1] - dir * 1.382 * L(1);
      timeRef = 1;
    } else if (n === 3) {
      next = 'Y';
      targets = project(p[2], dir, L(1), [0.618, 1, 1.618], 1);
      if (!trending) extras.push({ price: p[1], why: 'ปลาย W' });
      invalid = p[2];
      timeRef = 1;
    } else if (n === 4 || n === 6) {
      next = 'กลับตัว';
      targets = project(p[n - 1], -dir, Math.abs(p[n - 1] - p[0]), [0.382, 0.618, 1], 0.618);
      extras.push({ price: p[n - 2], why: 'ปลาย X' });
      invalid = p[n - 1];
      invalidSide = dir;
    } else if (n === 5) {
      next = 'Z';
      targets = project(p[4], dir, L(3), [0.618, 1, 1.618], 1);
      extras.push({ price: p[4] + dir * L(1), why: 'ยาวเท่า W' });
      invalid = p[4];
      timeRef = 3;
    }
  }

  // Fibonacci time: leg durations against each other, and when the next wave may end
  const t = opts.times;
  const timeTargets: TimeTarget[] = [];
  if (t && t.length === n) {
    const dur = (i: number) => t[i] - t[i - 1];
    let shown = 0;
    for (const [a, b] of timePairs) {
      if (a >= n || shown >= 2 || dur(b) <= 0) continue;
      const r = dur(a) / dur(b);
      const f = FIB_T.find((x) => Math.abs(r - x) / x < 0.08);
      if (f != null) {
        facts.push(`เวลาคลื่น ${label(a)} ≈ ${f} เท่าของคลื่น ${label(b)} (Fibonacci time)`);
        shown++;
      }
    }
    if (timeRef != null && dur(timeRef) > 0)
      for (const ratio of [0.618, 1, 1.618]) timeTargets.push({ ratio, time: t[n - 1] + dur(timeRef) * ratio, strong: ratio === 1 });
  }

  // where two methods agree: the target closest to another way of projecting, within 8% of the move
  let zone: WaveAnalysis['zone'] = null;
  const strongT = targets.find((x) => x.strong);
  if (strongT && extras.length) {
    const tol = 0.08 * Math.abs(strongT.price - p[n - 1]);
    let best = Infinity;
    for (const e of extras)
      for (const x of targets) {
        const d = Math.abs(e.price - x.price);
        if (d <= tol && d < best) {
          best = d;
          zone = { lo: Math.min(e.price, x.price), hi: Math.max(e.price, x.price), why: `เป้า ${x.ratio} ตรงกับ${e.why}` };
        }
      }
  }

  issues.sort((a, b) => a.wave - b.wave);
  notes.sort((a, b) => a.wave - b.wave);
  const f = waveFit(pattern, ratios);
  const score = f == null ? 0.5 : f - notes.length * 0.2;
  const confidence = issues.length ? 'low' : score >= 0.55 ? 'high' : score >= 0.3 ? 'mid' : 'low';
  return {
    dir,
    pattern,
    structure: STRUCTURE[pattern],
    issues,
    notes,
    facts,
    confidence,
    canBeDiagonal,
    extended,
    truncated,
    cap,
    ratios,
    next,
    targets,
    timeTargets,
    zone,
    invalid,
    invalidSide,
  };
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
  if (kind === 'triangle') {
    if (n < 4) return null;
    const lines: [{ time: number; price: number }, { time: number; price: number }][] = [[pts[1], pts[3]]];
    if (n >= 5) lines.push([pts[2], pts[4]]);
    return lines;
  }
  if (kind !== 'elliott') return n >= 3 ? par(0, 2, 1) : null;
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

/**
 * Which extreme a wave point sits on, from where it is next to its neighbour in the count:
 * above it = a high (1), below = a low (-1), no neighbour yet = unknown (0).
 */
export function pivotSide(at: number, prev?: number, next?: number): 1 | -1 | 0 {
  const n = prev ?? next;
  if (n == null || at === n) return 0;
  return at > n ? 1 : -1;
}

/** the bar within `radius` of `i` with the highest high (side 1) or lowest low (side -1): where a wave point belongs */
export function snapPivot(bars: { high: number; low: number }[], i: number, side: 1 | -1, radius = 2): number {
  let best = -1;
  for (let j = Math.max(0, i - radius); j <= Math.min(bars.length - 1, i + radius); j++) {
    if (best < 0 || (side > 0 ? bars[j].high > bars[best].high : bars[j].low < bars[best].low)) best = j;
  }
  return best;
}

export interface WaveRunOn {
  /** label of the last point, the wave that has gone further */
  label: string;
  /** the new extreme since that point */
  time: number;
  price: number;
}

/**
 * The last wave went on past its point (a higher high after an up wave, a lower low after a down wave)
 * without breaking the count: that wave is most likely not over, and its point belongs at the new extreme.
 */
export function waveRunOn(
  kind: WaveKind,
  points: { time: number; price: number }[],
  bars: { time: number; high: number; low: number }[],
  opts: WaveOptions = {},
): WaveRunOn | null {
  const n = points.length;
  if (n < 2 || waveBreak(kind, points, bars, opts)) return null;
  const last = points[n - 1];
  const dir = last.price > points[n - 2].price ? 1 : -1;
  const leg = Math.abs(last.price - points[n - 2].price);
  let ext: { time: number; price: number } | null = null;
  for (const b of bars) {
    if (b.time <= last.time) continue;
    const p = dir > 0 ? b.high : b.low;
    if (dir * (p - (ext?.price ?? last.price)) > 0) ext = { time: b.time, price: p };
  }
  if (!ext || dir * (ext.price - last.price) <= leg * 0.002) return null;
  return { label: WAVE_LABELS[kind][n - 1], ...ext };
}
