import { describe, expect, it } from 'vitest';
import { historicalCagr, isDueOn, nextDue, pendingRound, projectDca, shouldRemind, type DcaSchedule } from '..';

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
