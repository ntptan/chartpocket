// Local-first sync with Supabase.
// Every record carries updatedAt; on conflict the newest wins. Deletes are soft (deletedAt).
import type { Alert, DcaPlan, Drawing, Trade } from '../types';
import { supabase, errMsg } from './supabase';
import { useAuth } from '../store/authStore';
import { useDrawings } from '../store/drawingStore';
import { useAlerts, type AlertEvent } from '../store/alertStore';
import { usePortfolio } from '../store/portfolioStore';
import { useWatchlist } from '../store/watchlistStore';
import { useSettings } from '../store/settingsStore';
import { useDca } from '../store/dcaStore';
import { useChart } from '../store/chartStore';
import { toast } from '../store/uiStore';

const ts = (n?: number | null) => (n ? new Date(n).toISOString() : null);
const ms = (s?: string | null) => (s ? Date.parse(s) : undefined);

type Row = Record<string, unknown>;

// ---------- row mappers ----------
type DrawingLook = Pick<Drawing, 'dash' | 'width' | 'off' | 'labels' | 'noRing' | 'text' | 'parts' | 'role'>;
const LOOK_KEYS = ['dash', 'width', 'off', 'labels', 'noRing', 'text', 'parts', 'role'] as const;
/** Line style / hidden / wave label fields — only the ones that are set */
const pickLook = (d: DrawingLook): DrawingLook => {
  const out: Record<string, unknown> = {};
  for (const k of LOOK_KEYS) if (d[k] != null && d[k] !== false) out[k] = d[k];
  return out as DrawingLook;
};
const drawingToRow = (d: Drawing, uid: string): Row => ({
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
const rowToDrawing = (r: Row): Drawing => {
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

const alertToRow = (a: Alert, uid: string): Row => ({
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
  updated_at: ts(a.updatedAt),
  deleted_at: ts(a.deletedAt),
});
const rowToAlert = (r: Row): Alert => ({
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

const tradeToRow = (t: Trade, uid: string): Row => ({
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
const rowToTrade = (r: Row): Trade => ({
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

const dcaToRow = (p: DcaPlan, uid: string): Row => ({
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
const rowToDca = (r: Row): DcaPlan => ({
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
function merge<T extends { id: string; updatedAt: number }>(local: T[], remote: T[]): { merged: T[]; toPush: T[] } {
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

// ---------- push tracking ----------
const PUSHED_KEY = 'cp-sync-pushed';
let pushed: Record<string, number> = (() => {
  try {
    return JSON.parse(localStorage.getItem(PUSHED_KEY) || '{}');
  } catch {
    return {};
  }
})();
const savePushed = () => localStorage.setItem(PUSHED_KEY, JSON.stringify(pushed));

async function upsert(table: string, rows: Row[]): Promise<void> {
  if (!supabase || !rows.length) return;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from(table).upsert(rows.slice(i, i + 500));
    if (error) throw error;
  }
}

async function pushChanged(): Promise<void> {
  const user = useAuth.getState().user;
  if (!supabase || !user) return;
  const uid = user.id;
  const changed = <T extends { id: string; updatedAt: number }>(list: T[]) => list.filter((x) => (pushed[x.id] ?? 0) < x.updatedAt);
  const d = changed(useDrawings.getState().drawings);
  const a = changed(useAlerts.getState().alerts);
  const t = changed(usePortfolio.getState().trades);
  const p = changed(useDca.getState().plans);
  await upsert('drawings', d.map((x) => drawingToRow(x, uid)));
  await upsert('alerts', a.map((x) => alertToRow(x, uid)));
  await upsert('trades', t.map((x) => tradeToRow(x, uid)));
  await upsert('dca_plans', p.map((x) => dcaToRow(x, uid)));
  for (const x of [...d, ...a, ...t, ...p]) pushed[x.id] = x.updatedAt;

  const wl = useWatchlist.getState();
  if ((pushed['__watchlist'] ?? 0) < wl.updatedAt) {
    await upsert('watchlists', [{ user_id: uid, symbols: wl.symbols, updated_at: ts(wl.updatedAt) }]);
    pushed['__watchlist'] = wl.updatedAt;
  }
  const st = useSettings.getState();
  if ((pushed['__settings'] ?? 0) < st.updatedAt) {
    await upsert('user_settings', [
      {
        user_id: uid,
        quiet_start: st.quietStart || null,
        quiet_end: st.quietEnd || null,
        timezone: st.timezone,
        holdings_in_watchlist: st.holdingsInWatchlist,
        updated_at: ts(st.updatedAt),
      },
    ]);
    pushed['__settings'] = st.updatedAt;
  }
  const ch = useChart.getState();
  if (ch.prefsAt && (pushed['__chart'] ?? 0) < ch.prefsAt) {
    const prefs = { chart_prefs: { templates: ch.templates, compare: ch.compare }, chart_prefs_at: ts(ch.prefsAt) };
    const { data, error } = await supabase.from('user_settings').update(prefs).eq('user_id', uid).select('user_id');
    if (error) throw error;
    // no settings row yet: create it with this device's settings stamp (not "now"), so it can't
    // later override this device's quiet hours / timezone with the column defaults
    if (!data?.length)
      await upsert('user_settings', [
        {
          user_id: uid,
          quiet_start: st.quietStart || null,
          quiet_end: st.quietEnd || null,
          timezone: st.timezone,
          holdings_in_watchlist: st.holdingsInWatchlist,
          updated_at: new Date(st.updatedAt || 0).toISOString(),
          ...prefs,
        },
      ]);
    pushed['__chart'] = ch.prefsAt;
  }
  savePushed();
}

export async function pullAll(): Promise<void> {
  const user = useAuth.getState().user;
  if (!supabase || !user) return;
  useAuth.getState().setSyncing(true);
  try {
    const [d, a, t, w, e, s, p] = await Promise.all([
      supabase.from('drawings').select('*'),
      supabase.from('alerts').select('*'),
      supabase.from('trades').select('*'),
      supabase.from('watchlists').select('*').maybeSingle(),
      supabase.from('alert_events').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('user_settings').select('*').maybeSingle(),
      supabase.from('dca_plans').select('*'),
    ]);
    for (const r of [d, a, t, w, e, s, p]) if (r.error) throw r.error;

    const md = merge(useDrawings.getState().drawings, (d.data ?? []).map(rowToDrawing));
    useDrawings.getState().replaceAll(md.merged);
    const ma = merge(useAlerts.getState().alerts, (a.data ?? []).map(rowToAlert));
    useAlerts.getState().replaceAll(ma.merged);
    const mt = merge(usePortfolio.getState().trades, (t.data ?? []).map(rowToTrade));
    usePortfolio.getState().replaceAll(mt.merged);
    const remoteDca = (p.data ?? []).map(rowToDca);
    const mp = merge(useDca.getState().plans, remoteDca);
    // the server's reminder stamp always wins (it never bumps updated_at)
    const stamp = new Map(remoteDca.map((x) => [x.id, x.lastRemindedOn]));
    useDca.getState().replaceAll(mp.merged.map((x) => (stamp.has(x.id) ? { ...x, lastRemindedOn: stamp.get(x.id) } : x)));
    // remote rows are already on the server
    for (const x of [...(d.data ?? []), ...(a.data ?? []), ...(t.data ?? []), ...(p.data ?? [])] as Row[]) {
      pushed[x.id as string] = Math.max(pushed[x.id as string] ?? 0, ms(x.updated_at as string) ?? 0);
    }
    for (const x of [...md.toPush, ...ma.toPush, ...mt.toPush, ...mp.toPush]) pushed[x.id] = 0;

    if (w.data) {
      const rt = ms(w.data.updated_at as string) ?? 0;
      const wl = useWatchlist.getState();
      if (rt > wl.updatedAt) {
        wl.replace(w.data.symbols as string[], rt);
        pushed['__watchlist'] = rt;
      }
    }
    if (s.data) {
      const rt = ms(s.data.updated_at as string) ?? 0;
      if (rt > useSettings.getState().updatedAt) {
        useSettings.setState({
          quietStart: (s.data.quiet_start as string | null)?.slice(0, 5) ?? '',
          quietEnd: (s.data.quiet_end as string | null)?.slice(0, 5) ?? '',
          timezone: (s.data.timezone as string) ?? 'Asia/Bangkok',
          holdingsInWatchlist: s.data.holdings_in_watchlist as boolean,
          updatedAt: rt,
        });
        pushed['__settings'] = rt;
      }
      const ct = ms(s.data.chart_prefs_at as string | null) ?? 0;
      if (ct > useChart.getState().prefsAt && s.data.chart_prefs) {
        useChart.getState().replacePrefs(s.data.chart_prefs as Parameters<ReturnType<typeof useChart.getState>['replacePrefs']>[0], ct);
        pushed['__chart'] = ct;
      }
    }
    const events: AlertEvent[] = (e.data ?? []).map((r: Row) => ({
      id: r.id as string,
      alertId: (r.alert_id as string) ?? null,
      symbol: (r.symbol as string) ?? null,
      message: r.message as string,
      price: r.price == null ? undefined : Number(r.price),
      source: r.source as 'client' | 'server',
      createdAt: ms(r.created_at as string) ?? 0,
    }));
    if (events.length) useAlerts.getState().replaceEvents(events);
    savePushed();
    await pushChanged();
    useAuth.getState().setLastSync(Date.now());
  } catch (err) {
    toast(`ซิงก์ไม่สำเร็จ: ${errMsg(err)}`, 'error');
  } finally {
    useAuth.getState().setSyncing(false);
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
function schedulePush() {
  if (!useAuth.getState().user) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    pushChanged().catch((err) => toast(`ซิงก์ไม่สำเร็จ: ${errMsg(err)}`, 'error'));
  }, 1500);
}

/** Wire stores → server. Call once at startup. */
export function startSync(): () => void {
  if (!supabase) return () => undefined;
  const offs = [
    useDrawings.subscribe((s, p) => s.drawings !== p.drawings && schedulePush()),
    useAlerts.subscribe((s, p) => s.alerts !== p.alerts && schedulePush()),
    usePortfolio.subscribe((s, p) => s.trades !== p.trades && schedulePush()),
    useDca.subscribe((s, p) => s.plans !== p.plans && schedulePush()),
    useWatchlist.subscribe((s, p) => s.updatedAt !== p.updatedAt && schedulePush()),
    useSettings.subscribe((s, p) => s.updatedAt !== p.updatedAt && schedulePush()),
    useChart.subscribe((s, p) => s.prefsAt !== p.prefsAt && schedulePush()),
    useAuth.subscribe((s, p) => {
      if (s.user && s.user.id !== p.user?.id) {
        if (p.user) {
          pushed = {};
          savePushed();
        }
        void pullAll();
      }
    }),
  ];
  const onVis = () => document.visibilityState === 'visible' && useAuth.getState().user && void pullAll();
  document.addEventListener('visibilitychange', onVis);
  const iv = setInterval(() => document.visibilityState === 'visible' && useAuth.getState().user && void pullAll(), 120_000);
  if (useAuth.getState().user) void pullAll();
  return () => {
    offs.forEach((o) => o());
    document.removeEventListener('visibilitychange', onVis);
    clearInterval(iv);
  };
}
