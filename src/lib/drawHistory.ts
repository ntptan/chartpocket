// Undo / redo for drawings: each step keeps the versions of the drawings it touched, as they were before.
// Pure: the store keeps the stacks. Undone deletes come back and undone adds are soft-deleted, always with a
// fresh updatedAt so sync sends the change to the other devices.
import type { Drawing } from '../types';

export interface HistEntry {
  symbol: string;
  ids: string[];
  /** each id's drawing before the step (null = it did not exist yet) */
  before: (Drawing | null)[];
}

export function record(drawings: Drawing[], ids: string[], symbol: string): HistEntry {
  return { symbol, ids, before: ids.map((id) => drawings.find((d) => d.id === id) ?? null) };
}

/** Puts the entry's drawings back; returns the new list and the entry that undoes this (for redo). */
export function applyEntry(drawings: Drawing[], e: HistEntry, now: number): { drawings: Drawing[]; inverse: HistEntry } {
  const inverse = record(drawings, e.ids, e.symbol);
  let out = drawings;
  e.ids.forEach((id, i) => {
    const want = e.before[i];
    const cur = out.find((d) => d.id === id);
    if (!want) {
      if (cur) out = out.map((d) => (d.id === id ? { ...d, deletedAt: now, updatedAt: now } : d));
      return;
    }
    const { deletedAt, ...rest } = want;
    const next: Drawing = { ...rest, ...(deletedAt ? { deletedAt: now } : {}), updatedAt: now };
    out = cur ? out.map((d) => (d.id === id ? next : d)) : [...out, next];
  });
  return { drawings: out, inverse };
}
