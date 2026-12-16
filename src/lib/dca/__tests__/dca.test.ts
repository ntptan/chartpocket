import { describe, expect, it } from 'vitest';
import { coveredRound, daysLate, historicalCagr, isDueOn, nextDue, pendingRound, projectDca, shouldRemind, type DcaSchedule } from '..';

const monthly: DcaSchedule = { frequency: 'monthly', day: 25, remindTime: '09:00', startDate: '2026-01-01', active: true };

describe('schedule', () => {
  it('monthly rounds fall on the day, clamped to short months', () => {
    expect(isDueOn(monthly, '2026-03-25')).toBe(true);
    expect(isDueOn(monthly, '2026-03-24')).toBe(false);
    const p31 = { ...monthly, day: 31 };
    expect(isDueOn(p31, '2026-02-28')).toBe(true);
    expect(isDueOn(p31, '2026-04-30')).toBe(true);
  });
  it('weekly rounds fall on the weekday', () => {
    const w: DcaSchedule = { ...monthly, frequency: 'weekly', day: 1 }; // Monday
    expect(isDueOn(w, '2026-12-14')).toBe(true);
    expect(isDueOn(w, '2026-12-15')).toBe(false);
  });
  it('nothing before the start date', () => {
    expect(isDueOn({ ...monthly, startDate: '2026-04-01' }, '2026-03-25')).toBe(false);
    expect(nextDue(monthly, '2026-03-26')).toBe('2026-04-25');
  });
  it('a round stays pending until done', () => {
    expect(pendingRound(monthly, '2026-03-27')).toBe('2026-03-25');
    expect(pendingRound({ ...monthly, lastDoneOn: '2026-03-25' }, '2026-03-27')).toBeNull();
    expect(pendingRound(monthly, '2026-03-20')).toBe('2026-02-25');
    expect(pendingRound({ ...monthly, active: false }, '2026-03-25')).toBeNull();
  });
  it('reminds once, after the reminder time', () => {
    expect(shouldRemind(monthly, '2026-03-25', 8 * 60)).toBe(false);
    expect(shouldRemind(monthly, '2026-03-25', 9 * 60)).toBe(true);
    expect(shouldRemind({ ...monthly, lastRemindedOn: '2026-03-25' }, '2026-03-25', 10 * 60)).toBe(false);
    expect(shouldRemind({ ...monthly, lastDoneOn: '2026-03-25' }, '2026-03-25', 10 * 60)).toBe(false);
  });
  it('keeps reminding every day until the round is bought or skipped', () => {
    // due on the 25th, not bought: remind on the 26th, the 2nd of next month…
    expect(shouldRemind(monthly, '2026-03-26', 9 * 60)).toBe(true);
    expect(shouldRemind(monthly, '2026-04-02', 9 * 60)).toBe(true);
    expect(shouldRemind({ ...monthly, lastRemindedOn: '2026-03-26' }, '2026-03-27', 9 * 60)).toBe(true);
    // …but only once a day, and not before the reminder time
    expect(shouldRemind({ ...monthly, lastRemindedOn: '2026-03-27' }, '2026-03-27', 12 * 60)).toBe(false);
    expect(shouldRemind(monthly, '2026-03-27', 8 * 60)).toBe(false);
    // bought or skipped → quiet until the next round
    expect(shouldRemind({ ...monthly, lastDoneOn: '2026-03-25' }, '2026-04-02', 9 * 60)).toBe(false);
    expect(shouldRemind({ ...monthly, lastDoneOn: '2026-03-25' }, '2026-04-25', 9 * 60)).toBe(true);
    // never before the first round
    expect(shouldRemind({ ...monthly, startDate: '2026-03-20' }, '2026-03-22', 9 * 60)).toBe(false);
  });
  it('counts days late', () => {
    expect(daysLate('2026-03-25', '2026-03-25')).toBe(0);
    expect(daysLate('2026-03-25', '2026-04-02')).toBe(8);
  });
  it('a buy of the same symbol on or after the round covers it', () => {
    const buys = [
      { symbol: 'BINANCE:BTCUSDT', type: 'buy', date: '2026-03-20' },
      { symbol: 'BINANCE:ETHUSDT', type: 'buy', date: '2026-03-27' },
    ];
    expect(coveredRound('BINANCE:BTCUSDT', '2026-03-25', buys)).toBe(false);
    expect(coveredRound('BINANCE:ETHUSDT', '2026-03-25', buys)).toBe(true);
    expect(coveredRound('BINANCE:ETHUSDT', '2026-03-25', [{ ...buys[1], type: 'sell' }])).toBe(false);
  });
});

describe('projection', () => {
  it('0% return = money put in', () => {
    const p = projectDca({ amount: 5000, periods: 12, perYear: 12, annualReturnPct: 0 });
    expect(p).toHaveLength(13);
    expect(p[12].value).toBeCloseTo(60000);
    expect(p[12].invested).toBe(60000);
  });
  it('compounds monthly to the annual rate', () => {
    const p = projectDca({ amount: 0, periods: 12, perYear: 12, annualReturnPct: 10, start: 1000 });
    expect(p[12].value).toBeCloseTo(1100, 6);
  });
  it('a positive return beats the money put in', () => {
    const p = projectDca({ amount: 5000, periods: 12, perYear: 12, annualReturnPct: 8 });
    expect(p[12].value).toBeGreaterThan(60000);
    expect(p[12].value).toBeLessThan(65000);
  });
  it('historical CAGR', () => {
    const y = 365.25 * 86400;
    expect(historicalCagr([{ time: 0, close: 100 }, { time: 2 * y, close: 121 }])).toBeCloseTo(10);
    expect(historicalCagr([{ time: 0, close: 100 }, { time: 86400, close: 121 }])).toBeNull();
  });
});
