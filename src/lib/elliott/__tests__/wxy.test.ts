import { describe, expect, it } from 'vitest';
import { guessPart, suggestionParts, suggestWaves, whereNow } from '../suggest';
import { noisyPath } from './gen';

// a rally, then a double zigzag down: W (a-b-c), X (a-b-c up), Y (a-b-c) about as long as W
const dz: [number, number][] = [
  [0, 60], [40, 100],
  [55, 85], [63, 92], [80, 76], // W
  [90, 86], [95, 82], [105, 90], // X
  [120, 78], [128, 84], [145, 66], // Y
  [149, 67.5],
];

describe('wave assist: W-X-Y', () => {
  it('guesses what a leg is made of: zigzag (B short) vs flat (B near A)', () => {
    const zz = noisyPath([[0, 100], [20, 80], [30, 90], [50, 70]], 3, 0.001);
    expect(guessPart(zz, 0, zz.length - 1)).toBe('zigzag');
    const fl = noisyPath([[0, 100], [20, 80], [40, 99], [60, 78]], 3, 0.001);
    expect(guessPart(fl, 0, fl.length - 1)).toBe('flat');
  });

  it('proposes a double zigzag (as the count or the other reading) with its parts', () => {
    const b = noisyPath(dz, 7, 0.002);
    const list = suggestWaves(b, 6);
    const hit = list.find((s) => s.kind === 'wxy' || s.alt === 'wxy' || s.parent?.kind === 'wxy' || s.parentAlt === 'wxy');
    expect(hit, JSON.stringify(list.map((s) => [s.kind, s.alt, s.points.length]))).toBeTruthy();
    // whichever way it came, reading it as W-X-Y carries the parts
    const s = hit!;
    const big = s.parent?.kind === 'wxy' ? s.parent : s.parentAlt === 'wxy' ? { ...s.parent!, kind: 'wxy' as const, combo: s.parentAltCombo } : null;
    const w = s.kind === 'wxy' ? s : s.alt === 'wxy' ? { ...s, kind: 'wxy' as const, combo: s.altCombo } : null;
    const combo = (big ?? w)!.combo;
    expect(combo).toEqual(['zigzag', 'zigzag']);
    if (w) {
      expect(suggestionParts(w).at(-1)!.parts).toEqual(['zigzag', 'zigzag']);
      expect(whereNow(w).title).toMatch(/W–X–Y/);
    }
    if (big) expect(whereNow({ ...s, parent: big }).title).toMatch(/W–X–Y/);
  });
});
