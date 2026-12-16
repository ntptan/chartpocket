import { describe, expect, it } from 'vitest';
import { analyzeWaves, waveBreak, waveChannel } from '../index';

const bar = (time: number, low: number, high: number) => ({ time, high, low });

describe('diagonal', () => {
  // wave 4 (118) dips into wave 1 territory (120): wrong for an impulse, normal for a diagonal
  const p = [100, 120, 108, 140, 118, 150];
  it('an impulse flags the overlap and says it could be a diagonal', () => {
    const a = analyzeWaves('elliott', p);
    expect(a.issues.map((i) => i.wave)).toEqual([4]);
    expect(a.canBeDiagonal).toBe(true);
    expect(a.pattern).toBe('impulse');
  });
  it('as a diagonal the overlap is fine', () => {
    const a = analyzeWaves('elliott', p, { diagonal: true });
    expect(a.issues).toEqual([]);
    expect(a.pattern).toBe('diagonal');
  });
  it('a diagonal wave 4 still may not pass the end of wave 2', () => {
    const a = analyzeWaves('elliott', [100, 120, 108, 140, 105], { diagonal: true });
    expect(a.issues.map((i) => i.wave)).toEqual([4]);
    expect(a.invalid).toBe(105); // next is wave 5: broken below the end of 4
  });
  it('a diagonal at wave 3 is broken below the end of wave 2', () => {
    const a = analyzeWaves('elliott', [100, 120, 108, 140], { diagonal: true });
    expect(a.invalid).toBe(108);
  });
});

describe('A-B-C patterns', () => {
  it('B well short of the start of A = zigzag', () => {
    expect(analyzeWaves('abc', [160, 140, 150]).pattern).toBe('zigzag');
  });
  it('B back near the start of A = flat, C about as long as A', () => {
    const a = analyzeWaves('abc', [160, 140, 159]);
    expect(a.pattern).toBe('flat');
    expect(a.targets.find((t) => t.strong)!.price).toBeCloseTo(139, 6);
  });
  it('B beyond the start of A = expanded flat, C usually 1.618 × A', () => {
    const a = analyzeWaves('abc', [160, 140, 164]);
    expect(a.issues).toEqual([]);
    expect(a.pattern).toBe('expanded');
    expect(a.targets.find((t) => t.strong)!.price).toBeCloseTo(164 - 1.618 * 20, 6);
  });
  it('B past 138% of A is not an A-B-C', () => {
    expect(analyzeWaves('abc', [160, 140, 170]).issues.map((i) => i.wave)).toEqual([2]);
  });
  it('while C runs, price going back past B means B was not done', () => {
    const a = analyzeWaves('abc', [160, 140, 150]);
    expect(a.invalid).toBe(150);
    expect(a.invalidSide).toBe(1);
  });
});

describe('break levels have a side', () => {
  it('a finished down A-B-C breaks only when price goes on below C', () => {
    const pts = [
      { time: 1, price: 160 },
      { time: 2, price: 140 },
      { time: 3, price: 150 },
      { time: 4, price: 120 },
    ];
    expect(waveBreak('abc', pts, [bar(5, 121, 135)])).toBeNull();
    expect(waveBreak('abc', pts, [bar(5, 118, 125)])?.extreme.price).toBe(118);
  });
});

describe('guidelines and confidence', () => {
  it('a textbook count is high confidence with no notes', () => {
    const a = analyzeWaves('elliott', [100, 120, 108, 140, 132, 152]);
    expect(a.notes).toEqual([]);
    expect(a.confidence).toBe('high');
  });
  it('wave 2 and 4 equally deep breaks alternation', () => {
    const a = analyzeWaves('elliott', [100, 120, 108, 150, 125]); // 0.6 and 0.595
    expect(a.notes.some((n) => n.text.includes('alternation'))).toBe(true);
  });
  it('wave 5 not past wave 3 is a truncation', () => {
    const a = analyzeWaves('elliott', [100, 120, 110, 150, 140, 148]);
    expect(a.notes.some((n) => n.wave === 5)).toBe(true);
  });
  it('rule broken = low confidence', () => {
    expect(analyzeWaves('elliott', [100, 120, 95]).confidence).toBe('low');
  });
});

describe('next-wave targets', () => {
  it('wave 4 after a deep wave 2 is expected shallow (alternation)', () => {
    const a = analyzeWaves('elliott', [100, 120, 106, 150]); // wave 2 = 0.7
    expect(a.targets.find((t) => t.strong)!.ratio).toBe(0.382);
  });
  it('wave 4 after a shallow wave 2 is expected deeper', () => {
    const a = analyzeWaves('elliott', [100, 120, 115, 150]); // wave 2 = 0.25
    expect(a.targets.find((t) => t.strong)!.ratio).toBe(0.5);
  });
  it('wave 5: a zone where two methods agree (1 × wave 1 and 0.618 × 0→3)', () => {
    // wave 1 = 20; 0→3 = 32.4 → 0.618 × 32.4 = 20.02
    const a = analyzeWaves('elliott', [100, 120, 110, 132.4, 125]);
    expect(a.zone).not.toBeNull();
    expect(a.zone!.lo).toBeCloseTo(145, 1);
    expect(a.zone!.hi).toBeCloseTo(145.02, 1);
  });
  it('wave A: the old wave 4 is a common stop, zone with the 0.382 retrace', () => {
    const a = analyzeWaves('elliott', [100, 120, 110, 150, 140, 165]);
    // 0.382 of 0→5 (65) from 165 = 140.17; wave 4 ended at 140
    expect(a.zone!.lo).toBeCloseTo(140, 6);
    expect(a.zone!.hi).toBeCloseTo(140.17, 2);
  });
});

describe('waveChannel', () => {
  const t = (i: number, price: number) => ({ time: i * 10, price });
  it('after wave 2: line 0–2 and a parallel through 1', () => {
    const c = waveChannel('elliott', [t(0, 100), t(1, 120), t(2, 110)])!;
    expect(c.length).toBe(2);
    expect(c[0]).toEqual([t(0, 100), t(2, 110)]);
    expect(c[1]).toEqual([t(1, 120), t(3, 130)]);
  });
  it('after wave 4: line 2–4 and a parallel through 3', () => {
    const c = waveChannel('elliott', [t(0, 100), t(1, 120), t(2, 110), t(3, 150), t(4, 140)])!;
    expect(c[0]).toEqual([t(2, 110), t(4, 140)]);
    expect(c[1]).toEqual([t(3, 150), t(5, 180)]);
  });
  it('a diagonal draws its two converging lines, 1–3 and 2–4', () => {
    const c = waveChannel('elliott', [t(0, 100), t(1, 120), t(2, 108), t(3, 130), t(4, 118)], true)!;
    expect(c).toEqual([
      [t(1, 120), t(3, 130)],
      [t(2, 108), t(4, 118)],
    ]);
  });
  it('A-B-C: line 0–B and a parallel through A', () => {
    const c = waveChannel('abc', [t(0, 160), t(1, 140), t(2, 150)])!;
    expect(c[0]).toEqual([t(0, 160), t(2, 150)]);
    expect(c[1]).toEqual([t(1, 140), t(3, 130)]);
  });
});
