// check-alerts — runs every minute (pg_cron) and sends Web Push for alerts that fire.
// Also handles { test: true } from a signed-in user to send a test notification.
//
// Secrets (supabase secrets set ...):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com)
//   CRON_SECRET            same value as the Vault secret 'cron_secret'
//   ALPACA_KEY_ID, ALPACA_SECRET_KEY   (optional, for US stock alerts)
//   BINANCE_REST           (optional, default https://data-api.binance.vision)
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { evaluateAlert, eventsNote, inQuietHours, portfolioSummary, upcomingEvents, type EAlert, type EvalContext, type SummaryRow, type UpcomingEvent } from '../_shared/alerts.ts';
import { computePortfolio, unrealized, type PTrade } from '../_shared/portfolio.ts';
import { emaValues, rsiValues } from '../_shared/indicators.ts';
import { barClosedJustNow, marketSession, minutesToOpen, setBarEnd, setHoliday, setSession, usBarEnd } from '../_shared/marketClock.ts';
import { daysLate, pendingRound, shouldRemind } from '../_shared/dca.ts';
import { yahooCandles, yahooEvents, yahooQuotes, yahooUsdThb, type YEvents } from '../_shared/yahoo.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const BINANCE = env('BINANCE_REST') || 'https://data-api.binance.vision';
const ALPACA_DATA = 'https://data.alpaca.markets';
const TF_MIN: Record<string, number> = { '15m': 15, '30m': 30, '1h': 60, '4h': 240, '1d': 1440 };
const ALPACA_TF: Record<string, string> = { '15m': '15Min', '30m': '30Min', '1h': '1Hour', '4h': '4Hour', '1d': '1Day' };

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

