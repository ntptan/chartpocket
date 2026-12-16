import { describe, expect, it } from 'vitest';
import { barClosedJustNow, usBarEnd } from '../marketClock';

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
