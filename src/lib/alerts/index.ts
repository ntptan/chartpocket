// Alert evaluation — pure functions shared by the app and the check-alerts Edge Function.
// This file is copied to supabase/functions/_shared by `npm run sync-shared`.
// Keep it dependency-free.

export type EAlertType =
  | 'price'
  | 'hline'
  | 'avg_cost'
  | 'day_change'
  | 'trailing'
  | 'indicator'
  | 'portfolio'
  | 'market'
  | 'summary';

export interface EAlert {
  id: string;
  symbol: string | null;
  type: EAlertType;
  params: {
    direction?: 'up' | 'down';
    price?: number;
    pct?: number;
    amount?: number;
    indicator?: BarIndicator;
    tf?: string;
    period?: number;
    /** ma_cross: which average */
    ma?: 'ema' | 'sma';
    /** volume: multiple of the 20-bar average */
    mult?: number;
    /** breakout: highest / lowest close of this many earlier bars */
    bars?: number;
    /** summary: local time 'HH:MM' */
    at?: string;
    below?: number;
    above?: number;
    fast?: number;
    slow?: number;
    minutesBefore?: number;
    /** trend line alert: the level moves along this line (times in seconds) */
    line?: AlertLine;
  };
  repeat: 'once' | 'every';
  cooldownMin?: number;
  expiresAt?: number;
  active: boolean;
  lastPrice?: number;
  peakPrice?: number;
  lastTriggeredAt?: number;
}

/** a trend line through two points (unix seconds, price) */
export interface AlertLine {
  t1: number;
  p1: number;
  t2: number;
  p2: number;
}

/** price of a trend line at time t (seconds), extended both ways */
export function linePrice(l: AlertLine, t: number): number {
  if (l.t2 === l.t1) return l.p1;
  return l.p1 + ((l.p2 - l.p1) * (t - l.t1)) / (l.t2 - l.t1);
}

export type BarIndicator = 'rsi' | 'ema_cross' | 'macd_cross' | 'ma_cross' | 'volume' | 'breakout';

export interface EvalContext {
  /** current price of alert.symbol */
  price?: number;
  /** reference price for day_change (prev close / 24h open) */
  refPrice?: number;
  /** average cost of the holding (avg_cost) */
  avgCost?: number;
  /** portfolio unrealized+realized P/L in USD (portfolio) */
  portfolioPnl?: number;
  /** portfolio P/L percent of cost (portfolio) */
  portfolioPct?: number;
  /** indicator: last two values of the series (prev, curr) for crossing checks */
  rsi?: [number, number];
  emaFast?: [number, number];
  emaSlow?: [number, number];
  /** macd_cross / ma_cross / volume / breakout: closed bars, oldest to newest (last = the bar that just closed) */
  closes?: number[];
  volumes?: number[];
  /** summary: minutes since local midnight in the user's timezone, and the text to send */
  localMin?: number;
  summary?: string;
  /** baht per USD when the user shows money in baht (portfolio-level amounts only) */
  thb?: number;
  /** market: minutes until US market opens (negative = already open) */
  minutesToOpen?: number;
  now: number;
}

export interface EvalResult {
  fire: boolean;
  message?: string;
  /** state updates to persist */
  lastPrice?: number;
  peakPrice?: number;
}

/** Can the alert fire now (active, not expired, cooldown over)? */
export function canFire(a: EAlert, now: number): boolean {
  if (!a.active) return false;
  if (a.expiresAt && now > a.expiresAt) return false;
  if (a.lastTriggeredAt) {
    if (a.repeat === 'once') return false;
    const cd = (a.cooldownMin ?? 30) * 60_000;
    if (now - a.lastTriggeredAt < cd) return false;
  }
  return true;
}

/** True when the move from prev → curr crossed `level` in `dir`. Touching counts. */
export function crossed(prev: number | undefined, curr: number, level: number, dir: 'up' | 'down'): boolean {
  if (prev === undefined || Number.isNaN(prev)) {
    // first observation: fire only if already beyond the level
    return dir === 'up' ? curr >= level : curr <= level;
  }
  if (dir === 'up') return prev < level && curr >= level;
  return prev > level && curr <= level;
}

