// Time-zone helpers for chart axes and trade timestamps.

const partsCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string): Intl.DateTimeFormat {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    partsCache.set(tz, f);
  }
  return f;
}

export function zonedParts(ms: number, tz: string) {
  const p: Record<string, string> = {};
  for (const x of dtf(tz).formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

/** Offset of `tz` from UTC at instant `ms`, in minutes. */
export function tzOffsetMin(ms: number, tz: string): number {
  const z = zonedParts(ms, tz);
  const asUtc = Date.UTC(z.y, z.mo - 1, z.d, z.h, z.mi, z.s);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

/** Wall-clock date/time in `tz` → UTC milliseconds. */
export function zonedToUtc(date: string, time: string | undefined, tz: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = tzOffsetMin(guess, tz);
  const ms = guess - off * 60000;
  // second pass handles DST boundaries
  const off2 = tzOffsetMin(ms, tz);
  return off2 === off ? ms : guess - off2 * 60000;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** tickMarkType: 0 Year, 1 Month, 2 DayOfMonth, 3 Time, 4 TimeWithSeconds */
export function tickLabel(sec: number, type: number, tz: string): string {
  const z = zonedParts(sec * 1000, tz);
  switch (type) {
    case 0:
      return String(z.y);
    case 1:
      return MONTHS[z.mo - 1];
    case 2:
      return String(z.d);
    default:
      return `${pad(z.h)}:${pad(z.mi)}`;
  }
}

export function crosshairLabel(sec: number, tz: string, intraday: boolean): string {
  const z = zonedParts(sec * 1000, tz);
  const date = `${z.d} ${MONTHS[z.mo - 1]} ${String(z.y).slice(2)}`;
  return intraday ? `${date} ${pad(z.h)}:${pad(z.mi)}` : date;
}
