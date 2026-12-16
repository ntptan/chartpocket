// US equity market clock computed locally (NYSE regular hours, holidays, early closes).
// Avoids an extra authenticated request and works offline.

export type MarketSession = 'pre' | 'open' | 'post' | 'closed';

// NYSE full-day holidays (YYYY-MM-DD, New York date). Update yearly.
const HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03',
  '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05',
  '2027-09-06', '2027-11-25', '2027-12-24',
  '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19', '2028-07-04', '2028-09-04',
  '2028-11-23', '2028-12-25',
]);
// Early close 13:00 ET
const EARLY = new Set(['2026-11-27', '2026-12-24', '2027-11-26', '2028-07-03', '2028-11-24']);

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

export interface NyParts {
  date: string;
  minutes: number;
  weekday: string;
}

export function nyParts(ms: number): NyParts {
  const p: Record<string, string> = {};
  for (const x of fmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday };
}

export function isTradingDay(date: string, weekday: string): boolean {
  return weekday !== 'Sat' && weekday !== 'Sun' && !HOLIDAYS.has(date);
}

export function marketSession(ms = Date.now()): MarketSession {
  const { date, minutes, weekday } = nyParts(ms);
  if (!isTradingDay(date, weekday)) return 'closed';
  const close = EARLY.has(date) ? 13 * 60 : 16 * 60;
  if (minutes >= 4 * 60 && minutes < 9 * 60 + 30) return 'pre';
  if (minutes >= 9 * 60 + 30 && minutes < close) return 'open';
  if (minutes >= close && minutes < 20 * 60) return 'post';
  return 'closed';
}

/**
 * Minutes until the next regular open. Negative while the market is open today
 * (minutes since the open). Looks ahead up to 10 days.
 */
export function minutesToOpen(ms = Date.now()): number {
  const open = 9 * 60 + 30;
  const today = nyParts(ms);
  if (isTradingDay(today.date, today.weekday)) {
    const close = EARLY.has(today.date) ? 13 * 60 : 16 * 60;
    if (today.minutes < close) return open - today.minutes;
  }
  for (let d = 1; d <= 10; d++) {
    const p = nyParts(ms + d * 86_400_000);
    if (isTradingDay(p.date, p.weekday)) return d * 1440 + (open - today.minutes);
  }
  return Infinity;
}

export const SESSION_LABEL: Record<MarketSession, string> = {
  pre: 'ก่อนตลาดเปิด',
  open: 'ตลาด US เปิด',
  post: 'หลังตลาดปิด',
  closed: 'ตลาด US ปิด',
};

/** "เปิดในอีก 3 ชม. 20 นาที" — Thai countdown to the next regular open. */
export function openCountdownTh(ms = Date.now()): string {
  const m = minutesToOpen(ms);
  if (!Number.isFinite(m) || m <= 0) return '';
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d > 0) return `เปิดในอีก ${d} วัน ${h} ชม.`;
  if (h > 0) return `เปิดในอีก ${h} ชม. ${mm} นาที`;
  return `เปิดในอีก ${mm} นาที`;
}

/** Regular-session close (ms) of the New York trading day that contains `ms`. */
export function sessionCloseMs(ms: number): number {
  const { date, minutes } = nyParts(ms);
  const close = EARLY.has(date) ? 13 * 60 : 16 * 60;
  return Math.floor(ms / 60_000) * 60_000 + (close - minutes) * 60_000;
}

/** End (ms) of a US intraday bar that starts at `startMs`: one bar later, or the session close if sooner. */
export function usBarEnd(startMs: number, tfMin: number): number {
  return Math.min(startMs + tfMin * 60_000, sessionCloseMs(startMs));
}

/**
 * Did this bar close in the previous minute? The alert checker runs every minute, so this is true
 * exactly once per bar — never again after the close, over a weekend or a holiday.
 */
export function barClosedJustNow(endMs: number, nowMs: number): boolean {
  return Math.floor(nowMs / 60_000) - Math.floor(endMs / 60_000) === 1;
}