export function fmtNum(n: number): string {
  const abs = Math.abs(n);
  const dp = abs >= 1000 ? 2 : abs >= 1 ? 2 : abs >= 0.01 ? 4 : 8;
  return n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function shortSymbol(id: string | null): string {
  if (!id) return '';
  const i = id.indexOf(':');
  return i >= 0 ? id.slice(i + 1) : id;
}

export function evaluateAlert(a: EAlert, ctx: EvalContext): EvalResult {
  const p = ctx.price;
  const sym = shortSymbol(a.symbol);
  const res: EvalResult = { fire: false };
  if (p !== undefined) res.lastPrice = p;

  // trailing keeps updating its peak even while it cannot fire
  if (a.type === 'trailing' && p !== undefined) {
    res.peakPrice = Math.max(a.peakPrice ?? p, p);
  }
  if (!canFire(a, ctx.now)) return res;

  switch (a.type) {
    case 'price':
    case 'hline': {
      const ln = a.params.line;
      const level = ln ? linePrice(ln, ctx.now / 1000) : a.params.price;
      if (p === undefined || level === undefined) return res;
      const dir = a.params.direction ?? (p < level ? 'up' : 'down');
      if (crossed(a.lastPrice, p, level, dir)) {
        res.fire = true;
        res.message = ln
          ? `${sym} ${dir === 'up' ? 'ทะลุเส้นเทรนด์ขึ้น' : 'หลุดเส้นเทรนด์ลง'} ที่ ${fmtNum(level)} (ตอนนี้ ${fmtNum(p)})`
          : `${sym} ${dir === 'up' ? 'ขึ้นถึง' : 'ลงถึง'} ${fmtNum(level)} (ตอนนี้ ${fmtNum(p)})`;
      }
      return res;
    }
    case 'avg_cost': {
      if (p === undefined || !ctx.avgCost || a.params.pct === undefined) return res;
      const level = ctx.avgCost * (1 + a.params.pct / 100);
      const dir = a.params.pct >= 0 ? 'up' : 'down';
      const prevPct = a.lastPrice !== undefined ? a.lastPrice : undefined;
      if (crossed(prevPct, p, level, dir)) {
        res.fire = true;
        res.message = `${sym} ${a.params.pct > 0 ? 'กำไร +' : 'ขาดทุน '}${a.params.pct}% จากทุน ${fmtNum(ctx.avgCost)} (ตอนนี้ ${fmtNum(p)})`;
      }
      return res;
    }
    case 'day_change': {
      if (p === undefined || !ctx.refPrice || a.params.pct === undefined) return res;
      const ch = ((p - ctx.refPrice) / ctx.refPrice) * 100;
      const prevCh = a.lastPrice !== undefined ? ((a.lastPrice - ctx.refPrice) / ctx.refPrice) * 100 : undefined;
      const thr = Math.abs(a.params.pct);
      const was = prevCh !== undefined && Math.abs(prevCh) >= thr;
      if (Math.abs(ch) >= thr && !was) {
        res.fire = true;
        res.message = `${sym} ${ch >= 0 ? '+' : ''}${ch.toFixed(2)}% วันนี้ (ตอนนี้ ${fmtNum(p)})`;
      }
      return res;
    }
    case 'trailing': {
      if (p === undefined || a.params.pct === undefined) return res;
      const peak = res.peakPrice ?? p;
      const drop = ((peak - p) / peak) * 100;
      if (drop >= Math.abs(a.params.pct)) {
        res.fire = true;
        res.message = `${sym} ย่อลง ${drop.toFixed(2)}% จากจุดสูงสุด ${fmtNum(peak)} (ตอนนี้ ${fmtNum(p)})`;
      }
      return res;
    }
    case 'indicator': {
      if (a.params.indicator === 'rsi' && ctx.rsi) {
        const [prev, curr] = ctx.rsi;
        if (a.params.below !== undefined && crossed(prev, curr, a.params.below, 'down')) {
          res.fire = true;
          res.message = `${sym} RSI ลงต่ำกว่า ${a.params.below} (${curr.toFixed(1)})`;
        } else if (a.params.above !== undefined && crossed(prev, curr, a.params.above, 'up')) {
          res.fire = true;
          res.message = `${sym} RSI ขึ้นเกิน ${a.params.above} (${curr.toFixed(1)})`;
        }
      } else if (a.params.indicator === 'ema_cross' && ctx.emaFast && ctx.emaSlow) {
        const dPrev = ctx.emaFast[0] - ctx.emaSlow[0];
        const dCurr = ctx.emaFast[1] - ctx.emaSlow[1];
        if (dPrev <= 0 && dCurr > 0) {
          res.fire = true;
          res.message = `${sym} EMA ${a.params.fast} ตัดขึ้นเหนือ EMA ${a.params.slow}`;
        } else if (dPrev >= 0 && dCurr < 0) {
          res.fire = true;
          res.message = `${sym} EMA ${a.params.fast} ตัดลงใต้ EMA ${a.params.slow}`;
        }
      } else if (ctx.closes) {
        const msg = barSignal(a.params, ctx.closes, ctx.volumes);
        if (msg) {
          res.fire = true;
          res.message = `${sym} ${msg}`;
        }
      }
      return res;
    }
    case 'portfolio': {
      if (a.params.amount !== undefined && ctx.portfolioPnl !== undefined) {
        const dir = a.params.amount >= 0 ? 'up' : 'down';
        if (crossed(a.lastPrice, ctx.portfolioPnl, a.params.amount, dir)) {
          res.fire = true;
          res.message = `กำไรทั้งพอร์ตถึง ${cash(ctx.portfolioPnl, ctx.thb)}`;
        }
        res.lastPrice = ctx.portfolioPnl;
      } else if (a.params.pct !== undefined && ctx.portfolioPct !== undefined) {
        const dir = a.params.pct >= 0 ? 'up' : 'down';
        if (crossed(a.lastPrice, ctx.portfolioPct, a.params.pct, dir)) {
          res.fire = true;
          res.message = `${a.params.pct >= 0 ? 'กำไร' : 'ขาดทุน'}ทั้งพอร์ตถึง ${Math.abs(ctx.portfolioPct).toFixed(2)}%`;
        }
        res.lastPrice = ctx.portfolioPct;
      }
      return res;
    }
    case 'market': {
      if (ctx.minutesToOpen === undefined) return res;
      const before = a.params.minutesBefore ?? 0;
      // fire within a 2-minute window so a 1-minute cron cannot miss it
      if (ctx.minutesToOpen <= before && ctx.minutesToOpen > before - 2) {
        res.fire = true;
        res.message = before > 0 ? `ตลาด US จะเปิดในอีก ${before} นาที` : 'ตลาด US เปิดแล้ว';
      }
      return res;
    }
    case 'summary': {
      const at = hhmmToMin(a.params.at);
      if (at === null || ctx.localMin === undefined || !ctx.summary) return res;
      // 2-minute window so a 1-minute cron cannot miss it; the cooldown stops a second send
      const d = (ctx.localMin - at + 1440) % 1440;
      if (d < 2) {
        res.fire = true;
        res.message = ctx.summary;
      }
      return res;
    }
  }
  return res;
}

function hhmmToMin(t?: string): number | null {
  const m = t ? /^(\d{1,2}):(\d{2})$/.exec(t) : null;
  return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
}

// small copies of the averages: this file stays dependency-free (it is shared with the Edge Function)
function emaArr(v: number[], n: number): number[] {
  const k = 2 / (n + 1);
  const out: number[] = [];
  v.forEach((x, i) => out.push(i ? x * k + out[i - 1] * (1 - k) : x));
  return out;
}
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

/**
 * Signal of a bar-based indicator alert on the bar that just closed (last of `closes`), or null.
 * direction 'up' / 'down' limits it to one side; unset = either.
 */
export function barSignal(p: EAlert['params'], closes: number[], volumes?: number[]): string | null {
  const n = closes.length;
  const c = closes[n - 1];
  const up = p.direction !== 'down';
  const down = p.direction !== 'up';
  const chg = n >= 2 ? ((c - closes[n - 2]) / closes[n - 2]) * 100 : 0;
  const pct = `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
  const tf = p.tf ? ` · ${p.tf}` : '';
  switch (p.indicator) {
    case 'macd_cross': {
      // EMA needs a run-in before it settles: ask for a few times the slow length
      if (n < 26 * 3) return null;
      const f = emaArr(closes, 12);
      const s = emaArr(closes, 26);
      const m = f.map((x, i) => x - s[i]);
      const sig = emaArr(m, 9);
      const d0 = m[n - 2] - sig[n - 2];
      const d1 = m[n - 1] - sig[n - 1];
      if (up && d0 <= 0 && d1 > 0) return `MACD ตัดขึ้นเหนือเส้น Signal${m[n - 1] < 0 ? ' (ใต้ศูนย์)' : ''}${tf}`;
      if (down && d0 >= 0 && d1 < 0) return `MACD ตัดลงใต้เส้น Signal${m[n - 1] > 0 ? ' (เหนือศูนย์)' : ''}${tf}`;
      return null;
    }
    case 'ma_cross': {
      const len = p.period ?? 200;
      if (n < len + 1 || (p.ma !== 'sma' && n < len * 2)) return null;
      const avg = p.ma === 'sma' ? [mean(closes.slice(n - 1 - len, n - 1)), mean(closes.slice(n - len))] : emaArr(closes, len).slice(-2);
      const name = `${p.ma === 'sma' ? 'SMA' : 'EMA'} ${len}`;
      if (up && closes[n - 2] <= avg[0] && c > avg[1]) return `ปิดยืนเหนือ ${name} (${fmtNum(c)})${tf}`;
      if (down && closes[n - 2] >= avg[0] && c < avg[1]) return `ปิดหลุดใต้ ${name} (${fmtNum(c)})${tf}`;
      return null;
    }
    case 'volume': {
      if (!volumes || volumes.length !== n || n < 21) return null;
      const avg = mean(volumes.slice(n - 21, n - 1));
      const x = avg > 0 ? volumes[n - 1] / avg : 0;
      if (x < (p.mult ?? 3)) return null;
      if ((chg >= 0 && !up) || (chg < 0 && !down)) return null;
      return `วอลุ่มสูง ${x.toFixed(1)} เท่าของเฉลี่ย 20 แท่ง · ราคา ${pct}${tf}`;
    }
    case 'breakout': {
      const len = p.bars ?? 50;
      if (n < len + 1) return null;
      const prev = closes.slice(n - 1 - len, n - 1);
      if (up && c > Math.max(...prev)) return `ปิดสูงสุดในรอบ ${len} แท่ง (${fmtNum(c)})${tf}`;
      if (down && c < Math.min(...prev)) return `ปิดต่ำสุดในรอบ ${len} แท่ง (${fmtNum(c)})${tf}`;
      return null;
    }
  }
  return null;
}

export interface SummaryRow {
  symbol: string;
  /** value and today's change, both USD */
  value: number;
  change: number;
  /** today's change of the price, percent */
  pct: number;
}

/** Daily portfolio summary text, or null with nothing held. */
/** USD amount as $1,234 — or ฿41,000 when `thb` (baht per USD) is given. */
export function cash(usd: number, thb?: number): string {
  const x = thb ? usd * thb : usd;
  return `${x < 0 ? '-' : ''}${thb ? '฿' : '$'}${Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function portfolioSummary(rows: SummaryRow[], thb?: number): string | null {
  if (!rows.length) return null;
  const value = rows.reduce((s, r) => s + r.value, 0);
  const change = rows.reduce((s, r) => s + r.change, 0);
  const base = value - change;
  const pct = base > 0 ? (change / base) * 100 : 0;
  const money = (x: number) => cash(x, thb);
  const sign = (x: number) => (x >= 0 ? '+' : '');
  let out = `พอร์ต ${money(value)} · วันนี้ ${sign(change)}${money(change)} (${sign(pct)}${pct.toFixed(2)}%)`;
  if (rows.length > 1) {
    const by = [...rows].sort((a, b) => b.pct - a.pct);
    const best = by[0];
    const worst = by[by.length - 1];
    if (best.pct > 0) out += ` · ขึ้นมากสุด ${shortSymbol(best.symbol)} +${best.pct.toFixed(2)}%`;
    if (worst.pct < 0) out += ` · ลงมากสุด ${shortSymbol(worst.symbol)} ${worst.pct.toFixed(2)}%`;
  }
  return out;
}

/** Is `nowMin` (minutes since midnight) inside the quiet window [start, end)? Handles overnight. */
export function inQuietHours(nowMin: number, start?: number | null, end?: number | null): boolean {
  if (start == null || end == null || start === end) return false;
  if (start < end) return nowMin >= start && nowMin < end;
  return nowMin >= start || nowMin < end;
}

// ── earnings / ex-dividend dates (Yahoo via us-data / check-alerts) ──────────
export interface MarketEvents {
  earnings: string | null;
  earningsEst: boolean;
  exDiv: string | null;
  divs: { date: string; amount: number }[];
}

export interface UpcomingEvent {
  symbol: string;
  kind: 'earnings' | 'exdiv';
  date: string; // YYYY-MM-DD at the exchange
  /** guessed: earnings range / ex-div date from the usual gap between past dividends */
  est: boolean;
  /** ex-div: last dividend per share */
  amount?: number;
}

const dayMs = 86_400_000;
const isoAdd = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * dayMs).toISOString().slice(0, 10);

/** Next earnings and ex-dividend date on or after `today`; ex-div guessed from the median gap of past ones. */
export function upcomingEvents(symbol: string, ev: MarketEvents, today: string): UpcomingEvent[] {
  const out: UpcomingEvent[] = [];
  if (ev.earnings && ev.earnings >= today) out.push({ symbol, kind: 'earnings', date: ev.earnings, est: ev.earningsEst });
  const divs = ev.divs.filter((d) => d.date < today);
  const amount = ev.divs[ev.divs.length - 1]?.amount;
  if (ev.exDiv && ev.exDiv >= today) out.push({ symbol, kind: 'exdiv', date: ev.exDiv, est: false, amount });
  else if (divs.length >= 2) {
    const gaps = divs.slice(1).map((d, i) => (Date.parse(d.date) - Date.parse(divs[i].date)) / dayMs).sort((a, b) => a - b);
    const gap = Math.round(gaps[Math.floor(gaps.length / 2)]);
    const last = divs[divs.length - 1].date;
    // stopped paying: no guess when the last one is far overdue
    if (gap >= 20 && Date.parse(today) - Date.parse(last) < gap * 1.5 * dayMs) {
      let d = isoAdd(last, gap);
      while (d < today) d = isoAdd(d, gap);
      out.push({ symbol, kind: 'exdiv', date: d, est: true, amount });
    }
  }
  return out;
}

/** "พรุ่งนี้ NVDA ประกาศงบ · KO ขึ้น XD" for the morning summary, or '' when nothing is on today/tomorrow. */
export function eventsNote(events: UpcomingEvent[], today: string): string {
  const tomorrow = isoAdd(today, 1);
  const say = (e: UpcomingEvent) => `${shortSymbol(e.symbol)} ${e.kind === 'earnings' ? 'ประกาศงบ' : 'ขึ้น XD'}${e.est ? ' (ประมาณ)' : ''}`;
  const part = (d: string, label: string) => {
    const list = events.filter((e) => e.date === d);
    return list.length ? `${label} ${list.map(say).join(', ')}` : '';
  };
  return [part(today, 'วันนี้'), part(tomorrow, 'พรุ่งนี้')].filter(Boolean).join(' · ');
}
