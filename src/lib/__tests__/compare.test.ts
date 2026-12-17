import { describe, expect, it } from 'vitest';
import { alignCompare, closeAt, mergeBar } from '../compare';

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

describe('mergeBar / closeAt (live compare)', () => {
  it('replaces the forming bar, appends a new one, ignores older', () => {
    const rows = [{ time: 1, close: 10 }, { time: 2, close: 11 }];
    expect(mergeBar(rows, { time: 2, close: 12 })).toBe(true);
    expect(rows).toEqual([{ time: 1, close: 10 }, { time: 2, close: 12 }]);
    expect(mergeBar(rows, { time: 3, close: 13 })).toBe(true);
    expect(rows.length).toBe(3);
    expect(mergeBar(rows, { time: 1, close: 99 })).toBe(false);
    expect(rows[0].close).toBe(10);
  });
  it('takes the latest close at or before the main bar', () => {
    const rows = [{ time: 1, close: 10 }, { time: 3, close: 13 }];
    expect(closeAt(rows, 0)).toBeNull();
    expect(closeAt(rows, 2)).toBe(10);
    expect(closeAt(rows, 3)).toBe(13);
    expect(closeAt(rows, 9)).toBe(13);
  });
});
