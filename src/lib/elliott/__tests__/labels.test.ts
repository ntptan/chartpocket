import { describe, expect, it } from 'vitest';
import { waveLabel } from '../index';

describe('waveLabel', () => {
  it('style 1: 1 2 3 / A B C (the default)', () => {
    expect(waveLabel('elliott', 3)).toBe('3');
    expect(waveLabel('abc', 2, 'num')).toBe('B');
  });
  it('style 2: i ii iii iv v / a b c', () => {
    expect(['1', '2', '3', '4', '5'].map((_, i) => waveLabel('elliott', i + 1, 'minor'))).toEqual(['i', 'ii', 'iii', 'iv', 'v']);
    expect(waveLabel('abc', 3, 'minor')).toBe('c');
  });
  it('style 3: (1) (2) / (A) (B)', () => {
    expect(waveLabel('elliott', 5, 'paren')).toBe('(5)');
    expect(waveLabel('abc', 1, 'paren')).toBe('(A)');
  });
  it('the starting point stays 0 in every style', () => {
    expect(waveLabel('elliott', 0, 'minor')).toBe('0');
    expect(waveLabel('abc', 0, 'paren')).toBe('0');
  });
});
