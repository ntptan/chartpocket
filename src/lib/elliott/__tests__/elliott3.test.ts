import { describe, expect, it } from 'vitest';
import { analyzeWaves, comboIssue, comboName, DEGREES, degreeOf, waveChannel, waveLabel, WAVE_LABELS } from '../index';

const strong = (a: ReturnType<typeof analyzeWaves>) => a.targets.find((t) => t.strong)!;

describe('labels for every degree', () => {
  it('roman, (roman), (i) styles', () => {
    expect(waveLabel('elliott', 4, 'roman')).toBe('IV');
    expect(waveLabel('elliott', 2, 'rparen')).toBe('(II)');
    expect(waveLabel('elliott', 3, 'mparen')).toBe('(iii)');
    // corrective waves of the roman degrees are lower-case letters
    expect(waveLabel('abc', 2, 'roman')).toBe('b');
    expect(waveLabel('abc', 1, 'rparen')).toBe('(a)');
    expect(waveLabel('abc', 3, 'mparen')).toBe('(c)');
  });
  it('triangle A–E and combination W X Y X Z', () => {
    expect(WAVE_LABELS.triangle.slice(1)).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect([1, 2, 3, 4, 5].map((i) => waveLabel('wxy', i))).toEqual(['W', 'X', 'Y', 'X', 'Z']);
    expect(waveLabel('triangle', 5, 'minor')).toBe('e');
    expect(waveLabel('wxy', 3, 'paren')).toBe('(Y)');
  });
  it('nine degrees, each with a distinct label + ring combination', () => {
    expect(DEGREES).toHaveLength(9);
    const keys = new Set(DEGREES.map((d) => `${d.labels}-${d.ring}`));
    expect(keys.size).toBe(9);
    // the default look (1 2 3 in a ring) is Primary
    expect(DEGREES[degreeOf(undefined, false)].en).toBe('Primary');
    expect(DEGREES[degreeOf('minor', true)].en).toBe('Subminuette');
  });
});

describe('impulse extras', () => {
  it('finds the extended wave and says so', () => {
    // 1 = 10, 3 = 40, 5 = 12
    const a = analyzeWaves('elliott', [100, 110, 104, 144, 134, 146]);
    expect(a.extended).toBe(3);
    expect(a.facts.some((f) => f.includes('คลื่น 3 ยืด'))).toBe(true);
  });
  it('wave 5 extension', () => {
    const a = analyzeWaves('elliott', [100, 110, 104, 120, 114, 150]);
    expect(a.extended).toBe(5);
  });
  it('no extension when the legs are similar', () => {
    expect(analyzeWaves('elliott', [100, 110, 104, 120, 114, 128]).extended).toBeNull();
  });
  it('wave 3 shorter than 1: wave 5 is capped so 3 is not the shortest', () => {
    const a = analyzeWaves('elliott', [100, 120, 110, 128, 124]);
    expect(a.cap).toBeCloseTo(124 + 18, 6);
  });
  it('extended wave 3: wave 5 tends to equal wave 1', () => {
    const a = analyzeWaves('elliott', [100, 110, 104, 144, 134]);
    expect(strong(a).ratio).toBe(1);
    expect(a.facts.some((f) => f.includes('เท่าคลื่น 1'))).toBe(true);
  });
  it('alternation is reported when waves 2 and 4 differ', () => {
    const a = analyzeWaves('elliott', [100, 110, 103.8, 126, 121.6]);
    expect(a.facts.some((f) => f.includes('Alternation'))).toBe(true);
  });
  it('truncated fifth', () => {
    const a = analyzeWaves('elliott', [100, 110, 104, 130, 120, 128]);
    expect(a.truncated).toBe(true);
  });
  it('a deep wave 2 is a note, not a rule break', () => {
    const a = analyzeWaves('elliott', [100, 110, 101]);
    expect(a.issues).toEqual([]);
    expect(a.notes.some((n) => n.wave === 2 && n.text.includes('ลึก'))).toBe(true);
  });
  it('sub-structure of each pattern', () => {
    expect(analyzeWaves('elliott', [100, 110, 104]).structure).toBe('5-3-5-3-5');
    expect(analyzeWaves('abc', [160, 140, 150, 130]).structure).toBe('5-3-5');
    expect(analyzeWaves('abc', [160, 140, 159, 139]).structure).toBe('3-3-5');
  });
});

describe('Fibonacci time', () => {
  it('compares leg durations and projects when the next wave may end', () => {
    // wave 1 takes 10 bars, wave 2 takes 6.18 → ~0.618 of wave 1
    const day = 86400;
    const times = [0, 10, 16.18, 32.36].map((x) => x * day);
    const a = analyzeWaves('elliott', [100, 110, 104, 120], { times });
    expect(a.facts.some((f) => f.includes('เวลา') && f.includes('0.618'))).toBe(true);
    // next is wave 4, measured from wave 2's duration
    const s = a.timeTargets.find((t) => t.strong)!;
    expect(s.time).toBeCloseTo(times[3] + 6.18 * day, 0);
  });
  it('nothing without times', () => {
    expect(analyzeWaves('elliott', [100, 110, 104]).timeTargets).toEqual([]);
  });
});

