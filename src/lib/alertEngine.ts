// In-app alert engine: evaluates alerts on every live quote while the app is open.
// When signed in, a trigger is "claimed" via RPC so the server won't push it again.
import { usdPer } from './portfolio/ccy';
import { lastUsdThb } from './hooks/usePortfolioView';
import type { Alert } from '../types';
import { evaluateAlert, type EAlert } from './alerts';
import { computePortfolio, unrealized } from './portfolio';
import { minutesToOpen } from './data/marketClock';
import { isUS } from './data/symbols';
import type { Quote } from './data/DataProvider';
import { useAlerts } from '../store/alertStore';
import { usePortfolio } from '../store/portfolioStore';
import { useSettings } from '../store/settingsStore';
import { useAuth } from '../store/authStore';
import { useUi, toast } from '../store/uiStore';
import { supabase } from './supabase';
import { vibrate } from './format';
import { marketSession } from './data/marketClock';

const CLIENT_TYPES = new Set(['price', 'hline', 'avg_cost', 'day_change', 'trailing']);

function toE(a: Alert): EAlert {
  return a as unknown as EAlert;
}

function holdingsAvg(symbol: string): number | undefined {
  const r = computePortfolio(usePortfolio.getState().trades);
  const h = r.holdings[symbol];
  return h && h.qty > 0 ? h.avgCost : undefined;
}

let beepCtx: AudioContext | null = null;
function beep(): void {
  if (!useSettings.getState().sound) return;
  try {
    beepCtx ??= new AudioContext();
    const o = beepCtx.createOscillator();
    const g = beepCtx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, beepCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, beepCtx.currentTime + 0.4);
    o.connect(g).connect(beepCtx.destination);
    o.start();
    o.stop(beepCtx.currentTime + 0.4);
  } catch {
    /* audio blocked until user gesture */
  }
}

async function claim(a: Alert, message: string, price?: number): Promise<boolean> {
  const user = useAuth.getState().user;
  if (!supabase || !user) return true;
  const { data, error } = await supabase.rpc('claim_alert', { p_alert_id: a.id, p_message: message, p_price: price ?? null, p_source: 'client' });
  if (error || data === null) return true; // offline or alert not synced yet → still notify locally
  return data === true;
}

const firing = new Set<string>();

async function fire(a: Alert, message: string, price?: number): Promise<void> {
  if (firing.has(a.id)) return;
  firing.add(a.id);
  const st = useAlerts.getState();
  const now = Date.now();
  st.update(a.id, { lastTriggeredAt: now, active: a.repeat === 'every' });
  try {
    const won = await claim(a, message, price);
    if (!won) return;
    st.addEvent({ alertId: a.id, symbol: a.symbol, message: a.note ? `${message} — ${a.note}` : message, price, source: 'client' });
    toast(`🔔 ${message}${a.note ? ` — ${a.note}` : ''}`, 'alert', 8000);
    vibrate([200, 100, 200]);
    beep();
  } finally {
    firing.delete(a.id);
  }
}

export function onQuote(q: Quote): void {
  const alerts = useAlerts.getState().alerts;
  const now = Date.now();
  for (const a of alerts) {
    if (a.deletedAt || !a.active || a.symbol !== q.symbol || !CLIENT_TYPES.has(a.type)) continue;
    if (isUS(q.symbol) && a.marketHoursOnly !== false && marketSession(now) !== 'open') continue;
    const r = evaluateAlert(toE(a), {
      price: q.price,
      refPrice: q.ref,
      avgCost: a.type === 'avg_cost' ? holdingsAvg(q.symbol) : undefined,
      now,
    });
    const patch: Partial<Alert> = {};
    if (r.lastPrice !== undefined) patch.lastPrice = r.lastPrice;
    if (r.peakPrice !== undefined && r.peakPrice !== a.peakPrice) patch.peakPrice = r.peakPrice;
    useAlerts.getState().patchState(a.id, patch);
    if (r.fire && r.message) void fire(a, r.message, q.price);
  }
}

/** Portfolio + market alerts are checked on a timer. */
export function checkTimers(): void {
  const alerts = useAlerts.getState().alerts.filter((a) => !a.deletedAt && a.active);
  const now = Date.now();
  const port = alerts.filter((a) => a.type === 'portfolio');
  if (port.length) {
    const quotes = useUi.getState().quotes;
    const res = computePortfolio(usePortfolio.getState().trades);
    let cost = 0;
    let pnl = 0;
    let complete = true;
    for (const h of Object.values(res.holdings)) {
      // Thai stocks are in baht: add everything up in USD
      const f = usdPer(h.symbol, lastUsdThb());
      pnl += h.realizedPnl * f;
      if (h.qty <= 0) continue;
      const q = quotes[h.symbol];
      if (!q) {
        complete = false;
        continue;
      }
      const u = unrealized(h, q.price);
      pnl += u.pnl * f;
      cost += h.totalCost * f;
    }
    if (complete) {
      for (const a of port) {
        const r = evaluateAlert(toE(a), { portfolioPnl: pnl, portfolioPct: cost ? (pnl / cost) * 100 : 0, now, thb: useSettings.getState().displayCcy === 'THB' ? (lastUsdThb() ?? undefined) : undefined });
        useAlerts.getState().patchState(a.id, { lastPrice: r.lastPrice });
        if (r.fire && r.message) void fire(a, r.message);
      }
    }
  }
  for (const a of alerts.filter((x) => x.type === 'market')) {
    const r = evaluateAlert(toE(a), { minutesToOpen: minutesToOpen(now), now });
    if (r.fire && r.message) void fire(a, r.message);
  }
}
