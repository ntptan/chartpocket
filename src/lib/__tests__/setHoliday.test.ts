import { describe, expect, it } from 'vitest';
import { setHoliday, setSession } from '../data/marketClock';

// Bangkok = UTC+7: 2026-12-17 (Thu) 11:00 BKK = 04:00Z
const bkk = (iso: string) => Date.parse(iso + '+07:00');

describe('setHoliday', () => {
  it('weekday after 10:15 with no trade today = holiday', () => {
    expect(setHoliday(bkk('2026-12-16T16:29:00'), bkk('2026-12-17T11:00:00'))).toBe(true);
    expect(setHoliday(bkk('2026-12-17T10:02:00'), bkk('2026-12-17T11:00:00'))).toBe(false);
  });
  it('not before 10:15 (first trades may be late) and never on weekends', () => {
    expect(setHoliday(bkk('2026-12-16T16:29:00'), bkk('2026-12-17T10:10:00'))).toBe(false);
    expect(setHoliday(bkk('2026-12-18T16:29:00'), bkk('2026-12-19T11:00:00'))).toBe(false);
  });
  it('after the close it still knows today had no trading', () => {
    expect(setHoliday(bkk('2026-12-16T16:29:00'), bkk('2026-12-17T16:41:00'))).toBe(true);
    expect(setSession(bkk('2026-12-17T16:41:00'))).toBe('closed');
  });
  it('no data = no claim', () => {
    expect(setHoliday(null, bkk('2026-12-17T11:00:00'))).toBe(false);
  });
});