if (env('VAPID_PRIVATE_KEY')) {
  webpush.setVapidDetails(env('VAPID_SUBJECT') || 'mailto:admin@example.com', env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

interface AlertRow {
  id: string;
  user_id: string;
  symbol: string | null;
  type: EAlert['type'];
  params: EAlert['params'] & { tf?: string; period?: number };
  repeat: 'once' | 'every';
  cooldown_min: number;
  market_hours_only: boolean;
  expires_at: string | null;
  active: boolean;
  note: string | null;
  last_price: number | null;
  peak_price: number | null;
  last_triggered_at: string | null;
}

interface Quote {
  price: number;
  ref: number;
}

const ticker = (s: string) => s.slice(s.indexOf(':') + 1);

async function binanceQuotes(symbols: string[]): Promise<Record<string, Quote>> {
  if (!symbols.length) return {};
  type T = { symbol: string; lastPrice: string; openPrice: string };
  const get = async (syms: string[]): Promise<T[]> => {
    const q = encodeURIComponent(JSON.stringify(syms.map(ticker)));
    const r = await fetch(`${BINANCE}/api/v3/ticker/24hr?symbols=${q}&type=MINI`);
    if (!r.ok) throw new Error(`binance ${r.status}`);
    return (await r.json()) as T[];
  };
  let rows: T[];
  try {
    rows = await get(symbols);
  } catch (e) {
    // one delisted / unknown pair makes Binance refuse the whole batch: ask one by one so the rest still work
    if (symbols.length === 1) throw e;
    const each = await Promise.allSettled(symbols.map((s) => get([s])));
    rows = each.flatMap((x) => (x.status === 'fulfilled' ? x.value : []));
    if (!rows.length) throw e;
  }
  return Object.fromEntries(rows.map((x) => [`BINANCE:${x.symbol}`, { price: +x.lastPrice, ref: +x.openPrice }]));
}

function alpacaHeaders() {
  return { 'APCA-API-KEY-ID': env('ALPACA_KEY_ID'), 'APCA-API-SECRET-KEY': env('ALPACA_SECRET_KEY') };
}

async function alpacaQuotes(symbols: string[]): Promise<Record<string, Quote>> {
  if (!symbols.length) return {};
  if (!env('ALPACA_KEY_ID')) {
    // no Alpaca secrets → keyless Yahoo prices
    const qs = await yahooQuotes(symbols);
    return Object.fromEntries(qs.map((q) => [q.symbol, { price: q.price, ref: q.ref }]));
  }
  const r = await fetch(`${ALPACA_DATA}/v2/stocks/snapshots?feed=iex&symbols=${symbols.map(ticker).join(',')}`, { headers: alpacaHeaders() });
  if (!r.ok) throw new Error(`alpaca ${r.status}`);
  const data = (await r.json()) as Record<string, { latestTrade?: { p: number }; dailyBar?: { c: number }; prevDailyBar?: { c: number } }>;
  const out: Record<string, Quote> = {};
  for (const [s, v] of Object.entries(data)) {
    const price = v.latestTrade?.p ?? v.dailyBar?.c;
    if (price != null) out[`US:${s}`] = { price, ref: v.prevDailyBar?.c ?? price };
  }
  return out;
}

/** Closed bars only (drops the bar that is still forming), and when the newest of them closed (ms). */
interface Bars {
  closes: number[];
  volumes: number[];
  lastEnd: number | null;
}

async function closedBars(symbol: string, tf: string): Promise<Bars> {
  const now = Date.now();
  const m = TF_MIN[tf];
  if (symbol.startsWith('SET:')) {
    // Thai stocks (Yahoo .BK): a bar ends one bar later or at the 16:40 close, whichever is first
    const rows = (await yahooCandles(symbol, tf, 400).catch(() => [])).map((b) => ({ start: b.time * 1000, close: b.close, volume: b.volume }));
    if (tf === '1d') {
      // holiday: no bar today — yesterday's bar was already checked, don't check (and alert) it again
      if (setHoliday(rows[rows.length - 1]?.start, now)) return { closes: [], volumes: [], lastEnd: null };
      if (rows.length && setSession(now) === 'open') rows.pop();
      return { ...cv(rows), lastEnd: null };
    }
    const done = rows.filter((b) => setBarEnd(b.start, m) <= now);
    return { ...cv(done), lastEnd: done.length ? setBarEnd(done[done.length - 1].start, m) : null };
  }
  if (symbol.startsWith('US:')) {
    // a US bar ends one bar later or at the session close, whichever is first (bars start at 9:30)
    const endOf = (startMs: number) => (tf === '1d' ? startMs + 86_400_000 : usBarEnd(startMs, m));
    let rows: { start: number; close: number; volume: number }[];
    if (!env('ALPACA_KEY_ID')) {
      rows = (await yahooCandles(symbol, tf, 400).catch(() => [])).map((b) => ({ start: b.time * 1000, close: b.close, volume: b.volume }));
      // daily: only today's bar can still be forming, and only while the market trades
      if (tf === '1d') {
        if (rows.length && marketSession(now) === 'open') rows.pop();
        return { ...cv(rows), lastEnd: null };
      }
    } else {
      const start = new Date(now - 400 * m * 60_000 * (tf === '1d' ? 1.6 : 7)).toISOString();
      const r = await fetch(
        `${ALPACA_DATA}/v2/stocks/${ticker(symbol)}/bars?timeframe=${ALPACA_TF[tf]}&limit=1000&adjustment=split&feed=iex&start=${start}`,
        { headers: alpacaHeaders() },
      );
      if (!r.ok) return { closes: [], volumes: [], lastEnd: null };
      const bars = ((await r.json()) as { bars: { t: string; c: number; v: number }[] | null }).bars ?? [];
      rows = bars.map((b) => ({ start: Date.parse(b.t), close: b.c, volume: b.v }));
      if (tf === '1d') {
        rows = rows.filter((b) => b.start + 86_400_000 <= now || marketSession(now) !== 'open');
        return { ...cv(rows), lastEnd: null };
      }
    }
    const done = rows.filter((b) => endOf(b.start) <= now);
    return { ...cv(done), lastEnd: done.length ? endOf(done[done.length - 1].start) : null };
  }
  const r = await fetch(`${BINANCE}/api/v3/klines?symbol=${ticker(symbol)}&interval=${tf}&limit=500`);
  if (!r.ok) return { closes: [], volumes: [], lastEnd: null };
  const rows = ((await r.json()) as [number, string, string, string, string, string, number][]).filter((k) => k[6] < now);
  return { closes: rows.map((k) => +k[4]), volumes: rows.map((k) => +k[5]), lastEnd: rows.length ? rows[rows.length - 1][6] + 1 : null };
}

/** priced in baht: Thai stocks and Thai gold */
const inThb = (s: string) => s.startsWith('SET:') || s.startsWith('GOLD:');

const cv = (rows: { close: number; volume: number }[]) => ({ closes: rows.map((b) => b.close), volumes: rows.map((b) => b.volume ?? 0) });

/**
 * Cheap pre-check, before any bars are fetched: could a bar of this timeframe have closed in the
 * previous minute? (The exact answer comes from the bars themselves: `barClosedJustNow`.)
 */
function barMayHaveClosed(tf: string, symbol: string, nowMs: number): boolean {
  const m = TF_MIN[tf];
  if (!m) return false;
  // shortcut: Thai gold has no indicator alerts (its bars are derived from COMEX × THB), add if asked
  if (symbol.startsWith('GOLD:')) return false;
  if (symbol.startsWith('SET:')) {
    if (tf === '1d') return setSession(nowMs - 60_000) === 'open' && setSession(nowMs) !== 'open';
    return setSession(nowMs - 60_000) === 'open';
  }
  if (symbol.startsWith('US:')) {
    // daily: right after the close · intraday: only while the session ran a minute ago
    if (tf === '1d') return marketSession(nowMs - 60_000) === 'open' && marketSession(nowMs) !== 'open';
    return marketSession(nowMs - 60_000) === 'open';
  }
  return Math.floor(nowMs / 60_000) % m === 1; // crypto bars are aligned to UTC
}

function toE(a: AlertRow): EAlert {
  return {
    id: a.id,
    symbol: a.symbol,
    type: a.type,
    params: a.params,
    repeat: a.repeat,
    cooldownMin: a.cooldown_min,
    expiresAt: a.expires_at ? Date.parse(a.expires_at) : undefined,
    active: a.active,
    lastPrice: a.last_price == null ? undefined : Number(a.last_price),
    peakPrice: a.peak_price == null ? undefined : Number(a.peak_price),
    lastTriggeredAt: a.last_triggered_at ? Date.parse(a.last_triggered_at) : undefined,
  };
}

function minutesOfDay(ms: number, tz: string): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
  const h = Number(p.find((x) => x.type === 'hour')?.value);
  const mi = Number(p.find((x) => x.type === 'minute')?.value);
  return h * 60 + mi;
}
const hhmm = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);

