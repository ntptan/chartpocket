// Long / short position tool: pure maths for the planned trade drawn on the chart.
export type PositionKind = 'long' | 'short';

export interface PositionStats {
  /** stop / target on the right side of the entry */
  valid: boolean;
  riskPct: number;
  rewardPct: number;
  /** reward ÷ risk */
  rr: number;
  /** with a money-at-risk amount: shares to buy, their cost, and the profit at the target */
  qty?: number;
  cost?: number;
  profit?: number;
}

export function positionStats(kind: PositionKind, entry: number, stop: number, target: number, riskAmount?: number): PositionStats {
  const sign = kind === 'long' ? 1 : -1;
  const risk = (entry - stop) * sign;
  const reward = (target - entry) * sign;
  const s: PositionStats = {
    valid: risk > 0 && reward > 0,
    riskPct: (Math.abs(entry - stop) / entry) * 100,
    rewardPct: (Math.abs(target - entry) / entry) * 100,
    rr: risk > 0 ? reward / risk : 0,
  };
  if (riskAmount && riskAmount > 0 && risk > 0) {
    s.qty = riskAmount / risk;
    s.cost = s.qty * entry;
    s.profit = s.qty * reward;
  }
  return s;
}

/** a fresh position: stop 1.5 × the average bar range away, target at 2R, 20 bars wide */
export function defaultPosition(kind: PositionKind, at: { time: number; price: number }, avgRange: number, barSec: number) {
  const sign = kind === 'long' ? 1 : -1;
  const r = avgRange * 1.5 || at.price * 0.02;
  const end = at.time + 20 * barSec;
  return [
    { time: at.time, price: at.price },
    { time: end, price: at.price - sign * r },
    { time: end, price: at.price + sign * 2 * r },
  ];
}

export type PositionOutcome = { result: 'target' | 'stop'; time: number } | { result: 'open' } | { result: 'waiting' };

/**
 * What the price did inside the box: first the entry must be touched, then whichever of stop / target
 * came first (a bar touching both counts as the stop — the cautious reading).
 */
export function positionOutcome(
  kind: PositionKind,
  from: number,
  to: number,
  entry: number,
  stop: number,
  target: number,
  bars: { time: number; high: number; low: number }[],
): PositionOutcome {
  let inTrade = false;
  for (const b of bars) {
    if (b.time < from || b.time > to) continue;
    if (!inTrade) {
      if (b.low <= entry && b.high >= entry) inTrade = true;
      else continue;
    }
    const hitStop = kind === 'long' ? b.low <= stop : b.high >= stop;
    const hitTarget = kind === 'long' ? b.high >= target : b.low <= target;
    if (hitStop) return { result: 'stop', time: b.time };
    if (hitTarget) return { result: 'target', time: b.time };
  }
  return inTrade ? { result: 'open' } : { result: 'waiting' };
}
