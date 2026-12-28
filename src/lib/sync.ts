// Local-first sync with Supabase.
// Every record carries updatedAt; on conflict the newest wins. Deletes are soft (deletedAt).
import { alertToRow, dcaToRow, drawingToRow, merge, ms, rowToAlert, rowToDca, rowToDrawing, rowToTrade, tradeToRow, ts, withoutPurged, type Row } from './syncRows';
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
  const gone = usePortfolio.getState().purged;
  if (gone.length) {
    const { error } = await supabase.from('trades').delete().in('id', gone);
    if (error) throw error;
    usePortfolio.getState().clearPurged(gone);
  }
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
        display_ccy: st.displayCcy,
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

/** every row of a table (the API returns at most 1000 per request, so page through) */
async function selectAll(table: string): Promise<{ data: Row[]; error: unknown }> {
  const all: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase!.from(table).select('*').order('id').range(from, from + 999);
    if (error) return { data: all, error };
    all.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) return { data: all, error: null };
  }
}

export async function pullAll(): Promise<void> {
  const user = useAuth.getState().user;
  if (!supabase || !user) return;
  useAuth.getState().setSyncing(true);
  try {
    const [d, a, t, w, e, s, p] = await Promise.all([
      selectAll('drawings'),
      selectAll('alerts'),
      selectAll('trades'),
      supabase.from('watchlists').select('*').maybeSingle(),
      supabase.from('alert_events').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('user_settings').select('*').maybeSingle(),
      selectAll('dca_plans'),
    ]);
    for (const r of [d, a, t, w, e, s, p]) if (r.error) throw r.error;

    const md = merge(useDrawings.getState().drawings, (d.data ?? []).map(rowToDrawing));
    useDrawings.getState().replaceAll(md.merged);
    const ma = merge(useAlerts.getState().alerts, (a.data ?? []).map(rowToAlert));
    useAlerts.getState().replaceAll(ma.merged);
    const pt = withoutPurged(usePortfolio.getState().trades, (t.data ?? []).map(rowToTrade), usePortfolio.getState().purged, pushed);
    const mt = merge(pt.local, pt.remote);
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
          ...(s.data.display_ccy === 'THB' || s.data.display_ccy === 'USD' ? { displayCcy: s.data.display_ccy } : {}),
          updatedAt: rt,
        });
        pushed['__settings'] = rt;
      } else if (s.data.display_ccy !== useSettings.getState().displayCcy) {
        // older builds never sent display_ccy: send this device's choice
        pushed['__settings'] = 0;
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
