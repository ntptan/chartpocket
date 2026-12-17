import { describe, expect, it } from 'vitest';
import { labelledLevels, offscreenLevels, rangeToShow, type MtfLevel } from '../rsiMtfView';

const L = (key: string, price: number, on = false): MtfLevel => ({ key, tf: key.split('|')[0], side: key.endsWith('os') ? 'os' : 'ob', price, on });
const levels = [L('4h|os', 95), L('4h|ob', 104), L('1d|os', 80), L('1d|ob', 130), L('1w|os', 60, false), L('1w|ob', 150)];

describe('RSI หลาย TF on the chart', () => {
  it('labels only the nearest level each side of price, plus any in a zone', () => {
    expect([...labelledLevels(levels, 100)].sort()).toEqual(['4h|ob', '4h|os']);
    const zone = [...levels, L('1M|os', 102, true)];
    expect([...labelledLevels(zone, 100)].sort()).toEqual(['1M|os', '4h|ob', '4h|os']);
    expect([...labelledLevels(levels, null)]).toEqual([]);
  });
  it('points at the nearest level beyond each edge of the view', () => {
    const o = offscreenLevels(levels, 110, 90);
    expect(o.up?.key).toBe('1d|ob');
    expect(o.down?.key).toBe('1d|os');
    expect(offscreenLevels(levels, 200, 10)).toEqual({ up: null, down: null });
  });
  it('a range that keeps the view and adds the level', () => {
    const r = rangeToShow(110, 90, 60);
    expect(r.from).toBeLessThan(60);
    expect(r.to).toBeGreaterThan(110);
    expect(rangeToShow(110, 90, 100)).toEqual({ from: 90 - 1.2, to: 110 + 1.2 });
  });
});