async function sendPush(userId: string, payload: Record<string, unknown>): Promise<boolean> {
  if (!env('VAPID_PRIVATE_KEY')) return false;
  const { data: subs } = await db.from('push_subscriptions').select('id, endpoint, subscription').eq('user_id', userId);
  let sent = false;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify(payload), { TTL: 3600, urgency: 'high' });
      sent = true;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id);
      else console.error('push failed', code, (e as Error).message);
    }
  }
  return sent;
}

/** DCA reminders: on each plan's day, once, after its reminder time (user's time zone). */
async function remindDca(now: number): Promise<number> {
  const { data: plans, error } = await db.from('dca_plans').select('*').eq('active', true).is('deleted_at', null);
  if (error) throw error;
  const tzOf: Record<string, string> = {};
  let sent = 0;
  for (const p of plans ?? []) {
    if (!(p.user_id in tzOf)) {
      const { data } = await db.from('user_settings').select('timezone').eq('user_id', p.user_id).maybeSingle();
      tzOf[p.user_id] = data?.timezone || 'Asia/Bangkok';
    }
    const tz = tzOf[p.user_id];
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(now));
    const plan = {
      frequency: p.frequency,
      day: Number(p.day),
      remindTime: String(p.remind_time ?? '09:00').slice(0, 5),
      startDate: p.start_date,
      active: p.active,
      lastDoneOn: p.last_done_on,
      lastRemindedOn: p.last_reminded_on,
    };
    if (!shouldRemind(plan, today, minutesOfDay(now, tz))) continue;
    const round = pendingRound(plan, today)!;
    // bought it already (even without the DCA button)? then the round is done — no reminder
    const { data: bought } = await db
      .from('trades')
      .select('id')
      .eq('user_id', p.user_id)
      .eq('symbol', p.symbol)
      .eq('type', 'buy')
      .gte('trade_date', round)
      .is('deleted_at', null)
      .limit(1);
    if (bought?.length) {
      await db.from('dca_plans').update({ last_done_on: round, updated_at: new Date(now).toISOString() }).eq('id', p.id);
      continue;
    }
    // claim the reminder first so overlapping runs never send it twice
    const { data: claimed } = await db
      .from('dca_plans')
      .update({ last_reminded_on: today })
      .eq('id', p.id)
      .or(`last_reminded_on.is.null,last_reminded_on.neq.${today}`)
      .select('id');
    if (!claimed?.length) continue;
    const amount = `${Number(p.amount).toLocaleString('en-US')} ${p.currency === 'THB' ? 'บาท' : 'USD'}`;
    const late = daysLate(round, today);
    await sendPush(p.user_id, {
      title: late ? `⏰ ยังไม่ได้ DCA ${ticker(p.symbol)} รอบนี้` : `💰 ถึงรอบ DCA ${ticker(p.symbol)}`,
      body: late
        ? `เลยมา ${late} วันแล้ว — ซื้อ ${ticker(p.symbol)} ${amount} แล้วแตะเพื่อบันทึก หรือข้ามรอบนี้ในแอป`
        : `วันนี้ซื้อ ${ticker(p.symbol)} ${amount} ตามแผน — แตะเพื่อบันทึก`,
      tag: `dca-${p.id}`,
      dca: p.id,
    });
    sent++;
  }
  return sent;
}

