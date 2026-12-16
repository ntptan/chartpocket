import { describe, expect, it } from 'vitest';
import { analyzeWaves, waveName } from '../index';

const name = (kind: Parameters<typeof analyzeWaves>[0], p: number[], opts = {}) => waveName(kind, analyzeWaves(kind, p, opts), opts);

describe('waveName: what is being counted', () => {
  it('impulse with its extension', () => {
    expect(name('elliott', [100, 110, 104])).toBe('Impulse');
    expect(name('elliott', [100, 110, 104, 144, 134, 146])).toBe('Impulse · Wave 3 Extension');
    expect(name('elliott', [100, 110, 104, 120, 114, 150])).toBe('Impulse · Wave 5 Extension');
    expect(name('elliott', [100, 110, 104, 144, 134])).toBe('Impulse · Wave 3 Extension');
  });
  it('truncated fifth', () => {
    expect(name('elliott', [100, 110, 104, 130, 120, 128])).toBe('Impulse · Truncated 5th');
  });
  it('diagonals: leading / ending, contracting / expanding', () => {
    const c = [100, 120, 108, 124, 114, 122];
    expect(name('elliott', c, { diagonal: true })).toBe('Contracting Diagonal');
    expect(name('elliott', c, { diagonal: true, role: 'leading' })).toBe('Leading Diagonal (Contracting)');
    expect(name('elliott', [100, 110, 104, 120, 108, 134], { diagonal: true, role: 'ending' })).toBe('Ending Diagonal (Expanding)');
  });
  it('flats and zigzag', () => {
    expect(name('abc', [160, 140, 150, 130])).toBe('Zigzag');
    expect(name('abc', [160, 140, 159, 139])).toBe('Regular Flat');
    expect(name('abc', [160, 140, 166, 135])).toBe('Expanded Flat');
    expect(name('abc', [160, 140, 166, 146])).toBe('Running Flat');
  });
  it('triangles', () => {
    expect(name('triangle', [150, 130, 146, 134, 143, 137])).toBe('Contracting Triangle');
    expect(name('triangle', [150, 130, 154, 136, 149, 140])).toBe('Running Triangle');
    expect(name('triangle', [150, 130, 146, 134, 146.3, 139])).toBe('Barrier Triangle');
    expect(name('triangle', [140, 136, 143, 131, 147, 126])).toBe('Expanding Triangle');
  });
  it('combinations, with their parts', () => {
    expect(name('wxy', [200, 180, 190, 168])).toBe('Double Zigzag');
    expect(name('wxy', [200, 180, 198, 181], { parts: ['flat', 'triangle'] })).toBe('Double Three (Flat + Triangle)');
  });
});

describe('leading diagonal targets', () => {
  it('a finished leading diagonal expects a deep wave 2, not a return to its start', () => {
    const a = analyzeWaves('elliott', [100, 120, 108, 124, 114, 122], { diagonal: true, role: 'leading' });
    expect(a.next).toBe('2');
    const s = a.targets.find((t) => t.strong)!;
    expect(s.price).toBeCloseTo(122 - 0.618 * 22, 6);
    // wave 2 may not go below the start of the diagonal (= start of wave 1)
    expect(a.invalid).toBe(100);
  });
});
