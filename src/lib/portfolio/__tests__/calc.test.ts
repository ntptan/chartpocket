import { describe, expect, it } from 'vitest';
import { averageIn, qtyToReachAvg, sellPnl } from '../calc';

describe('averageIn', () => {
  it('averages down', () => {
    const r = averageIn(10, 100, 10, 80);
    expect(r.qty).toBe(20);
    expect(r.avgCost).toBe(90);
    expect(r.totalCost).toBe(1800);
    expect(r.avgChangePct).toBeCloseTo(-10);
  });
  it('includes the fee in the cost', () => {
    expect(averageIn(0, 0, 4, 25, 2).avgCost).toBe(25.5);
  });
});

describe('qtyToReachAvg', () => {
  it('finds the quantity that lands on the target average', () => {
    const x = qtyToReachAvg(10, 100, 80, 90)!;
    expect(x).toBeCloseTo(10);
    expect(averageIn(10, 100, x, 80).avgCost).toBeCloseTo(90);
  });
  it('is null when the target is out of reach', () => {
    expect(qtyToReachAvg(10, 100, 95, 90)).toBeNull();
    expect(qtyToReachAvg(10, 100, 80, 110)).toBeNull();
  });
});

describe('sellPnl', () => {
  it('uses the average cost', () => {
    expect(sellPnl(50, 2, 60, 1)).toEqual({ pnl: 19, pct: 19 });
  });
});
