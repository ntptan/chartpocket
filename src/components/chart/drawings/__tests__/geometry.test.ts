import { describe, expect, it } from 'vitest';
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts';
import { Geometry } from '../DrawingsPrimitive';

// lightweight-charts 5.4 answers 0 for a fractional logical index: mimic that
const chart = {
  timeScale: () => ({ logicalToCoordinate: (l: number) => (Number.isInteger(l) ? 100 + l * 10 : 0) }),
} as unknown as IChartApi;
const series = {} as ISeriesApi<SeriesType>;
const W = 604800;
const D = 86400;
// weekly bars
const bars = Array.from({ length: 10 }, (_, i) => ({ time: i * W, open: 1, high: 1, low: 1, close: 1, volume: 0 }));
const g = new Geometry(chart, series, () => bars, () => W);

describe('Geometry.x', () => {
  it('a time on a bar', () => {
    expect(g.x(3 * W)).toBe(130);
  });
  it('a time between two bars (a daily point on a weekly chart) lands between them, not at 0', () => {
    expect(g.x(3 * W + 3.5 * D)).toBeCloseTo(135);
  });
  it('before the first bar and after the last bar extrapolate', () => {
    expect(g.x(-1.5 * W)).toBeCloseTo(85);
    expect(g.x(9 * W + 2.5 * W)).toBeCloseTo(215);
  });
});
