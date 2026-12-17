import { describe, expect, it } from 'vitest';
import { channelOffset, FIB_EXT_LEVELS, fibExtLevels, priceOnLine } from '../drawGeom';

describe('drawGeom', () => {
  const a = { time: 0, price: 100 };
  const b = { time: 100, price: 200 };
  it('price on the line through a and b, extended', () => {
    expect(priceOnLine(a, b, 50)).toBe(150);
    expect(priceOnLine(a, b, 200)).toBe(300);
    expect(priceOnLine(a, { time: 0, price: 5 }, 10)).toBe(100);
  });
  it('channel: the third point sets how far the parallel line sits', () => {
    expect(channelOffset(a, b, { time: 50, price: 130 })).toBe(-20);
    expect(channelOffset(a, b, { time: 100, price: 260 })).toBe(60);
  });
  it('fib extension: levels measured from C by the A→B move', () => {
    const lv = fibExtLevels({ time: 0, price: 100 }, { time: 1, price: 150 }, { time: 2, price: 120 });
    expect(lv.map((l) => l.level)).toEqual(FIB_EXT_LEVELS);
    // user-picked levels replace the defaults
    expect(fibExtLevels(a, b, { time: 200, price: 150 }, [1.414])).toEqual([{ level: 1.414, price: 291.4 }]);
    expect(lv.find((l) => l.level === 1)!.price).toBe(170);
    expect(lv.find((l) => l.level === 1.618)!.price).toBeCloseTo(200.9);
    expect(lv.find((l) => l.level === 0)!.price).toBe(120);
    // down move: targets below C
    expect(fibExtLevels({ time: 0, price: 150 }, { time: 1, price: 100 }, { time: 2, price: 130 }).find((l) => l.level === 1)!.price).toBe(80);
  });
});
