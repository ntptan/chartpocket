import { describe, expect, it } from 'vitest';
import { canFire, crossed, evaluateAlert, inQuietHours, type EAlert } from '..';

const base = (p: Partial<EAlert>): EAlert => ({
  id: 'a',
  symbol: 'US:AAPL',
  type: 'price',
  params: {},
  repeat: 'once',
  active: true,
  ...p,
});
const now = 1_800_000_000_000;

describe('crossed', () => {
  it('detects crossing up/down and touching', () => {
    expect(crossed(99, 101, 100, 'up')).toBe(true);
    expect(crossed(99, 100, 100, 'up')).toBe(true);
    expect(crossed(101, 102, 100, 'up')).toBe(false);
    expect(crossed(101, 99, 100, 'down')).toBe(true);
    expect(crossed(undefined, 101, 100, 'up')).toBe(true);
  });
});

describe('canFire', () => {
  it('respects once, cooldown, expiry and active', () => {
    expect(canFire(base({ lastTriggeredAt: now - 1 }), now)).toBe(false);
    expect(canFire(base({ repeat: 'every', cooldownMin: 30, lastTriggeredAt: now - 10 * 60_000 }), now)).toBe(false);
    expect(canFire(base({ repeat: 'every', cooldownMin: 30, lastTriggeredAt: now - 31 * 60_000 }), now)).toBe(true);
    expect(canFire(base({ expiresAt: now - 1 }), now)).toBe(false);
    expect(canFire(base({ active: false }), now)).toBe(false);
  });
});

describe('evaluateAlert', () => {
  it('price alert fires once when crossing', () => {
    const a = base({ params: { price: 150, direction: 'up' }, lastPrice: 149 });
    const r = evaluateAlert(a, { price: 151, now });
    expect(r.fire).toBe(true);
    expect(r.lastPrice).toBe(151);
    expect(evaluateAlert({ ...a, lastPrice: 151 }, { price: 152, now }).fire).toBe(false);
  });

  it('avg_cost −10% fires below the level', () => {
    const a = base({ type: 'avg_cost', params: { pct: -10 }, lastPrice: 95 });
    expect(evaluateAlert(a, { price: 89, avgCost: 100, now }).fire).toBe(true);
    expect(evaluateAlert(a, { price: 91, avgCost: 100, now }).fire).toBe(false);
  });

  it('day_change fires when the threshold is first exceeded', () => {
    const a = base({ type: 'day_change', params: { pct: 5 }, lastPrice: 103 });
    expect(evaluateAlert(a, { price: 94, refPrice: 100, now }).fire).toBe(true);
    expect(evaluateAlert({ ...a, lastPrice: 106 }, { price: 107, refPrice: 100, now }).fire).toBe(false);
  });

  it('trailing tracks the peak and fires on drawdown', () => {
    const a = base({ type: 'trailing', params: { pct: 8 }, peakPrice: 100 });
    const up = evaluateAlert(a, { price: 120, now });
    expect(up.peakPrice).toBe(120);
    expect(up.fire).toBe(false);
    const down = evaluateAlert({ ...a, peakPrice: 120 }, { price: 110, now });
    expect(down.fire).toBe(true);
  });

  it('indicator RSI below 30 and EMA cross', () => {
    const rsiA = base({ type: 'indicator', params: { indicator: 'rsi', below: 30 } });
    expect(evaluateAlert(rsiA, { rsi: [32, 29], now }).fire).toBe(true);
    expect(evaluateAlert(rsiA, { rsi: [28, 27], now }).fire).toBe(false);
    const emaA = base({ type: 'indicator', params: { indicator: 'ema_cross', fast: 50, slow: 200 } });
    expect(evaluateAlert(emaA, { emaFast: [9, 11], emaSlow: [10, 10], now }).fire).toBe(true);
  });

  it('portfolio P/L amount', () => {
    const a = base({ symbol: null, type: 'portfolio', params: { amount: -500 }, lastPrice: -400 });
    const r = evaluateAlert(a, { portfolioPnl: -520, now });
    expect(r.fire).toBe(true);
    expect(r.lastPrice).toBe(-520);
  });

  it('market open fires inside a 2-minute window', () => {
    const a = base({ symbol: null, type: 'market', params: { minutesBefore: 5 } });
    expect(evaluateAlert(a, { minutesToOpen: 5, now }).fire).toBe(true);
    expect(evaluateAlert(a, { minutesToOpen: 4, now }).fire).toBe(true);
    expect(evaluateAlert(a, { minutesToOpen: 3, now }).fire).toBe(false);
    expect(evaluateAlert(a, { minutesToOpen: 10, now }).fire).toBe(false);
  });
});

describe('inQuietHours', () => {
  it('handles overnight windows', () => {
    expect(inQuietHours(23 * 60 + 30, 23 * 60, 7 * 60)).toBe(true);
    expect(inQuietHours(6 * 60, 23 * 60, 7 * 60)).toBe(true);
    expect(inQuietHours(12 * 60, 23 * 60, 7 * 60)).toBe(false);
    expect(inQuietHours(12 * 60, null, null)).toBe(false);
  });
});

import { marketSession, minutesToOpen } from '../../data/marketClock';
describe('market clock', () => {
  it('knows regular hours, weekends and holidays', () => {
    // 2026-12-15 Tue 10:00 ET = 15:00 UTC
    expect(marketSession(Date.UTC(2026, 11, 15, 15, 0))).toBe('open');
    expect(marketSession(Date.UTC(2026, 11, 15, 13, 0))).toBe('pre');
    expect(marketSession(Date.UTC(2026, 11, 15, 22, 0))).toBe('post');
    expect(marketSession(Date.UTC(2026, 11, 19, 15, 0))).toBe('closed'); // Saturday
    expect(marketSession(Date.UTC(2026, 11, 25, 15, 0))).toBe('closed'); // Christmas
  });
  it('minutes to open', () => {
    expect(minutesToOpen(Date.UTC(2026, 11, 15, 14, 25))).toBe(5); // 9:25 ET
    expect(minutesToOpen(Date.UTC(2026, 11, 15, 15, 0))).toBe(-30);
    // Friday 17:00 ET → Monday 09:30 ET = 3 days − 7.5 h
    expect(minutesToOpen(Date.UTC(2026, 11, 18, 22, 0))).toBe(3 * 1440 - 450);
  });
});
