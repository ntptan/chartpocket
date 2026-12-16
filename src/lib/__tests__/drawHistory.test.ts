import { describe, expect, it } from 'vitest';
import { applyEntry, record } from '../drawHistory';
import type { Drawing } from '../../types';

const d = (id: string, price: number, extra: Partial<Drawing> = {}): Drawing => ({
  id,
  symbol: 'X',
  type: 'hline',
  points: [{ time: 1, price }],
  color: '#fff',
  updatedAt: 1,
  ...extra,
});

describe('drawing history', () => {
  it('undoes a move and redoes it', () => {
    const before = [d('a', 10)];
    const e = record(before, ['a'], 'X');
    const after = [d('a', 20, { updatedAt: 2 })];
    const u = applyEntry(after, e, 100);
    expect(u.drawings[0].points[0].price).toBe(10);
    // restored copies are newer, so sync sends them
    expect(u.drawings[0].updatedAt).toBe(100);
    const r = applyEntry(u.drawings, u.inverse, 200);
    expect(r.drawings[0].points[0].price).toBe(20);
  });
  it('undoing an add deletes it (softly, for sync); redo brings it back', () => {
    const e = record([], ['n'], 'X');
    expect(e.before).toEqual([null]);
    const u = applyEntry([d('n', 5)], e, 50);
    expect(u.drawings[0].deletedAt).toBe(50);
    const r = applyEntry(u.drawings, u.inverse, 60);
    expect(r.drawings[0].deletedAt).toBeUndefined();
    expect(r.drawings[0].updatedAt).toBe(60);
  });
  it('undoing a delete restores it', () => {
    const e = record([d('a', 10)], ['a'], 'X');
    const u = applyEntry([d('a', 10, { deletedAt: 9, updatedAt: 9 })], e, 70);
    expect(u.drawings[0].deletedAt).toBeUndefined();
  });
  it('several drawings in one step (delete all)', () => {
    const list = [d('a', 1), d('b', 2)];
    const e = record(list, ['a', 'b'], 'X');
    const gone = list.map((x) => ({ ...x, deletedAt: 5 }));
    const u = applyEntry(gone, e, 80);
    expect(u.drawings.every((x) => !x.deletedAt)).toBe(true);
  });
});
