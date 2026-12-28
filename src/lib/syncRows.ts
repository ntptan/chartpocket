// Supabase row ↔ app record mapping and the newest-wins merge used by sync.ts (pure, no stores).
import type { Alert, DcaPlan, Drawing, Trade } from '../types';

export const ts = (n?: number | null) => (n ? new Date(n).toISOString() : null);
export const ms = (s?: string | null) => (s ? Date.parse(s) : undefined);

export type Row = Record<string, unknown>;

// ---------- row mappers ----------
type DrawingLook = Pick<Drawing, 'dash' | 'width' | 'off' | 'labels' | 'noRing' | 'text' | 'parts' | 'role' | 'levels'>;
const LOOK_KEYS = ['dash', 'width', 'off', 'labels', 'noRing', 'text', 'parts', 'role', 'levels'] as const;
/** Line style / hidden / wave label fields — only the ones that are set */
const pickLook = (d: DrawingLook): DrawingLook => {
  const out: Record<string, unknown> = {};
  for (const k of LOOK_KEYS) if (d[k] != null && d[k] !== false) out[k] = d[k];
  return out as DrawingLook;
};
export const drawingToRow = (d: Drawing, uid: string): Row => ({
  id: d.id,
  user_id: uid,
  symbol: d.symbol,
  data: {
    type: d.type,
    points: d.points,
    color: d.color,
    locked: d.locked ?? false,
    ...(d.variant ? { variant: d.variant } : {}),
    ...(d.show ? { show: d.show } : {}),
    ...pickLook(d),
  },
  updated_at: ts(d.updatedAt),
  deleted_at: ts(d.deletedAt),
});
export const rowToDrawing = (r: Row): Drawing => {
  const data = r.data as Pick<Drawing, 'type' | 'points' | 'color' | 'locked' | 'variant' | 'show'> & DrawingLook;
  return {
    id: r.id as string,
    symbol: r.symbol as string,
    type: data.type,
    points: data.points,
    color: data.color,
    locked: data.locked,
    ...(data.variant ? { variant: data.variant } : {}),
    ...(data.show ? { show: data.show } : {}),
    ...pickLook(data),
    updatedAt: ms(r.updated_at as string) ?? 0,
    deletedAt: ms(r.deleted_at as string),
  };
};

export const alertToRow = (a: Alert, uid: string): Row => ({
  id: a.id,
  user_id: uid,
  symbol: a.symbol,
  type: a.type,
  params: a.params,
  repeat: a.repeat,
  cooldown_min: a.cooldownMin ?? 30,
  market_hours_only: a.marketHoursOnly ?? true,
  expires_at: ts(a.expiresAt),
  active: a.active,
  note: a.note ?? null,
  drawing_id: a.drawingId ?? null,
  // switching an alert back on clears this; without it the server still sees "already fired" and never fires a once-alert again
  last_triggered_at: ts(a.lastTriggeredAt),
  updated_at: ts(a.updatedAt),
  deleted_at: ts(a.deletedAt),
});
export const rowToAlert = (r: Row): Alert => ({
  id: r.id as string,
  symbol: (r.symbol as string) ?? null,
  type: r.type as Alert['type'],
  params: (r.params as Alert['params']) ?? {},
  repeat: r.repeat as Alert['repeat'],
  cooldownMin: (r.cooldown_min as number) ?? 30,
  marketHoursOnly: r.market_hours_only as boolean,
  expiresAt: ms(r.expires_at as string),
  active: r.active as boolean,
  note: (r.note as string) ?? undefined,
  drawingId: (r.drawing_id as string) ?? undefined,
  lastPrice: r.last_price == null ? undefined : Number(r.last_price),
  peakPrice: r.peak_price == null ? undefined : Number(r.peak_price),
  lastTriggeredAt: ms(r.last_triggered_at as string),
  updatedAt: ms(r.updated_at as string) ?? 0,
  deletedAt: ms(r.deleted_at as string),
});

