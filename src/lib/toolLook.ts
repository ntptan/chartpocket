import type { Drawing } from '../types';

/** the style a tool remembers for its next drawing (the last one set in the style card) */
export type Look = Partial<Pick<Drawing, 'color' | 'dash' | 'width' | 'levels' | 'labels' | 'noRing'>>;
export const LOOK_FIELDS = ['color', 'dash', 'width', 'levels', 'labels', 'noRing'] as const;

/** fold a style change into what the tool remembers; a field set to undefined goes back to the default */
export function mergeLook(prev: Look | undefined, p: Partial<Drawing>): Look | undefined {
  const next: Record<string, unknown> = { ...prev };
  let touched = false;
  for (const k of LOOK_FIELDS)
    if (k in p) {
      touched = true;
      if (p[k] === undefined) delete next[k];
      else next[k] = p[k];
    }
  if (!touched) return prev;
  return Object.keys(next).length ? (next as Look) : undefined;
}
