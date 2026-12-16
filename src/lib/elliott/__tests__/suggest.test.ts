import { describe, expect, it } from 'vitest';
import { suggestWaves, zigzag, type Bar } from '../suggest';

/** bars walking straight between the given closes, `steps` bars per leg, with a small high/low wick */
function path(levels: number[], steps = 6): Bar[] {
  const out: Bar[] = [];
  for (let k = 1; k < levels.length; k++) {
    for (let s = k === 1 ? 0 : 1; s <= steps; s++) {
      const c = levels[k - 1] + ((levels[k] - levels[k - 1]) * s) / steps;
      out.push({ time: out.length * 60, open: c, high: c * 1.001, low: c * 0.999, close: c });
    }
  }
  return out;
}

describe('zigzag', () => {
  it('finds the turning points of moves bigger than the threshold', () => {
    const bars = path([100, 120, 110, 150]);
    const p = zigzag(bars, 0.05);
    expect(p.map((x) => x.kind)).toEqual(['low', 'high', 'low', 'high']);
    expect(p.map((x) => x.index)).toEqual([0, 6, 12, 18]);
    expect(p[1].price).toBeCloseTo(120 * 1.001);
  });

  it('ignores wiggles smaller than the threshold', () => {
    const bars = path([100, 120, 118, 140]);
    expect(zigzag(bars, 0.05).map((x) => x.kind)).toEqual(['low', 'high']);
  });

  it('marks the last pivot as still forming', () => {
    const p = zigzag(path([100, 120, 110, 150]), 0.05);
    expect(p.at(-1)!.open).toBe(true);
    expect(p[0].open).toBeFalsy();
  });
});

describe('suggestWaves', () => {
  it('finds a textbook 1-5 impulse', () => {
    // w1 20, w2 ย่อ 0.6, w3 1.6×, w4 ย่อ 0.38, w5 1.0×
    const bars = path([100, 120, 108, 140, 127.8, 147.8]);
    const best = suggestWaves(bars)[0];
    expect(best.kind).toBe('elliott');
    expect(best.points.map((p) => p.index)).toEqual([0, 6, 12, 18, 24, 30]);
  });

  it('never suggests a count that breaks a rule', () => {
    // wave 4 dips into wave 1 territory
    const bars = path([100, 120, 108, 140, 115, 150]);
    for (const s of suggestWaves(bars)) {
      if (s.kind === 'elliott' && s.points.length > 4) expect(s.points[4].price).toBeGreaterThan(s.points[1].price);
    }
  });

  it('suggests an A-B-C after a finished impulse', () => {
    const bars = path([100, 120, 108, 140, 127.8, 147.8, 135, 142, 122]);
    const kinds = suggestWaves(bars).map((s) => `${s.kind}:${s.points.length}`);
    expect(kinds).toContain('abc:4');
  });

  it('does not propose an A-B-C whose B goes past the start of A', () => {
    const bars = path([100, 120, 108, 140, 127.8, 147.8, 135, 150, 130]);
    for (const s of suggestWaves(bars)) if (s.kind === 'abc') expect(s.points[2].price).toBeLessThan(s.points[0].price);
  });

  it('drops a count whose running leg is already too long', () => {
    // B (still running) has already gone past the start of A
    const bars = path([147.8, 135, 150]);
    expect(suggestWaves(bars).filter((s) => s.kind === 'abc')).toEqual([]);
  });

  it('never suggests a count that price has already broken, even with bars past the window', () => {
    // 0-1-2-3 up; the bars after the window fall back below the top of wave 1
    const bars = path([100, 120, 110, 150]);
    const later = path([150, 115], 6)
      .slice(1)
      .map((b, i) => ({ ...b, time: bars[bars.length - 1].time + (i + 1) * 60 }));
    const has0123 = (list: ReturnType<typeof suggestWaves>) => list.some((s) => s.kind === 'elliott' && s.points.length === 4);
    expect(has0123(suggestWaves(bars))).toBe(true);
    expect(has0123(suggestWaves(bars, 3, later))).toBe(false);
  });

  it('returns nothing for a flat market', () => {
    const bars = path([100, 100.1, 100, 100.1]);
    expect(suggestWaves(bars)).toEqual([]);
  });
});
