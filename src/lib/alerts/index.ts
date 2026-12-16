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
  | 'market';

export interface EAlert {
  id: string;
  symbol: string | null;
  type: EAlertType;
  params: {
    direction?: 'up' | 'down';
    price?: number;
    pct?: number;
    amount?: number;
    indicator?: 'rsi' | 'ema_cross';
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
      }
      return res;
    }
    case 'portfolio': {
      if (a.params.amount !== undefined && ctx.portfolioPnl !== undefined) {
        const dir = a.params.amount >= 0 ? 'up' : 'down';
        if (crossed(a.lastPrice, ctx.portfolioPnl, a.params.amount, dir)) {
          res.fire = true;
          res.message = `กำไรทั้งพอร์ตถึง ${fmtNum(ctx.portfolioPnl)} USD`;
        }
        res.lastPrice = ctx.portfolioPnl;
      } else if (a.params.pct !== undefined && ctx.portfolioPct !== undefined) {
        const dir = a.params.pct >= 0 ? 'up' : 'down';
        if (crossed(a.lastPrice, ctx.portfolioPct, a.params.pct, dir)) {
          res.fire = true;
          res.message = `กำไรทั้งพอร์ตถึง ${ctx.portfolioPct.toFixed(2)}%`;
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
  }
  return res;
}

/** Is `nowMin` (minutes since midnight) inside the quiet window [start, end)? Handles overnight. */
export function inQuietHours(nowMin: number, start?: number | null, end?: number | null): boolean {
  if (start == null || end == null || start === end) return false;
  if (start < end) return nowMin >= start && nowMin < end;
  return nowMin >= start || nowMin < end;
}
