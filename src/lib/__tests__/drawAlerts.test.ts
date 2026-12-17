import { describe, expect, it } from 'vitest';
import { anchorPrice, zoneAlerts } from '../drawAlerts';
import type { Drawing } from '../../types';

const dr = (type: Drawing['type'], prices: number[]): Drawing => ({
  id: 'x',
  symbol: 'S',
  type,
  points: prices.map((price, i) => ({ time: i * 60, price })),
  color: '#fff',
  updatedAt: 0,
});

describe('drawAlerts', () => {
  it('prices a box edge and Fib levels like the chart draws them', () => {
    expect(anchorPrice(dr('rect', [120, 100]), { edge: 'top' })).toBe(120);
    expect(anchorPrice(dr('rect', [120, 100]), { edge: 'bottom' })).toBe(100);
    // fib from 200 down to 100: level 0 = end, 1 = start
    expect(anchorPrice(dr('fib', [200, 100]), { level: 0 })).toBe(100);
    expect(anchorPrice(dr('fib', [200, 100]), { level: 0.5 })).toBe(150);
    expect(anchorPrice(dr('fibext', [100, 200, 150]), { level: 1 })).toBe(250);
    expect(anchorPrice(dr('trend', [1, 2]), { level: 1 })).toBeNull();
  });

  it('watches the edge the price will cross to get into the zone', () => {
    const z = dr('rect', [100, 120]);
    expect(zoneAlerts(z, 130)).toEqual([{ edge: 'top', direction: 'down', price: 120, enter: true }]);
    expect(zoneAlerts(z, 90)).toEqual([{ edge: 'bottom', direction: 'up', price: 100, enter: true }]);
    expect(zoneAlerts(z, 110).map((a) => `${a.edge}:${a.direction}`)).toEqual(['top:up', 'bottom:down']);
  });
});
