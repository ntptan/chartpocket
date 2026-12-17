import { describe, expect, it } from 'vitest';
import { suggestWaves, waveConfirm, zigzag, type Bar } from '../suggest';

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

  it('never suggests a count that breaks a rule (wave 4 into wave 1 only as a diagonal)', () => {
    // wave 4 dips into wave 1 territory
    const bars = path([100, 120, 108, 140, 115, 150]);
    for (const s of suggestWaves(bars, 10)) {
      if (s.kind === 'elliott' && s.points.length > 4 && s.variant !== 'diagonal') expect(s.points[4].price).toBeGreaterThan(s.points[1].price);
    }
  });

  it('suggests an A-B-C after a finished impulse', () => {
    const bars = path([100, 120, 108, 140, 127.8, 147.8, 135, 142, 122]);
    const kinds = suggestWaves(bars).map((s) => `${s.kind}:${s.points.length}`);
    expect(kinds).toContain('abc:4');
  });

  it('B may pass the start of A (flat / expanded) but never by more than 138% of A', () => {
    const bars = path([100, 120, 108, 140, 127.8, 147.8, 135, 150, 130]);
    for (const s of suggestWaves(bars, 10))
      if (s.kind === 'abc') {
        const [p0, pA, pB] = s.points.map((p) => p.price);
        expect(Math.abs(pB - pA)).toBeLessThanOrEqual(1.382 * Math.abs(pA - p0) + 1e-9);
      }
  });

  it('drops a count whose running leg is already too long', () => {
    // B (still running) is already longer than 138% of A
    const bars = path([147.8, 135, 155]);
    expect(suggestWaves(bars).filter((s) => s.kind === 'abc')).toEqual([]);
  });

  it('never suggests a count that price has already broken, even with bars past the window', () => {
    // 0-1-2-3 up; the bars after the window fall back below the top of wave 1
    const bars = path([100, 120, 110, 150]);
    const later = path([150, 115], 6)
      .slice(1)
      .map((b, i) => ({ ...b, time: bars[bars.length - 1].time + (i + 1) * 60 }));
    // 0-1-2-3 may come as the other reading of 0-A-B-C
    const has0123 = (list: ReturnType<typeof suggestWaves>) =>
      list.some((s) => s.points.length === 4 && (s.kind === 'elliott' || s.alt === 'elliott') && !s.parent && !s.prior);
    expect(has0123(suggestWaves(bars))).toBe(true);
    expect(has0123(suggestWaves(bars, 3, later))).toBe(false);
  });

  it('returns nothing for a flat market', () => {
    const bars = path([100, 100.1, 100, 100.1]);
    expect(suggestWaves(bars)).toEqual([]);
  });
});

describe('confirmation from volume and RSI', () => {
  // 0-1-2-3-4-5 up, 5 bars per leg
  const levels = [100, 120, 108, 150, 135, 160];
  const mk = (vol: (leg: number) => number, wave5Slow = false) => {
    const out: Bar[] = [];
    for (let k = 1; k < levels.length; k++) {
      for (let s = k === 1 ? 0 : 1; s <= 5; s++) {
        let c = levels[k - 1] + ((levels[k] - levels[k - 1]) * s) / 5;
        // a slow grind up in wave 5: small up steps with pullbacks, so RSI stays lower than in wave 3
        if (wave5Slow && k === 5 && s < 5) c = levels[4] + s * 2 - (s % 2) * 3;
        out.push({ time: out.length * 60, open: c, high: c, low: c, close: c, volume: vol(k) });
      }
    }
    return out;
  };
  const idx = [0, 5, 10, 15, 20, 25];

  it('wave 3 on the highest volume earns a bonus and a reason', () => {
    const c = waveConfirm('elliott', idx, mk((k) => (k === 3 ? 300 : 100)));
    expect(c.bonus).toBeGreaterThan(0);
    expect(c.reasons.join(' ')).toMatch(/วอลุ่ม/);
  });

  it('no volume data: no volume bonus', () => {
    const c = waveConfirm('elliott', idx, mk(() => 0));
    expect(c.reasons.join(' ')).not.toMatch(/วอลุ่ม/);
  });

  it('wave 5 making a new high on weaker RSI = divergence bonus', () => {
    const c = waveConfirm('elliott', idx, mk(() => 0, true));
    expect(c.reasons.join(' ')).toMatch(/RSI/);
  });
});
