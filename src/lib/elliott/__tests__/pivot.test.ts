import { describe, expect, it } from 'vitest';
import { pivotSide, snapPivot, waveRunOn } from '../index';

describe('pivot magnet for wave points', () => {
  it('a point above its neighbour is a high, below is a low', () => {
    expect(pivotSide(120, 100)).toBe(1);
    expect(pivotSide(90, 100)).toBe(-1);
    // the first point: from the next one
    expect(pivotSide(90, undefined, 100)).toBe(-1);
    expect(pivotSide(100)).toBe(0);
  });
  it('snaps to the highest high / lowest low nearby', () => {
    const bars = [
      { high: 10, low: 8 },
      { high: 12, low: 9 },
      { high: 15, low: 11 },
      { high: 14, low: 7 },
      { high: 11, low: 9 },
      { high: 18, low: 6 },
    ];
    expect(snapPivot(bars, 1, 1)).toBe(2);
    expect(snapPivot(bars, 1, -1)).toBe(3);
    expect(snapPivot(bars, 0, -1, 1)).toBe(0);
    expect(snapPivot(bars, 3, -1)).toBe(5);
    expect(snapPivot(bars, 3, -1, 1)).toBe(3);
    expect(snapPivot(bars, 5, 1)).toBe(5);
  });
});

describe('the last wave going on past its point', () => {
  const pts = [
    { time: 0, price: 100 },
    { time: 10, price: 120 },
    { time: 20, price: 110 },
    { time: 30, price: 140 },
  ];
  const bar = (time: number, high: number, low: number) => ({ time, high, low });
  it('a higher high after wave 3: wave 3 is not over, its point goes to the new high', () => {
    const r = waveRunOn('elliott', pts, [bar(30, 140, 135), bar(31, 145, 138), bar(32, 148, 141), bar(33, 144, 136)]);
    expect(r).toEqual({ label: '3', time: 32, price: 148 });
  });
  it('nothing beyond the point: nothing to say', () => {
    expect(waveRunOn('elliott', pts, [bar(31, 139, 130), bar(32, 138, 125)])).toBeNull();
  });
  it('a broken count is the break, not a run-on', () => {
    // back below the top of wave 1 first, then a new high
    expect(waveRunOn('elliott', pts, [bar(31, 139, 118), bar(32, 150, 140)])).toBeNull();
  });
  it('a lower low after wave 2', () => {
    const r = waveRunOn('elliott', pts.slice(0, 3), [bar(21, 112, 106), bar(22, 111, 108)]);
    expect(r?.label).toBe('2');
    expect(r?.price).toBe(106);
  });
});
