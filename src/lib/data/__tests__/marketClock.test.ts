import { describe, expect, it } from 'vitest';
import { barClosedJustNow, setBarEnd, setSession, usBarEnd } from '../marketClock';

const Z = (s: string) => Date.parse(s);

describe('usBarEnd — when a US intraday bar really closes', () => {
  it('a full bar ends one bar length later', () => {
    // Wed 16 Dec 2026, 9:30 New York = 14:30Z
    expect(usBarEnd(Z('2026-12-16T14:30:00Z'), 60)).toBe(Z('2026-12-16T15:30:00Z'));
  });
  it('the last bar of the day ends at the 16:00 close', () => {
    expect(usBarEnd(Z('2026-12-16T20:30:00Z'), 60)).toBe(Z('2026-12-16T21:00:00Z'));
    // 4h bar 13:30–close
    expect(usBarEnd(Z('2026-12-16T18:30:00Z'), 240)).toBe(Z('2026-12-16T21:00:00Z'));
  });
  it('early-close days end at 13:00', () => {
    expect(usBarEnd(Z('2026-12-24T17:30:00Z'), 60)).toBe(Z('2026-12-24T18:00:00Z'));
  });
});

describe('barClosedJustNow — check a bar once, in the minute after it closes', () => {
  const end = Z('2026-12-16T15:30:00Z');
  it('true only in the following minute', () => {
    expect(barClosedJustNow(end, end + 20_000)).toBe(false);
    expect(barClosedJustNow(end, end + 65_000)).toBe(true);
    expect(barClosedJustNow(end, end + 125_000)).toBe(false);
  });
  it('a weekend long after the last bar never matches', () => {
    expect(barClosedJustNow(Z('2026-12-18T21:00:00Z'), Z('2026-12-19T15:01:00Z'))).toBe(false);
  });
});

describe('SET (Thai stocks) clock', () => {
  // Bangkok = UTC+7
  const bkk = (s: string) => Date.parse(`${s}+07:00`);
  it('is open 10:00–16:40 on weekdays', () => {
    expect(setSession(bkk('2026-12-15T09:59:00'))).toBe('closed');
    expect(setSession(bkk('2026-12-15T10:00:00'))).toBe('open');
    expect(setSession(bkk('2026-12-15T12:45:00'))).toBe('open');
    expect(setSession(bkk('2026-12-15T16:39:00'))).toBe('open');
    expect(setSession(bkk('2026-12-15T16:40:00'))).toBe('closed');
    expect(setSession(bkk('2026-12-19T11:00:00'))).toBe('closed'); // Saturday
  });
  it('ends a bar at the close at the latest', () => {
    expect(setBarEnd(bkk('2026-12-15T11:00:00'), 60)).toBe(bkk('2026-12-15T12:00:00'));
    expect(setBarEnd(bkk('2026-12-15T16:00:00'), 60)).toBe(bkk('2026-12-15T16:40:00'));
    expect(setBarEnd(bkk('2026-12-15T14:00:00'), 240)).toBe(bkk('2026-12-15T16:40:00'));
  });
});