describe('diagonals', () => {
  it('contracting vs expanding', () => {
    expect(analyzeWaves('elliott', [100, 120, 108, 124, 114, 122], { diagonal: true }).pattern).toBe('diagonal');
    expect(analyzeWaves('elliott', [100, 110, 104, 120, 108, 134], { diagonal: true }).pattern).toBe('expDiagonal');
  });
  it('contracting diagonal: wave 5 longer than wave 3 is a note', () => {
    const a = analyzeWaves('elliott', [100, 120, 108, 124, 114, 140], { diagonal: true });
    expect(a.notes.some((i) => i.wave === 5)).toBe(true);
  });
  it('a finished diagonal points back to where it started', () => {
    const a = analyzeWaves('elliott', [100, 120, 108, 124, 114, 122], { diagonal: true });
    expect(strong(a).price).toBeCloseTo(100, 6);
  });
});

describe('running flat', () => {
  it('B beyond the start, C short of the end of A', () => {
    // A 160→140, B up to 166 (130%), C down only to 146
    const a = analyzeWaves('abc', [160, 140, 166, 146]);
    expect(a.pattern).toBe('running');
    expect(a.notes.some((n) => n.text.includes('Flat มักยาว'))).toBe(false);
  });
  it('an expanded B mentions that it may become a running flat', () => {
    expect(analyzeWaves('abc', [160, 140, 166]).facts.some((f) => f.includes('Running'))).toBe(true);
  });
});

describe('triangles', () => {
  it('contracting: each leg smaller, targets the thrust', () => {
    // wave 4 triangle in an uptrend: A down first
    const a = analyzeWaves('triangle', [150, 130, 146, 134, 143, 137]);
    expect(a.issues).toEqual([]);
    expect(a.pattern).toBe('triangle');
    expect(a.next).toBe('พุ่งออก');
    // thrust up from E by the widest leg (A = 20)
    expect(strong(a).price).toBeCloseTo(137 + 20, 6);
    expect(a.invalid).toBe(134);
    expect(a.invalidSide).toBe(-1);
    expect(a.structure).toBe('3-3-3-3-3');
  });
  it('expanding', () => {
    expect(analyzeWaves('triangle', [140, 136, 143, 131, 147, 126]).pattern).toBe('expTriangle');
  });
  it('barrier: B and D at the same level', () => {
    expect(analyzeWaves('triangle', [150, 130, 146, 134, 146.3, 139]).pattern).toBe('barrier');
  });
  it('running: B goes beyond the start of A', () => {
    expect(analyzeWaves('triangle', [150, 130, 154, 136, 149, 140]).pattern).toBe('runTriangle');
  });
  it('mixed (contracting then expanding) is not a triangle', () => {
    const a = analyzeWaves('triangle', [150, 130, 146, 134, 149]);
    expect(a.issues.some((i) => i.wave === 4)).toBe(true);
  });
  it('projects D while still forming, broken if D passes B', () => {
    const a = analyzeWaves('triangle', [150, 130, 146, 134]);
    expect(a.next).toBe('D');
    expect(a.invalid).toBe(146);
    expect(a.invalidSide).toBe(1);
  });
  it('channel lines A–C and B–D', () => {
    const pts = [150, 130, 146, 134, 143].map((price, i) => ({ time: i, price }));
    const ch = waveChannel('triangle', pts)!;
    expect(ch).toHaveLength(2);
    expect(ch[0][0].price).toBe(130);
    expect(ch[1][1].price).toBe(143);
  });
});

describe('combinations W-X-Y(-X-Z)', () => {
  it('double zigzag: Y goes beyond W with a shallow X', () => {
    const a = analyzeWaves('wxy', [200, 180, 190, 168]);
    expect(a.pattern).toBe('doubleZigzag');
    expect(a.next).toBe('กลับตัว');
    expect(a.invalid).toBe(168);
  });
  it('double three: sideways, deep X', () => {
    expect(analyzeWaves('wxy', [200, 180, 198, 181]).pattern).toBe('doubleThree');
  });
  it('projects Y equal to W from X', () => {
    const a = analyzeWaves('wxy', [200, 180, 190]);
    expect(a.next).toBe('Y');
    expect(strong(a).price).toBeCloseTo(170, 6);
    // back past X = X not finished
    expect(a.invalid).toBe(190);
  });
  it('triple', () => {
    const a = analyzeWaves('wxy', [200, 180, 190, 170, 178, 160]);
    expect(a.pattern).toBe('tripleZigzag');
  });
  it('X more than 138% of W breaks the count', () => {
    expect(analyzeWaves('wxy', [200, 180, 210]).issues.some((i) => i.wave === 2)).toBe(true);
  });
  it('combo names, and a triangle only as the last part', () => {
    expect(comboName(['zigzag', 'flat'])).toBe('Zigzag + Flat');
    expect(comboIssue(['triangle', 'flat'])).toBeTruthy();
    expect(comboIssue(['flat', 'triangle'])).toBeNull();
    expect(comboIssue(['zigzag', 'flat', 'triangle'])).toBeNull();
  });
});
