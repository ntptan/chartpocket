// Small "what if" helpers for the portfolio screens. Pure, average-cost method (same as computePortfolio).

export interface AverageIn {
  qty: number;
  avgCost: number;
  totalCost: number;
  /** % change of the average cost vs before (negative = average came down) */
  avgChangePct: number;
}

/** Buying `addQty` more at `addPrice` (+ fee) on top of a position of `qty` @ `avgCost`. */
export function averageIn(qty: number, avgCost: number, addQty: number, addPrice: number, fee = 0): AverageIn {
  const totalCost = qty * avgCost + addQty * addPrice + fee;
  const newQty = qty + addQty;
  const avg = newQty > 0 ? totalCost / newQty : 0;
  return { qty: newQty, avgCost: avg, totalCost, avgChangePct: avgCost > 0 ? ((avg - avgCost) / avgCost) * 100 : 0 };
}

/** How many more units at `price` bring the average down to `target`. null when impossible. */
export function qtyToReachAvg(qty: number, avgCost: number, price: number, target: number): number | null {
  // (qty*avg + x*price) / (qty + x) = target  →  x = qty*(avg - target) / (target - price)
  if (!(target > price) || !(target < avgCost)) return null;
  return (qty * (avgCost - target)) / (target - price);
}

/** Profit of selling `sellQty` at `price` with the average-cost method. */
export function sellPnl(avgCost: number, sellQty: number, price: number, fee = 0): { pnl: number; pct: number } {
  const pnl = (price - avgCost) * sellQty - fee;
  const basis = avgCost * sellQty;
  return { pnl, pct: basis > 0 ? (pnl / basis) * 100 : 0 };
}
