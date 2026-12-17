// Pure geometry for the channel and Fibonacci extension drawings.
export interface P {
  time: number;
  price: number;
}

/** price of the line through a and b at time t (extended both ways; a vertical line keeps a's price) */
export function priceOnLine(a: P, b: P, t: number): number {
  if (b.time === a.time) return a.price;
  return a.price + ((b.price - a.price) * (t - a.time)) / (b.time - a.time);
}

/** parallel channel: how far (in price) the second line sits from the a–b line, set by the third point */
export function channelOffset(a: P, b: P, c: P): number {
  return c.price - priceOnLine(a, b, c.time);
}

export const FIB_EXT_LEVELS = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];

/** trend-based extension: from C, the A→B move times each level */
export function fibExtLevels(a: P, b: P, c: P, levels: number[] = FIB_EXT_LEVELS): { level: number; price: number }[] {
  const move = b.price - a.price;
  return levels.map((level) => ({ level, price: c.price + move * level }));
}
