import { describe, expect, it } from 'vitest';
import { CLEAR_QUALITY, subwaves, suggestWaves, timeFit, type WaveSuggestion } from '../suggest';
import { fractalImpulse, noisyPath, randomWalk } from './gen';

const idx = (s: WaveSuggestion) => s.points.map((p) => p.index);
const allIdx = (s: WaveSuggestion) => [...(s.parent?.points ?? []), ...(s.prior?.points ?? []), ...s.points].map((p) => p.index);

describe('time proportion', () => {
  it('rejects legs more than 8× apart in time', () => {
    expect(timeFit('elliott', [0, 40, 41, 80], false)).toBeNull();
  });
  it('flags legs 4–8× apart, and rates even legs high', () => {
    expect(timeFit('elliott', [0, 30, 36, 70], false)!.doubt).toMatch(/เวลาคลื่น 2 กับ 3 ต่างกัน 6 เท่า/);
    expect(timeFit('elliott', [0, 20, 32, 60, 72, 95], false)!.fit).toBeGreaterThan(0.6);
  });
  it('the running leg may still be short', () => {
    expect(timeFit('elliott', [0, 40, 60, 62], true)).not.toBeNull();
    expect(timeFit('elliott', [0, 40, 60, 62], false)).toBeNull();
  });
});

describe('subwaves', () => {
  it('counts the five swings inside a motive leg', () => {
    const b = noisyPath(
      [
        [0, 100],
        [10, 110],
        [15, 105],
        [28, 122],
        [34, 116],
        [45, 128],
      ],
      3,
      0.001,
    );
    expect(subwaves(b, 0, 44, 0.004)).toBe(5);
  });
});

describe('suggestWaves: what comes out', () => {
  it('never lists the same picture twice: 3+ shared points = one entry; same points as the other kind = alt', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const list = suggestWaves(randomWalk(300, seed), 6);
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const a = new Set(allIdx(list[i]));
          expect(allIdx(list[j]).filter((x) => a.has(x)).length).toBeLessThan(3);
        }
      expect(list.every((s) => !(s.kind === 'elliott' && s.points.length === 3))).toBe(true);
    }
  });

  it('0-1-2-3 / 0-A-B-C: one entry that names the other reading', () => {
    const list = suggestWaves(noisyPath(fractalImpulse(100, 1, 100, 200), 4).slice(0, 100), 6);
    const amb = list.find((s) => s.points.length === 4 && !s.parent && !s.prior);
    if (amb) expect(amb.alt).toBeDefined();
    // the big count shows with the small count inside its running wave
    expect(list.some((s) => s.parent && s.parent.points.length === 4)).toBe(true);
  });

  it('a finished 1-5 and the A-B-C after it come as one picture', () => {
    const b = noisyPath([
      [0, 100],
      [30, 130],
      [45, 115],
      [90, 175],
      [105, 160],
      [130, 190],
      [150, 165],
      [165, 180],
      [190, 150],
    ]);
    const top = suggestWaves(b, 6)[0];
    expect(top.kind).toBe('abc');
    expect(top.prior?.kind).toBe('elliott');
    expect(top.prior?.points.length).toBe(6);
    expect(top.prior!.points.at(-1)!.index).toBe(top.points[0].index);
  });

  it('a wedge whose wave 4 overlaps wave 1 comes as a diagonal', () => {
    const b = noisyPath([
      [0, 100],
      [20, 120],
      [32, 108],
      [50, 124],
      [60, 114],
      [75, 127],
    ]);
    const top = suggestWaves(b, 6)[0];
    expect(top.kind).toBe('elliott');
    expect(top.variant).toBe('diagonal');
  });

  it('finds a contracting triangle', () => {
    const b = noisyPath([
      [0, 150],
      [30, 100],
      [50, 140],
      [70, 108],
      [85, 132],
      [100, 114],
      [112, 120],
    ]);
    expect(suggestWaves(b, 6)[0].kind).toBe('triangle');
  });
});

describe('quality is honest', () => {
  const rate = (make: (seed: number) => ReturnType<typeof randomWalk>, runs: number) => {
    const c = { high: 0, mid: 0, low: 0, unclear: 0 };
    for (let r = 1; r <= runs; r++) {
      const top = suggestWaves(make(r * 7919), 6)[0];
      if (!top) continue;
      c[top.conf]++;
      if (top.quality < CLEAR_QUALITY) c.unclear++;
    }
    return c;
  };
  it('random walks rarely get "high", and are often called unclear', () => {
    const c = rate((s) => randomWalk(300, s), 40);
    expect(c.high).toBeLessThanOrEqual(6);
    expect(c.unclear).toBeGreaterThanOrEqual(12);
  });
  it('a textbook fractal impulse mostly gets "high"', () => {
    const c = rate((s) => noisyPath(fractalImpulse(100, 1, 100, 200), s), 30);
    expect(c.high).toBeGreaterThanOrEqual(22);
    expect(c.unclear).toBe(0);
  });
  it('a nested count is offered when the big count is mid-way', () => {
    let nested = 0;
    for (let s = 1; s <= 20; s++) if (suggestWaves(noisyPath(fractalImpulse(100, 1, 100, 200), s).slice(0, 100), 6)[0]?.parent) nested++;
    expect(nested).toBeGreaterThanOrEqual(14);
  });
  it('first points of every suggestion are in time order', () => {
    for (const s of suggestWaves(randomWalk(400, 11), 6)) expect(idx(s)).toEqual([...idx(s)].sort((a, b) => a - b));
  });
});

import { suggestionParts, whereNow } from '../suggest';

describe('turning a suggestion into drawings and words', () => {
  const pt = (index: number, price: number) => ({ index, time: index * 60, price });
  const big = { kind: 'elliott' as const, points: [pt(0, 100), pt(10, 120), pt(15, 110), pt(30, 150)] };
  const small = {
    kind: 'elliott' as const,
    points: [pt(15, 110), pt(18, 122), pt(21, 116), pt(30, 150)],
    score: 1,
    quality: 0.7,
    conf: 'high' as const,
    reasons: [],
    doubts: [],
  };
  it('nested: the big count in rings, the small one a degree down, thinner', () => {
    const parts = suggestionParts({ ...small, parent: big });
    expect(parts.map((p) => p.role)).toEqual(['big', 'main']);
    expect(parts[1]).toMatchObject({ labels: 'paren', noRing: true, width: 1 });
    expect(parts[0].labels).toBeUndefined();
    expect(whereNow({ ...small, parent: big })).toEqual({ title: 'คลื่น 1–5 ขาขึ้น · อยู่ในคลื่น 3', now: 'ย่อยลงไป: อยู่ปลายคลื่น (3) · ต่อไป (4)' });
  });
  it('1-5 then A-B-C', () => {
    const prior = { kind: 'elliott' as const, points: [pt(0, 100), pt(5, 110), pt(7, 105), pt(12, 125), pt(14, 118), pt(18, 130)] };
    const abc = { ...small, kind: 'abc' as const, points: [pt(18, 130), pt(22, 120), pt(25, 126)] };
    expect(suggestionParts({ ...abc, prior }).map((p) => p.role)).toEqual(['prior', 'main']);
    expect(whereNow({ ...abc, prior }).title).toBe('คลื่น 1–5 ขาขึ้น จบแล้ว → ปรับฐาน A–B–C ลง');
    expect(whereNow({ ...abc, prior }).now).toBe('อยู่ปลายคลื่น B · ต่อไปคลื่น C');
  });
});
