import { describe, expect, it } from 'vitest';
import { waveBreak } from '../index';

const bar = (time: number, low: number, high: number) => ({ time, open: low, high, low, close: high, volume: 0 });

describe('waveBreak — has price already crossed the level that breaks the count?', () => {
  // up count 0-1-2-3: 100 → 120 → 110 → 150; wave 4 may not go below 120
  const pts = [
    { time: 1, price: 100 },
    { time: 2, price: 120 },
    { time: 3, price: 110 },
    { time: 4, price: 150 },
  ];

  it('null while price stays above the level', () => {
    expect(waveBreak('elliott', pts, [bar(4, 140, 150), bar(5, 125, 140)])).toBeNull();
  });

  it('first bar after the last point that crosses it, plus the extreme since', () => {
    const b = waveBreak('elliott', pts, [bar(3, 90, 115), bar(5, 125, 140), bar(6, 115, 130), bar(7, 100, 118)]);
    expect(b).toEqual({ level: 120, time: 6, extreme: { time: 7, price: 100 } });
  });

  it('bars before the last point do not count', () => {
    expect(waveBreak('elliott', pts, [bar(2, 50, 60), bar(5, 130, 140)])).toBeNull();
  });

  it('down counts break upward', () => {
    const down = [
      { time: 1, price: 100 },
      { time: 2, price: 80 },
      { time: 3, price: 90 },
    ];
    expect(waveBreak('elliott', down, [bar(4, 95, 99)])).toBeNull();
    expect(waveBreak('elliott', down, [bar(4, 95, 101)])).toEqual({ level: 100, time: 4, extreme: { time: 4, price: 101 } });
  });

  it('nothing to break for a finished 1-5 count', () => {
    const done = [...pts, { time: 5, price: 135 }, { time: 6, price: 170 }];
    expect(waveBreak('elliott', done, [bar(7, 0, 1000)])).toBeNull();
  });

  it('A-B-C before C: going back past B breaks it', () => {
    expect(waveBreak('abc', pts.slice(0, 3), [bar(5, 112, 130)])).toBeNull();
    expect(waveBreak('abc', pts.slice(0, 3), [bar(5, 108, 130)])?.level).toBe(110);
  });
});
