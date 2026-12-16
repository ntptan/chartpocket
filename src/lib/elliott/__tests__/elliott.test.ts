import { describe, expect, it } from 'vitest';
import { analyzeWaves } from '../index';

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('analyzeWaves — impulse 1-5', () => {
  // textbook up impulse: w1 100→120 (20), w2 →110 (ย่อ 0.5), w3 →150 (2.0×), w4 →140 (ย่อ 0.25), w5 →160 (1.0×)
  const good = [100, 120, 110, 150, 140, 160];

  it('a valid count has no issues and reports each wave ratio', () => {
    const a = analyzeWaves('elliott', good);
    expect(a.dir).toBe(1);
    expect(a.issues).toEqual([]);
    expect(a.ratios.map((r) => [r.wave, r.value])).toEqual([
      [2, 0.5],
      [3, 2],
      [4, 0.25],
      [5, 1],
    ]);
  });

  it('wave 2 may not go below the start of wave 1', () => {
    const a = analyzeWaves('elliott', [100, 120, 95]);
    expect(a.issues.map((i) => i.wave)).toEqual([2]);
  });

  it('wave 4 may not overlap wave 1', () => {
    const a = analyzeWaves('elliott', [100, 120, 110, 150, 118]);
    expect(a.issues.map((i) => i.wave)).toEqual([4]);
  });

  it('wave 3 may not be the shortest of 1, 3, 5', () => {
    // w1 20, w3 15, w5 25
    const a = analyzeWaves('elliott', [100, 120, 110, 125, 122, 147]);
    expect(a.issues.map((i) => i.wave)).toEqual([3]);
  });

  it('waves must alternate direction', () => {
    const a = analyzeWaves('elliott', [100, 120, 130]);
    expect(a.issues.map((i) => i.wave)).toEqual([2]);
  });

  it('works the same for a down impulse', () => {
    const a = analyzeWaves(
      'elliott',
      good.map((p) => 300 - p),
    );
    expect(a.dir).toBe(-1);
    expect(a.issues).toEqual([]);
    const bad = analyzeWaves('elliott', [200, 180, 205]);
    expect(bad.issues.map((i) => i.wave)).toEqual([2]);
  });

  it('after 0-1-2 projects wave 3 from the end of wave 2, and the count fails below 0', () => {
    const a = analyzeWaves('elliott', [100, 120, 110]);
    expect(a.next).toBe('3');
    near(a.targets.find((t) => t.strong)!.price, 110 + 20 * 1.618);
    expect(a.targets.map((t) => t.ratio)).toEqual([1, 1.618, 2.618]);
    expect(a.invalid).toBe(100);
  });

  it('after wave 3 projects wave 4 retracements; invalid at the top of wave 1', () => {
    const a = analyzeWaves('elliott', [100, 120, 110, 150]);
    expect(a.next).toBe('4');
    near(a.targets.find((t) => t.strong)!.price, 150 - 40 * 0.382);
    expect(a.invalid).toBe(120);
  });

  it('after wave 4 projects wave 5 from wave 1 length', () => {
    const a = analyzeWaves('elliott', [100, 120, 110, 150, 140]);
    expect(a.next).toBe('5');
    near(a.targets.find((t) => t.strong)!.price, 160);
    expect(a.invalid).toBe(140);
  });

  it('a finished impulse projects the correction of the whole move', () => {
    const a = analyzeWaves('elliott', good);
    expect(a.next).toBe('A');
    near(a.targets.find((t) => t.strong)!.price, 160 - 60 * 0.5);
    expect(a.invalid).toBeNull();
  });
});

describe('analyzeWaves — correction A-B-C', () => {
  it('reports B retrace and C vs A', () => {
    const a = analyzeWaves('abc', [160, 140, 150, 120]);
    expect(a.dir).toBe(-1);
    expect(a.issues).toEqual([]);
    expect(a.ratios.map((r) => [r.wave, r.value])).toEqual([
      [2, 0.5],
      [3, 1.5],
    ]);
    // finished correction: the move after C turns the other way — retrace of the whole 0→C (40)
    expect(a.next).toBe('กลับตัว');
    expect(a.targets.map((t) => [t.ratio, Math.round(t.price * 100) / 100, t.strong])).toEqual([
      [0.382, 135.28, false],
      [0.618, 144.72, true],
      [1, 160, false],
    ]);
    // C still unfolding if price goes past it
    expect(a.invalid).toBe(120);
  });

  it('after A projects B, after B projects C', () => {
    const b = analyzeWaves('abc', [160, 140]);
    expect(b.next).toBe('B');
    near(b.targets.find((t) => t.strong)!.price, 150);
    const c = analyzeWaves('abc', [160, 140, 150]);
    expect(c.next).toBe('C');
    near(c.targets.find((t) => t.strong)!.price, 130);
  });

  it('flags a wave in the wrong direction', () => {
    expect(analyzeWaves('abc', [160, 140, 130]).issues.map((i) => i.wave)).toEqual([2]);
  });
});
