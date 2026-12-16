export function fmtPrice(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const dp = a >= 1000 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 4 : a >= 0.0001 ? 6 : 8;
  return n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function fmtMoney(n: number | undefined | null, ccy: 'USD' | 'THB' = 'USD'): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = n < 0 ? '-' : '';
  return ccy === 'USD' ? `${sign}$${s}` : `${sign}฿${s}`;
}

export function fmtSigned(n: number, digits = 2): string {
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}`;
}

export function fmtPct(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
}

export function fmtQty(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

export function fmtVol(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K';
  return n.toFixed(2);
}

export function pnlClass(n: number | undefined | null): string {
  if (!n) return 'text-muted';
  return n > 0 ? 'text-up' : 'text-down';
}

export function fmtDateTime(ms: number, tz: string): string {
  return new Date(ms).toLocaleString('en-GB', {
    timeZone: tz,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function todayIso(tz = 'Asia/Bangkok'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
}

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => ((Math.random() * 16) | 0).toString(16));

export function vibrate(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* iOS: not supported */
  }
}

/** "15 ธ.ค. 69" from "2026-12-15" (Thai, Buddhist year). */
export function fmtDateTh(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return Number.isNaN(+d) ? iso : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
}

/** "ธันวาคม 2569" from "2026-12-15". */
export function fmtMonthTh(iso: string): string {
  const d = new Date(iso.slice(0, 7) + '-01T00:00:00');
  return Number.isNaN(+d) ? iso.slice(0, 7) : d.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' });
}

/** "15 ธ.ค. 14:05" in the given time zone. */
export function fmtDateTimeTh(ms: number, tz: string): string {
  return new Date(ms).toLocaleString('th-TH', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
