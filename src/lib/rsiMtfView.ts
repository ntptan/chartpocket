// What "RSI หลาย TF" shows on the chart: up to 8 levels (4 timeframes × oversold / overbought) would
// bury the price axis, so only the levels that matter now get a label; and when the nearest ones are
// off screen, which to point at.

export interface MtfLevel {
  /** e.g. "1d|os" */
  key: string;
  /** "1D" */
  tf: string;
  side: 'os' | 'ob';
  price: number;
  /** price is in this zone now: the line marks where it leaves */
  on: boolean;
}

/** keys that get an axis label + title: levels in a zone, and the nearest level under / over price */
export function labelledLevels(levels: MtfLevel[], price: number | null): Set<string> {
  const out = new Set(levels.filter((l) => l.on).map((l) => l.key));
  if (price == null) return out;
  const below = levels.filter((l) => !l.on && l.price < price).sort((a, b) => b.price - a.price)[0];
  const above = levels.filter((l) => !l.on && l.price > price).sort((a, b) => a.price - b.price)[0];
  if (below) out.add(below.key);
  if (above) out.add(above.key);
  return out;
}

/** nearest level above the visible top and below the visible bottom (null = none / already in view) */
export function offscreenLevels(levels: MtfLevel[], top: number, bottom: number): { up: MtfLevel | null; down: MtfLevel | null } {
  const up = levels.filter((l) => l.price > top).sort((a, b) => a.price - b.price)[0] ?? null;
  const down = levels.filter((l) => l.price < bottom).sort((a, b) => b.price - a.price)[0] ?? null;
  return { up, down };
}

/** price range that keeps the current view and also shows `price`, with a little room */
export function rangeToShow(top: number, bottom: number, price: number): { from: number; to: number } {
  const lo = Math.min(bottom, price);
  const hi = Math.max(top, price);
  const pad = (hi - lo) * 0.06;
  return { from: lo - pad, to: hi + pad };
}
