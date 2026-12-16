import { describe, expect, it } from 'vitest';
import { alignCompare } from '../compare';

const row = (time: number, close: number) => ({ time, open: close, high: close, low: close, close, volume: 0 });

describe('alignCompare', () => {
  it('one value per main bar: the other symbol\'s last close at or before it', () => {
    const main = [100, 200, 300, 400];
    const other = [row(90, 1), row(250, 2), row(260, 3), row(500, 9)];
    expect(alignCompare(main, other)).toEqual([
      { time: 100, value: 1 },
      { time: 200, value: 1 },
      { time: 300, value: 3 },
      { time: 400, value: 3 },
    ]);
  });
  it('main bars before the other symbol has data get nothing (no extra times on the chart)', () => {
    expect(alignCompare([100, 200], [row(150, 5)])).toEqual([{ time: 200, value: 5 }]);
    expect(alignCompare([100], [])).toEqual([]);
  });
});
