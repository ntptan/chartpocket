import { fibExtLevels } from './drawGeom';
import type { Drawing } from '../types';

/** what a zone / Fibonacci alert watches on its drawing: a box edge or a Fib level (kept in the alert's params) */
export interface Anchor {
  edge?: 'top' | 'bottom';
  level?: number;
}

/** the price an anchored alert sits at, for where the drawing is now (null = the drawing no longer has it) */
export function anchorPrice(d: Drawing, k: Anchor): number | null {
  const [a, b, c] = d.points;
  if (!a || !b) return null;
  if (d.type === 'rect' && k.edge) return k.edge === 'top' ? Math.max(a.price, b.price) : Math.min(a.price, b.price);
  if (k.level == null) return null;
  // same formulas the chart draws with
  if (d.type === 'fib') return b.price + (a.price - b.price) * k.level;
  if (d.type === 'fibext' && c) return fibExtLevels(a, b, c, [k.level])[0].price;
  return null;
}

/**
 * Alerts for "price comes into the zone": from above, the top edge on the way down; from below, the bottom edge on
 * the way up; already inside, both edges on the way out.
 */
export function zoneAlerts(d: Drawing, last: number): { edge: 'top' | 'bottom'; direction: 'up' | 'down'; price: number; enter: boolean }[] {
  const top = anchorPrice(d, { edge: 'top' });
  const bottom = anchorPrice(d, { edge: 'bottom' });
  if (top == null || bottom == null) return [];
  if (last > top) return [{ edge: 'top', direction: 'down', price: top, enter: true }];
  if (last < bottom) return [{ edge: 'bottom', direction: 'up', price: bottom, enter: true }];
  return [
    { edge: 'top', direction: 'up', price: top, enter: false },
    { edge: 'bottom', direction: 'down', price: bottom, enter: false },
  ];
}
