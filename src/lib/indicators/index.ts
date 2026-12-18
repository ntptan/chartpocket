// Indicators are pure functions: (candles, params) => points.
// Every function returns points aligned to candle times, skipping the warm-up period.
import type { Candle, LinePoint } from '../../types';

export function sma(candles: Candle[], period: number, src: (c: Candle) => number = (c) => c.close): LinePoint[] {
  const out: LinePoint[] = [];
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += src(candles[i]);
    if (i >= period) sum -= src(candles[i - period]);
    if (i >= period - 1) out.push({ time: candles[i].time, value: sum / period });
  }
  return out;
}

/** EMA seeded with the SMA of the first `period` values (TradingView behaviour). */
export function emaValues(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  let prev = seed / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function ema(candles: Candle[], period: number): LinePoint[] {
  const vals = emaValues(candles.map((c) => c.close), period);
  return zip(candles, vals);
}

/** Wilder's RSI (RMA smoothing) — matches TradingView ta.rsi. */
export function rsiValues(closes: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = toRsi(avgGain, avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = toRsi(avgGain, avgLoss);
  }
  return out;
}

function toRsi(g: number, l: number): number {
  if (l === 0) return g === 0 ? 50 : 100;
  return 100 - 100 / (1 + g / l);
}

/**
 * Reverse RSI: the close of the last (forming) bar that would put Wilder's RSI exactly at `level`.
 * Uses only the bars before it, so the price stays put while the bar forms. null = not enough bars / below 0.
 */
export function rsiLevelPrice(closes: number[], period: number, level: number): number | null {
  const n = closes.length - 1; // the forming bar
  if (n <= period || level <= 0 || level >= 100) return null;
  let g = 0;
  let l = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) g += d;
    else l -= d;
  }
  g /= period;
  l /= period;
  for (let i = period + 1; i < n; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (period - 1) + Math.max(d, 0)) / period;
    l = (l * (period - 1) + Math.max(-d, 0)) / period;
  }
  const prev = closes[n - 1];
  const rs = level / (100 - level);
  const k = period - 1;
  // falling into it: gains decay, the drop adds to losses
  const drop = (period * (g * k / period)) / rs - l * k;
  let x: number;
  if (drop >= 0) x = prev - drop;
  else {
    // rising into it: losses decay, the rise adds to gains
    const rise = period * rs * (l * k / period) - g * k;
    x = prev + Math.max(rise, 0);
  }
  return x > 0 && Number.isFinite(x) ? x : null;
}

export interface RsiZone {
  rsi: number;
  /** close where RSI reaches the oversold level (null = would need a price under 0) */
  os: number | null;
  /** close where RSI reaches the overbought level */
  ob: number | null;
  state: 'os' | 'ob' | null;
}

/** RSI now (live price as the forming close) + the prices of both levels, for one timeframe */
export function rsiZone(closes: number[], live: number | null, period: number, low: number, high: number): RsiZone | null {
  if (closes.length < period + 2) return null;
  const c = live != null ? [...closes.slice(0, -1), live] : closes;
  const r = rsiValues(c, period);
  const rsi = r[r.length - 1];
  if (rsi == null) return null;
  return { rsi, os: rsiLevelPrice(c, period, low), ob: rsiLevelPrice(c, period, high), state: rsi <= low ? 'os' : rsi >= high ? 'ob' : null };
}

export function rsi(candles: Candle[], period = 14): LinePoint[] {
  return zip(candles, rsiValues(candles.map((c) => c.close), period));
}

export interface MacdPoint {
  time: number;
  macd: number;
  signal: number | null;
  hist: number | null;
}

