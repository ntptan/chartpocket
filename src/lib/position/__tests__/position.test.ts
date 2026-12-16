import { describe, expect, it } from 'vitest';
import { defaultPosition, positionOutcome, positionStats } from '..';

describe('positionStats', () => {
  it('long: risk, reward, R:R and size from the money at risk', () => {
    const s = positionStats('long', 100, 95, 115, 200);
    expect(s.riskPct).toBeCloseTo(5);
    expect(s.rewardPct).toBeCloseTo(15);
    expect(s.rr).toBeCloseTo(3);
    expect(s.qty).toBeCloseTo(40); // 200 / (100 - 95)
    expect(s.cost).toBeCloseTo(4000);
    expect(s.profit).toBeCloseTo(600);
    expect(s.valid).toBe(true);
  });
  it('short mirrors it', () => {
    const s = positionStats('short', 100, 104, 90);
    expect(s.riskPct).toBeCloseTo(4);
    expect(s.rewardPct).toBeCloseTo(10);
    expect(s.rr).toBeCloseTo(2.5);
    expect(s.qty).toBeUndefined();
    expect(s.valid).toBe(true);
  });
  it('a stop on the wrong side is invalid', () => {
    expect(positionStats('long', 100, 105, 120).valid).toBe(false);
    expect(positionStats('short', 100, 95, 90).valid).toBe(false);
  });
});

describe('defaultPosition', () => {
  it('stop 1.5 × average range away, target at 2R, 20 bars wide', () => {
    const p = defaultPosition('long', { time: 1000, price: 100 }, 2, 60);
    expect(p[0]).toEqual({ time: 1000, price: 100 });
    expect(p[1]).toEqual({ time: 1000 + 20 * 60, price: 97 });
    expect(p[2]).toEqual({ time: 1000 + 20 * 60, price: 106 });
    const s = defaultPosition('short', { time: 0, price: 100 }, 2, 60);
    expect(s[1].price).toBe(103);
    expect(s[2].price).toBe(94);
  });
});

describe('positionOutcome', () => {
  const bar = (time: number, high: number, low: number) => ({ time, open: low, high, low, close: high, volume: 0 });
  it('which level the price reached first after the entry', () => {
    const bars = [bar(0, 101, 99), bar(60, 103, 98), bar(120, 116, 102)];
    expect(positionOutcome('long', 0, 300, 100, 95, 115, bars)).toEqual({ result: 'target', time: 120 });
    expect(positionOutcome('long', 0, 300, 100, 98.5, 115, bars)).toEqual({ result: 'stop', time: 60 });
    expect(positionOutcome('long', 0, 100, 100, 95, 115, bars)).toEqual({ result: 'open' });
  });
  it('waits for the entry price to be touched first', () => {
    const bars = [bar(0, 110, 105), bar(60, 120, 108), bar(120, 109, 99)];
    // entry 100 only reached at t=120
    expect(positionOutcome('long', 0, 300, 100, 95, 115, bars)).toEqual({ result: 'open' });
    expect(positionOutcome('long', 0, 300, 112, 100, 130, bars).result).toBe('stop');
    expect(positionOutcome('long', 0, 50, 90, 85, 95, bars)).toEqual({ result: 'waiting' });
  });
  it('short', () => {
    const bars = [bar(0, 101, 99), bar(60, 100, 89)];
    expect(positionOutcome('short', 0, 300, 100, 104, 90, bars)).toEqual({ result: 'target', time: 60 });
  });
});