export const tradeToRow = (t: Trade, uid: string): Row => ({
  id: t.id,
  user_id: uid,
  symbol: t.symbol,
  type: t.type,
  trade_date: t.date,
  trade_time: t.time || null,
  qty: t.qty,
  price: t.price,
  fee: t.fee,
  tax: t.tax ?? null,
  fx_rate: t.fxRate ?? null,
  account: t.account ?? null,
  note: t.note ?? null,
  tags: t.tags ?? null,
  source: t.source,
  created_at: ts(t.createdAt),
  updated_at: ts(t.updatedAt),
  deleted_at: ts(t.deletedAt),
});
export const rowToTrade = (r: Row): Trade => ({
  id: r.id as string,
  symbol: r.symbol as string,
  type: r.type as Trade['type'],
  date: r.trade_date as string,
  time: r.trade_time ? String(r.trade_time).slice(0, 5) : undefined,
  qty: Number(r.qty),
  price: Number(r.price),
  fee: Number(r.fee),
  tax: r.tax == null ? undefined : Number(r.tax),
  fxRate: r.fx_rate == null ? undefined : Number(r.fx_rate),
  account: (r.account as string) ?? undefined,
  note: (r.note as string) ?? undefined,
  tags: (r.tags as string[]) ?? undefined,
  source: r.source as Trade['source'],
  createdAt: ms(r.created_at as string) ?? 0,
  updatedAt: ms(r.updated_at as string) ?? 0,
  deletedAt: ms(r.deleted_at as string),
});

export const dcaToRow = (p: DcaPlan, uid: string): Row => ({
  // last_reminded_on is left out on purpose: only the server writes it
  id: p.id,
  user_id: uid,
  symbol: p.symbol,
  amount: p.amount,
  currency: p.currency,
  frequency: p.frequency,
  day: p.day,
  remind_time: p.remindTime,
  start_date: p.startDate,
  active: p.active,
  expected_return: p.expectedReturn,
  note: p.note ?? null,
  last_done_on: p.lastDoneOn ?? null,
  created_at: ts(p.createdAt),
  updated_at: ts(p.updatedAt),
  deleted_at: ts(p.deletedAt),
});
export const rowToDca = (r: Row): DcaPlan => ({
  id: r.id as string,
  symbol: r.symbol as string,
  amount: Number(r.amount),
  currency: r.currency as DcaPlan['currency'],
  frequency: r.frequency as DcaPlan['frequency'],
  day: Number(r.day),
  remindTime: String(r.remind_time ?? '09:00').slice(0, 5),
  startDate: r.start_date as string,
  active: r.active as boolean,
  expectedReturn: Number(r.expected_return ?? 8),
  note: (r.note as string) ?? undefined,
  lastDoneOn: (r.last_done_on as string) ?? null,
  lastRemindedOn: (r.last_reminded_on as string) ?? null,
  createdAt: ms(r.created_at as string) ?? 0,
  updatedAt: ms(r.updated_at as string) ?? 0,
  deletedAt: ms(r.deleted_at as string),
});

// ---------- merge ----------
export function merge<T extends { id: string; updatedAt: number }>(local: T[], remote: T[]): { merged: T[]; toPush: T[] } {
  const map = new Map(local.map((x) => [x.id, x]));
  const toPush: T[] = [];
  const seen = new Set<string>();
  for (const r of remote) {
    seen.add(r.id);
    const l = map.get(r.id);
    if (!l || r.updatedAt > l.updatedAt) map.set(r.id, l ? { ...l, ...r } : r);
    else if (l.updatedAt > r.updatedAt) toPush.push(l);
  }
  for (const l of local) if (!seen.has(l.id)) toPush.push(l);
  return { merged: [...map.values()], toPush };
}


/** Drop trades deleted for good: ids purged here (server delete pending) from the remote list, and
 *  soft-deleted local ones that were synced before but are gone from the server (purged on another device). */
export function withoutPurged<T extends { id: string; deletedAt?: number }>(local: T[], remote: T[], purged: string[], pushed: Record<string, number>) {
  const r = remote.filter((x) => !purged.includes(x.id));
  const ids = new Set(r.map((x) => x.id));
  return { local: local.filter((x) => !(x.deletedAt && !ids.has(x.id) && (pushed[x.id] ?? 0) > 0)), remote: r };
}