export function macd(candles: Candle[], fast = 12, slow = 26, signal = 9): MacdPoint[] {
  const closes = candles.map((c) => c.close);
  const f = emaValues(closes, fast);
  const s = emaValues(closes, slow);
  const line: { i: number; v: number }[] = [];
  for (let i = 0; i < closes.length; i++) {
    const a = f[i];
    const b = s[i];
    if (a != null && b != null) line.push({ i, v: a - b });
  }
  const sig = emaValues(
    line.map((p) => p.v),
    signal,
  );
  return line.map((p, j) => ({
    time: candles[p.i].time,
    macd: p.v,
    signal: sig[j],
    hist: sig[j] == null ? null : p.v - (sig[j] as number),
  }));
}

export interface BandPoint {
  time: number;
  upper: number;
  middle: number;
  lower: number;
}

/** Bollinger Bands with population standard deviation (TradingView ta.stdev). */
export function bollinger(candles: Candle[], period = 20, mult = 2): BandPoint[] {
  const out: BandPoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (candles[j].close - mean) ** 2;
    const sd = Math.sqrt(sq / period);
    out.push({ time: candles[i].time, upper: mean + mult * sd, middle: mean, lower: mean - mult * sd });
  }
  return out;
}

/**
 * VWAP anchored to a session. For intraday bars the session resets at 00:00 UTC
 * (crypto) or at the given session-start function. For daily+ bars it is cumulative.
 */
export function vwap(candles: Candle[], sessionKey: (time: number) => number = utcDayKey): LinePoint[] {
  const out: LinePoint[] = [];
  let key = NaN;
  let pv = 0;
  let vol = 0;
  for (const c of candles) {
    const k = sessionKey(c.time);
    if (k !== key) {
      key = k;
      pv = 0;
      vol = 0;
    }
    const tp = (c.high + c.low + c.close) / 3;
    pv += tp * c.volume;
    vol += c.volume;
    out.push({ time: c.time, value: vol === 0 ? tp : pv / vol });
  }
  return out;
}

export function utcDayKey(time: number): number {
  return Math.floor(time / 86400);
}

export interface StochRsiPoint {
  time: number;
  k: number;
  d: number | null;
}

/** Stochastic RSI (TradingView defaults: 3, 3, 14, 14). */
export function stochRsi(candles: Candle[], rsiLen = 14, stochLen = 14, kSmooth = 3, dSmooth = 3): StochRsiPoint[] {
  const r = rsiValues(
    candles.map((c) => c.close),
    rsiLen,
  );
  const raw: { i: number; v: number }[] = [];
  for (let i = 0; i < r.length; i++) {
    if (r[i] == null) continue;
    const start = i - stochLen + 1;
    if (start < 0 || r[start] == null) continue;
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = start; j <= i; j++) {
      const v = r[j] as number;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    raw.push({ i, v: hi === lo ? 0 : ((r[i]! - lo) / (hi - lo)) * 100 });
  }
  const k = smaValues(
    raw.map((p) => p.v),
    kSmooth,
  );
  const kPts: { i: number; v: number }[] = [];
  raw.forEach((p, j) => {
    if (k[j] != null) kPts.push({ i: p.i, v: clamp(k[j] as number, 0, 100) });
  });
  const d = smaValues(
    kPts.map((p) => p.v),
    dSmooth,
  );
  return kPts.map((p, j) => ({ time: candles[p.i].time, k: p.v, d: d[j] == null ? null : clamp(d[j] as number, 0, 100) }));
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smaValues(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function zip(candles: Candle[], vals: (number | null)[]): LinePoint[] {
  const out: LinePoint[] = [];
  for (let i = 0; i < candles.length; i++) {
    const v = vals[i];
    if (v != null) out.push({ time: candles[i].time, value: v });
  }
  return out;
}

/** Wilder's Average True Range. */
export function atrValues(candles: Candle[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(candles.length).fill(null);
  let prev: number | null = null;
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const tr = i === 0 ? c.high - c.low : Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close));
    if (i < period) {
      sum += tr;
      if (i === period - 1) out[i] = prev = sum / period;
    } else {
      prev = ((prev as number) * (period - 1) + tr) / period;
      out[i] = prev;
    }
  }
  return out;
}

