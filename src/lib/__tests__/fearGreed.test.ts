import { describe, expect, it } from 'vitest';
import { fngAgo, fngZone } from '../data/fearGreed';

describe('fear & greed', () => {
  it('bands', () => {
    expect([0, 24, 25, 46, 47, 54, 55, 75, 76, 100].map(fngZone)).toEqual([
      'xfear', 'xfear', 'fear', 'fear', 'neutral', 'neutral', 'greed', 'greed', 'xgreed', 'xgreed',
    ]);
  });
  it('value n days ago', () => {
    const D = 86400;
    const h = [0, 1, 2, 7, 30].map((d) => ({ value: 50 + d, time: 100 * D - d * D }));
    expect(fngAgo(h, 1)).toBe(51);
    expect(fngAgo(h, 7)).toBe(57);
    expect(fngAgo(h, 6)).toBe(57); // missing day 6: next older
    expect(fngAgo(h, 31)).toBeNull();
    expect(fngAgo([], 1)).toBeNull();
  });
});