async function run(): Promise<Record<string, unknown>> {
  const now = Date.now();
  let dca = 0;
  try {
    dca = await remindDca(now);
  } catch (e) {
    console.error('dca reminders failed', (e as Error).message);
  }
  const { data: rows, error } = await db.from('alerts').select('*').eq('active', true).is('deleted_at', null);
  if (error) throw error;
  const alerts = (rows ?? []) as AlertRow[];
  if (!alerts.length) return { checked: 0, dca };

  // prices
  const syms = new Set<string>();
  for (const a of alerts) if (a.symbol) syms.add(a.symbol);
  const portfolioUsers = new Set(alerts.filter((a) => a.type === 'avg_cost' || a.type === 'portfolio' || a.type === 'summary').map((a) => a.user_id));
  const tradesByUser: Record<string, PTrade[]> = {};
  if (portfolioUsers.size) {
    // page through: one request returns at most 1000 rows, and a cut-off list would give a wrong average cost
    // deno-lint-ignore no-explicit-any
    const trades: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from('trades').select('*').in('user_id', [...portfolioUsers]).is('deleted_at', null).order('id').range(from, from + 999);
      if (error) {
        // no portfolio rather than a partial one: avg-cost / portfolio alerts just wait for the next run
        console.error('trades', error.message);
        trades.length = 0;
        break;
      }
      trades.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    for (const t of trades) {
      (tradesByUser[t.user_id] ??= []).push({
        id: t.id,
        symbol: t.symbol,
        type: t.type,
        date: t.trade_date,
        time: t.trade_time ?? undefined,
        qty: Number(t.qty),
        price: Number(t.price),
        fee: Number(t.fee),
        tax: t.tax == null ? undefined : Number(t.tax),
        createdAt: Date.parse(t.created_at),
      });
      syms.add(t.symbol);
    }
  }
  const all = [...syms];
  const thSyms = all.filter(inThb);
  const [cq, uq, tq, fxq] = await Promise.allSettled([
    binanceQuotes(all.filter((s) => s.startsWith('BINANCE:'))),
    alpacaQuotes(all.filter((s) => s.startsWith('US:'))),
    // Thai stocks: always Yahoo (.BK) · Thai gold: Gold Traders Association
    thSyms.length ? yahooQuotes(thSyms) : Promise.resolve([]),
    // baht → USD for portfolio totals that hold Thai stocks, and for amounts shown in baht
    thSyms.length || alerts.some((a) => a.type === 'summary' || a.type === 'portfolio') ? yahooUsdThb() : Promise.resolve(null),
  ]);
  const quotes: Record<string, Quote> = { ...(cq.status === 'fulfilled' ? cq.value : {}), ...(uq.status === 'fulfilled' ? uq.value : {}) };
  // newest Thai trade: none today after the open = holiday (prices are yesterday's)
  let setLast = 0;
  if (tq.status === 'fulfilled')
    for (const q of tq.value) {
      quotes[q.symbol] = { price: q.price, ref: q.ref };
      // gold trades on Saturdays and SET holidays
      if (q.symbol.startsWith('SET:')) setLast = Math.max(setLast, q.time);
    }
  const usdThb = fxq.status === 'fulfilled' ? fxq.value : null;
  const setOpen = setSession(now) === 'open' && !setHoliday(setLast || null, now);
  const usOpen = marketSession(now) === 'open';
  const usAny = marketSession(now) !== 'closed';
  const mto = minutesToOpen(now);

  const portfolios: Record<string, ReturnType<typeof computePortfolio>> = {};
  for (const [u, t] of Object.entries(tradesByUser)) portfolios[u] = computePortfolio(t);

  const settingsCache: Record<string, { quiet_start: string | null; quiet_end: string | null; timezone: string; display_ccy?: string | null } | null> = {};
  const indicatorCache: Record<string, Bars> = {};
  const eventsCache: Record<string, Promise<YEvents | null>> = {};
  let fired = 0;
  const userSettings = async (u: string) => {
    if (!(u in settingsCache)) {
      const { data } = await db.from('user_settings').select('quiet_start, quiet_end, timezone, display_ccy').eq('user_id', u).maybeSingle();
      settingsCache[u] = data;
    }
    return settingsCache[u];
  };

  for (const a of alerts) {
    const e = toE(a);
    const ctx: EvalContext = { now };
    if (a.symbol) {
      if (a.symbol.startsWith('US:') && (a.market_hours_only ? !usOpen : !usAny) && a.type !== 'indicator') continue;
      if (a.symbol.startsWith('SET:') && !setOpen && a.type !== 'indicator') continue;
      const q = quotes[a.symbol];
      if (q) {
        ctx.price = q.price;
        ctx.refPrice = q.ref;
      }
    }
    if (a.type === 'avg_cost' && a.symbol) {
      const h = portfolios[a.user_id]?.holdings[a.symbol];
      if (h && h.qty > 0) ctx.avgCost = h.avgCost;
    }
    if (a.type === 'portfolio') {
      const p = portfolios[a.user_id];
      if (!p) continue;
      let pnl = 0;
      let cost = 0;
      let complete = true;
      for (const h of Object.values(p.holdings)) {
        // Thai stocks are in baht: add up in USD (skip the alert without a rate)
        const f = inThb(h.symbol) ? (usdThb ? 1 / usdThb : NaN) : 1;
        if (Number.isNaN(f)) {
          complete = false;
          break;
        }
        pnl += h.realizedPnl * f;
        if (h.qty <= 0) continue;
        const q = quotes[h.symbol];
        if (!q) {
          complete = false;
          break;
        }
        pnl += unrealized(h, q.price).pnl * f;
        cost += h.totalCost * f;
      }
      if (!complete) continue;
      ctx.portfolioPnl = pnl;
      if (a.params.amount !== undefined && usdThb && (await userSettings(a.user_id))?.display_ccy === 'THB') ctx.thb = usdThb;
      ctx.portfolioPct = cost ? (pnl / cost) * 100 : 0;
    }
    if (a.type === 'market') ctx.minutesToOpen = mto;
    if (a.type === 'summary') {
      const st = await userSettings(a.user_id);
      ctx.localMin = minutesOfDay(now, st?.timezone || 'Asia/Bangkok');
      const p = portfolios[a.user_id];
      if (!p) continue;
      const rows: SummaryRow[] = [];
      for (const h of Object.values(p.holdings)) {
        if (h.qty <= 0) continue;
        const q = quotes[h.symbol];
        const f = inThb(h.symbol) ? (usdThb ? 1 / usdThb : NaN) : 1;
        if (!q || Number.isNaN(f)) continue;
        rows.push({ symbol: h.symbol, value: h.qty * q.price * f, change: h.qty * (q.price - q.ref) * f, pct: q.ref ? ((q.price - q.ref) / q.ref) * 100 : 0 });
      }
      ctx.summary = portfolioSummary(rows, st?.display_ccy === 'THB' && usdThb ? usdThb : undefined) ?? undefined;
      // earnings / XD of held stocks today or tomorrow — fetched only in the minutes the summary goes out
      const at = /^(\d{1,2}):(\d{2})$/.exec(a.params.at ?? '');
      if (ctx.summary && at && (ctx.localMin - (+at[1] * 60 + +at[2]) + 1440) % 1440 < 2) {
        const today = new Date(now).toLocaleDateString('en-CA', { timeZone: st?.timezone || 'Asia/Bangkok' });
        const ev: UpcomingEvent[] = [];
        for (const r of rows) {
          if (!r.symbol.startsWith('US:') && !r.symbol.startsWith('SET:')) continue;
          eventsCache[r.symbol] ??= yahooEvents(r.symbol).catch(() => null);
          const e = await eventsCache[r.symbol];
          if (e) ev.push(...upcomingEvents(r.symbol, e, today));
        }
        const note = eventsNote(ev, today);
        if (note) ctx.summary += `\n${note}`;
      }
    }
    if (a.type === 'indicator' && a.symbol && a.params.tf) {
      if (!barMayHaveClosed(a.params.tf, a.symbol, now)) continue;
      const key = `${a.symbol}|${a.params.tf}`;
      indicatorCache[key] ??= await closedBars(a.symbol, a.params.tf);
      const { closes, lastEnd } = indicatorCache[key];
      // evaluate each bar once, in the minute after it closes (US daily: the pre-check already is that minute)
      if (lastEnd != null && !barClosedJustNow(lastEnd, now)) continue;
      if (closes.length < 3) continue;
      if (a.params.indicator && !['rsi', 'ema_cross'].includes(a.params.indicator)) {
        ctx.closes = closes;
        ctx.volumes = indicatorCache[key].volumes;
      } else if (a.params.indicator === 'rsi') {
        const r = rsiValues(closes, a.params.period ?? 14);
        const c = r[r.length - 1];
        const p = r[r.length - 2];
        if (c != null && p != null) ctx.rsi = [p, c];
      } else if (a.params.fast && a.params.slow) {
        const f = emaValues(closes, a.params.fast);
        const s = emaValues(closes, a.params.slow);
        const n = closes.length;
        if (f[n - 1] != null && f[n - 2] != null && s[n - 1] != null && s[n - 2] != null) {
          ctx.emaFast = [f[n - 2]!, f[n - 1]!];
          ctx.emaSlow = [s[n - 2]!, s[n - 1]!];
        }
      }
    }

    const r = evaluateAlert(e, ctx);
    const patch: Record<string, unknown> = {};
    if (r.lastPrice !== undefined && r.lastPrice !== e.lastPrice) patch.last_price = r.lastPrice;
    if (r.peakPrice !== undefined && r.peakPrice !== e.peakPrice) patch.peak_price = r.peakPrice;
    // these are server-side state; don't bump updated_at (that's for user edits)
    if (Object.keys(patch).length) await db.from('alerts').update(patch).eq('id', a.id);
    if (!r.fire || !r.message) continue;

    // quiet hours
    const st = await userSettings(a.user_id);
    const quiet = st ? inQuietHours(minutesOfDay(now, st.timezone || 'Asia/Bangkok'), hhmm(st.quiet_start), hhmm(st.quiet_end)) : false;

    const { data: won } = await db.rpc('_claim_alert', {
      p_alert_id: a.id,
      p_user: a.user_id,
      p_message: r.message,
      p_price: ctx.price ?? null,
      p_source: 'server',
      p_push_sent: !quiet,
    });
    if (won !== true) continue;
    fired++;
    if (!quiet) {
      await sendPush(a.user_id, {
        title: a.symbol ? `🔔 ${ticker(a.symbol)}` : a.type === 'summary' ? '📊 สรุปพอร์ตวันนี้' : '🔔 ChartPocket',
        body: a.note ? `${r.message} — ${a.note}` : r.message,
        symbol: a.symbol,
        tag: a.id,
      });
    }
  }
  return { checked: alerts.length, fired, quotes: Object.keys(quotes).length, dca };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = (await req.json().catch(() => ({}))) as { test?: boolean };

    // test push from a signed-in user
    if (body.test) {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { data, error } = await db.auth.getUser(token);
      if (error || !data.user) return json({ error: 'Sign in required' }, 401);
      const ok = await sendPush(data.user.id, { title: 'ChartPocket', body: 'ทดสอบการแจ้งเตือน — ใช้งานได้แล้ว ✅', tag: 'test' });
      return ok ? json({ ok: true }) : json({ error: 'No push subscription for this account. Turn on push alerts first.' }, 400);
    }

    // scheduled run
    if (!env('CRON_SECRET') || req.headers.get('x-cron-secret') !== env('CRON_SECRET')) return json({ error: 'Forbidden' }, 403);
    return json(await run());
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});