export function atr(candles: Candle[], period = 14): LinePoint[] {
  return zip(candles, atrValues(candles, period));
}

export interface TrendPoint {
  time: number;
  value: number;
  /** true = uptrend (line under price) */
  up: boolean;
}

/** Supertrend (ATR bands that flip with the trend; TradingView defaults 10, 3). */
export function supertrend(candles: Candle[], period = 10, mult = 3): TrendPoint[] {
  const a = atrValues(candles, period);
  const out: TrendPoint[] = [];
  let upper = 0;
  let lower = 0;
  let up = true;
  let started = false;
  for (let i = 0; i < candles.length; i++) {
    const v = a[i];
    if (v == null) continue;
    const c = candles[i];
    const mid = (c.high + c.low) / 2;
    const bu = mid + mult * v;
    const bl = mid - mult * v;
    const prevClose = candles[i - 1]?.close ?? c.close;
    if (!started) {
      upper = bu;
      lower = bl;
      up = c.close >= mid;
      started = true;
    } else {
      upper = bu < upper || prevClose > upper ? bu : upper;
      lower = bl > lower || prevClose < lower ? bl : lower;
      if (up && c.close < lower) up = false;
      else if (!up && c.close > upper) up = true;
    }
    out.push({ time: c.time, value: up ? lower : upper, up });
  }
  return out;
}

export type DivKind = 'bull' | 'hbull' | 'bear' | 'hbear';
export interface Divergence {
  kind: DivKind;
  /** bar indices of the two oscillator pivots (from < to) */
  from: number;
  to: number;
}

/**
 * RSI divergence as in the public "RSI Divergence Indicator" (© mohanee, MPL 2.0), re-written here:
 * pivots of the oscillator (`left` / `right` bars), each compared with the pivot before it of the same side, `minGap`..`maxGap` bars back.
 * bull = price lower low + osc higher low · hbull = price higher low + osc lower low ·
 * bear = price higher high + osc lower high · hbear = price lower high + osc higher high.
 * A pivot shows `right` bars after it formed (nothing repaints).
 */
export function divergences(
  lows: number[],
  highs: number[],
  osc: (number | null)[],
  { left = 1, right = 3, minGap = 5, maxGap = 60 }: { left?: number; right?: number; minGap?: number; maxGap?: number } = {},
): Divergence[] {
  const out: Divergence[] = [];
  let lastLow = -1;
  let lastHigh = -1;
  for (let i = left; i < osc.length - right; i++) {
    const v = osc[i];
    if (v == null) continue;
    let isLow = true;
    let isHigh = true;
    for (let k = i - left; k <= i + right && (isLow || isHigh); k++) {
      if (k === i) continue;
      const w = osc[k];
      if (w == null) {
        isLow = isHigh = false;
        break;
      }
      // strict on the left, ties allowed on the right: a flat bottom counts once
      if (k < i ? w <= v : w < v) isLow = false;
      if (k < i ? w >= v : w > v) isHigh = false;
    }
    // the original measures "bars since the last pivot" one bar late, so the gap counted is the distance − 1
    const inRange = (j: number) => j >= 0 && i - j - 1 >= minGap && i - j - 1 <= maxGap;
    if (isLow) {
      const j = lastLow;
      if (inRange(j)) {
        const o = osc[j] as number;
        if (v > o && lows[i] < lows[j]) out.push({ kind: 'bull', from: j, to: i });
        else if (v < o && lows[i] > lows[j]) out.push({ kind: 'hbull', from: j, to: i });
      }
      lastLow = i;
    }
    if (isHigh) {
      const j = lastHigh;
      if (inRange(j)) {
        const o = osc[j] as number;
        if (v < o && highs[i] > highs[j]) out.push({ kind: 'bear', from: j, to: i });
        else if (v > o && highs[i] < highs[j]) out.push({ kind: 'hbear', from: j, to: i });
      }
      lastHigh = i;
    }
  }
  return out;
}
