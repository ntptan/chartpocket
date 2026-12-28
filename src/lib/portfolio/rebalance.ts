// Target allocation: how far each holding is from its target, and how to split new money (buy only).

export interface RebalanceRow {
  symbol: string;
  value: number;
  /** % of today's value */
  now: number;
  /** target % (0 when none set) */
  target: number;
  /** suggested buy from the new money */
  buy: number;
}

export function rebalance(holdings: { symbol: string; value: number }[], targets: Record<string, number>, cash: number) {
  const value: Record<string, number> = {};
  for (const h of holdings) value[h.symbol] = (value[h.symbol] ?? 0) + Math.max(0, h.value);
  for (const s of Object.keys(targets)) value[s] ??= 0;
  const total = Object.values(value).reduce((a, v) => a + v, 0);
  const money = Math.max(0, cash) || 0;
  const after = total + money;
  const gaps: Record<string, number> = {};
  let need = 0;
  for (const s of Object.keys(value)) {
    const g = ((targets[s] ?? 0) / 100) * after - value[s];
    if (g > 0) {
      gaps[s] = g;
      need += g;
    }
  }
  // shortfalls first; spread in proportion when the money doesn't cover them all
  const k = need > money ? money / need : 1;
  const rows: RebalanceRow[] = Object.keys(value).map((s) => ({
    symbol: s,
    value: value[s],
    now: total ? (value[s] / total) * 100 : 0,
    target: targets[s] ?? 0,
    buy: (gaps[s] ?? 0) * k,
  }));
  rows.sort((a, b) => b.target - a.target || b.value - a.value);
  const set = rows.filter((r) => targets[r.symbol] != null);
  const drift = set.length && total ? Math.max(...set.map((r) => Math.abs(r.now - r.target))) : 0;
  return { rows, drift, total };
}
