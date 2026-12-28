import { describe, expect, it } from 'vitest';
import { eventsNote, upcomingEvents } from '../alerts';

const divs = [
  { date: '2026-02-10', amount: 0.25 },
  { date: '2026-05-11', amount: 0.26 },
  { date: '2026-08-10', amount: 0.26 },
  { date: '2026-11-09', amount: 0.27 },
];

describe('upcomingEvents', () => {
  it('uses announced dates', () => {
    const e = upcomingEvents('US:AAPL', { earnings: '2027-01-29', earningsEst: false, exDiv: '2027-02-09', divs }, '2026-12-28');
    expect(e).toEqual([
      { symbol: 'US:AAPL', kind: 'earnings', date: '2027-01-29', est: false },
      { symbol: 'US:AAPL', kind: 'exdiv', date: '2027-02-09', est: false, amount: 0.27 },
    ]);
  });
  it('guesses ex-div from the usual gap when none announced', () => {
    const e = upcomingEvents('US:AAPL', { earnings: '2026-10-30', earningsEst: false, exDiv: '2026-11-09', divs }, '2026-12-28');
    expect(e).toEqual([{ symbol: 'US:AAPL', kind: 'exdiv', date: '2027-02-08', est: true, amount: 0.27 }]);
  });
  it('no guess when dividends stopped', () => {
    expect(upcomingEvents('US:X', { earnings: null, earningsEst: false, exDiv: null, divs }, '2027-12-01')).toEqual([]);
  });
});

describe('eventsNote', () => {
  it('today and tomorrow only', () => {
    const ev = [
      { symbol: 'US:NVDA', kind: 'earnings' as const, date: '2027-01-02', est: true },
      { symbol: 'SET:PTT', kind: 'exdiv' as const, date: '2027-01-01', est: false },
      { symbol: 'US:KO', kind: 'exdiv' as const, date: '2027-01-09', est: false },
    ];
    expect(eventsNote(ev, '2027-01-01')).toBe('วันนี้ PTT ขึ้น XD · พรุ่งนี้ NVDA ประกาศงบ (ประมาณ)');
    expect(eventsNote(ev, '2027-01-05')).toBe('');
  });
});
