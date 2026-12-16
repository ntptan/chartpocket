// DCA (dollar-cost averaging) schedule + projection maths. Pure and dependency-free:
// this file is copied to supabase/functions/_shared by `npm run sync-shared` so the
// server decides reminder days with exactly the same rules as the app.

export type DcaFrequency = 'monthly' | 'weekly';

export interface DcaSchedule {
  frequency: DcaFrequency;
  /** monthly: day of month 1–31 (clamped to the month's last day) · weekly: 0 = Sunday … 6 = Saturday */
  day: number;
  /** "HH:mm" local time for the reminder */
  remindTime: string;
  /** YYYY-MM-DD, no rounds before this */
  startDate: string;
  active: boolean;
  /** last round the user bought or skipped (YYYY-MM-DD of that round) */
  lastDoneOn?: string | null;
  /** last day a reminder was sent */
  lastRemindedOn?: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const parse = (iso: string) => iso.split('-').map(Number) as [number, number, number];
const weekdayOf = (iso: string) => {
  const [y, m, d] = parse(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
export function addDays(iso: string, n: number): string {
  const [y, m, d] = parse(iso);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return isoOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Is `date` a round of this plan? */
export function isDueOn(p: DcaSchedule, date: string): boolean {
  if (date < p.startDate) return false;
  if (p.frequency === 'weekly') return weekdayOf(date) === p.day;
  const [y, m, d] = parse(date);
  return d === Math.min(p.day, daysInMonth(y, m));
}

/** First round on or after `from`. */
export function nextDue(p: DcaSchedule, from: string): string {
  let d = from < p.startDate ? p.startDate : from;
  for (let i = 0; i < 400; i++, d = addDays(d, 1)) if (isDueOn(p, d)) return d;
  return d;
}

/** The most recent round on or before `today` that is not done yet (looks back one period), else null. */
export function pendingRound(p: DcaSchedule, today: string): string | null {
  if (!p.active) return null;
  const back = p.frequency === 'weekly' ? 6 : 31;
  for (let i = 0; i <= back; i++) {
    const d = addDays(today, -i);
    if (isDueOn(p, d)) return p.lastDoneOn && p.lastDoneOn >= d ? null : d;
  }
  return null;
}

/**
 * Should the server send today's reminder now? `nowMin` = minutes since local midnight.
 * From the round's day on, it reminds once a day (after the reminder time) until the
 * round is bought or skipped — a missed month keeps nagging daily.
 */
export function shouldRemind(p: DcaSchedule, today: string, nowMin: number): boolean {
  if (!p.active || p.lastRemindedOn === today) return false;
  if (!pendingRound(p, today)) return false;
  const [h, m] = (p.remindTime || '09:00').split(':').map(Number);
  return nowMin >= h * 60 + m;
}

/** Whole days from `round` to `today`. */
export function daysLate(round: string, today: string): number {
  return Math.round((Date.parse(today) - Date.parse(round)) / 86_400_000);
}

/** Has this symbol been bought on or after `round`? (any buy counts, tagged DCA or not) */
export function coveredRound(symbol: string, round: string, trades: { symbol: string; type: string; date: string }[]): boolean {
  return trades.some((t) => t.symbol === symbol && t.type === 'buy' && t.date >= round);
}

export interface ProjectionPoint {
  /** period index, 0 = now */
  i: number;
  invested: number;
  value: number;
}

/**
 * Value of investing `amount` every period for `periods` periods at an annual return,
 * compounded per period, buying at the start of each period. `start` = what you hold now.
 */
export function projectDca(o: { amount: number; periods: number; perYear: number; annualReturnPct: number; start?: number; startInvested?: number }): ProjectionPoint[] {
  const r = Math.pow(1 + o.annualReturnPct / 100, 1 / o.perYear) - 1;
  let value = o.start ?? 0;
  let invested = o.startInvested ?? value;
  const out: ProjectionPoint[] = [{ i: 0, invested, value }];
  for (let i = 1; i <= o.periods; i++) {
    value = (value + o.amount) * (1 + r);
    invested += o.amount;
    out.push({ i, invested, value });
  }
  return out;
}

/** Annualised return of a price series (time in seconds). null if under ~3 months of data. */
export function historicalCagr(points: { time: number; close: number }[]): number | null {
  if (points.length < 2) return null;
  const a = points[0];
  const b = points[points.length - 1];
  const years = (b.time - a.time) / (365.25 * 86400);
  if (years < 0.25 || a.close <= 0) return null;
  return (Math.pow(b.close / a.close, 1 / years) - 1) * 100;
}
