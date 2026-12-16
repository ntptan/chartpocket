// Elliott Wave counting helpers: rule checks, wave ratios and Fibonacci targets for the next wave.
// Pure functions on the prices of the placed points, in order (0, 1, 2, … or 0, A, B, C).

export type WaveKind = 'elliott' | 'abc';

export const WAVE_LABELS: Record<WaveKind, string[]> = {
  elliott: ['0', '1', '2', '3', '4', '5'],
  abc: ['0', 'A', 'B', 'C'],
};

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

export interface WaveAnalysis {
  /** 1 = the count starts upward, -1 = downward */
  dir: 1 | -1;
  issues: WaveIssue[];
  ratios: WaveRatio[];
  /** label of the wave being projected, null when there is nothing to project */
  next: string | null;
  targets: WaveTarget[];
  /** price that, if crossed, breaks the count */
  invalid: number | null;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function project(from: number, dir: number, len: number, ratios: number[], strong: number): WaveTarget[] {
  return ratios.map((ratio) => ({
    ratio,
    price: from + dir * len * ratio,
    strong: ratio === strong,
  }));
}

export function analyzeWaves(kind: WaveKind, p: number[]): WaveAnalysis {
  const dir: 1 | -1 = p.length > 1 && p[1] < p[0] ? -1 : 1;
  const L = (i: number) => Math.abs(p[i] - p[i - 1]);
  const n = p.length;
  const label = (i: number) => WAVE_LABELS[kind][i];
  const issues: WaveIssue[] = [];
  const ratios: WaveRatio[] = [];

  // legs alternate: odd legs go with the trend, even legs against it
  for (let i = 1; i < n; i++) {
    const want = i % 2 ? dir : -dir;
    if (Math.sign(p[i] - p[i - 1]) !== want) issues.push({ wave: i, text: `คลื่น ${label(i)} วิ่งผิดทิศ` });
  }
  const wrongWay = new Set(issues.map((x) => x.wave));
  const flag = (wave: number, text: string) => {
    if (!wrongWay.has(wave)) issues.push({ wave, text });
  };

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

  let next: string | null = null;
  let targets: WaveTarget[] = [];
  let invalid: number | null = null;

  if (kind === 'elliott') {
    // the three hard rules
    if (n > 2 && dir * (p[2] - p[0]) <= 0) flag(2, 'คลื่น 2 ย่อเลยจุดเริ่มคลื่น 1');
    if (n > 4 && dir * (p[4] - p[1]) <= 0) flag(4, 'คลื่น 4 ทับโซนคลื่น 1');
    if (n > 5 && L(3) < L(1) && L(3) < L(5)) flag(3, 'คลื่น 3 สั้นที่สุด ซึ่งผิดกฎ');
    retrace(2, 1);
    extend(3, 1);
    retrace(4, 3);
    extend(5, 1);
    if (n === 3) {
      next = '3';
      targets = project(p[2], dir, L(1), [1, 1.618, 2.618], 1.618);
      invalid = p[0];
    } else if (n === 4) {
      next = '4';
      targets = project(p[3], -dir, L(3), [0.236, 0.382, 0.5], 0.382);
      invalid = p[1];
    } else if (n === 5) {
      next = '5';
      targets = project(p[4], dir, L(1), [0.618, 1, 1.618], 1);
      invalid = p[4];
    } else if (n === 6) {
      next = 'A';
      targets = project(p[5], -dir, Math.abs(p[5] - p[0]), [0.382, 0.5, 0.618], 0.5);
    }
  } else {
    retrace(2, 1);
    extend(3, 1);
    if (n === 2) {
      next = 'B';
      targets = project(p[1], -dir, L(1), [0.382, 0.5, 0.618], 0.5);
    } else if (n === 3) {
      next = 'C';
      targets = project(p[2], dir, L(1), [0.618, 1, 1.618], 1);
    } else if (n === 4) {
      // a finished correction: the next move turns back, retracing the whole 0→C
      next = 'กลับตัว';
      targets = project(p[3], -dir, Math.abs(p[3] - p[0]), [0.382, 0.618, 1], 0.618);
      // price going on past C means C isn't finished yet
      invalid = p[3];
    }
  }
  issues.sort((a, b) => a.wave - b.wave);
  return { dir, issues, ratios, next, targets, invalid };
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
 * Uses wicks (low for an up count, high for a down count), as the rules do.
 */
export function waveBreak(
  kind: WaveKind,
  points: { time: number; price: number }[],
  bars: { time: number; high: number; low: number }[],
): WaveBreak | null {
  const w = analyzeWaves(
    kind,
    points.map((p) => p.price),
  );
  if (w.invalid == null || !points.length) return null;
  const after = points[points.length - 1].time;
  let time: number | null = null;
  let extreme: { time: number; price: number } | null = null;
  for (const b of bars) {
    if (b.time <= after) continue;
    const p = w.dir > 0 ? b.low : b.high;
    if (time == null && w.dir * (p - w.invalid) < 0) time = b.time;
    if (!extreme || w.dir * (p - extreme.price) < 0) extreme = { time: b.time, price: p };
  }
  return time == null || !extreme ? null : { level: w.invalid, time, extreme };
}
