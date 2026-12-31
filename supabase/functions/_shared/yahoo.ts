// Keyless US stock data from Yahoo Finance's public chart/search endpoints.
// Used by the us-data proxy (browser can't call Yahoo directly: no CORS) and by check-alerts
// when no Alpaca secrets are configured. Pure fetch + parsing, no Deno/Node specific APIs.

export interface YCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface YQuote {
  symbol: string;
  price: number;
  ref: number;
  time: number;
}

const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; ChartPocket/1.0)', Accept: 'application/json' };

/** App id → Yahoo ticker: US:BRK.B → BRK-B · SET:PTT → PTT.BK (Thai stocks) · THB=X as it is */
export const toYahoo = (t: string) => {
  const u = t.toUpperCase();
  if (u.startsWith('SET:')) return `${u.slice(4)}.BK`;
  return u.replace(/^US:/, '').replace(/\./g, '-');
};
/** Yahoo ticker → app id */
export const fromYahoo = (t: string) => {
  const u = t.toUpperCase();
  if (u.endsWith('.BK')) return `SET:${u.slice(0, -3)}`;
  return `US:${u.replace(/-/g, '.')}`;
};

/** Where a symbol trades: time zone, regular session open, and the time after which Yahoo's extra ticks are dropped. */
interface Exchange {
  tz: string;
  /** minutes after midnight */
  open: number;
  /** intraday bars stamped at or after this time (HH:mm) aren't real bars */
  cutoff: string;
}
const US: Exchange = { tz: 'America/New_York', open: 570, cutoff: '16:00' };
// SET: 10:00–12:30 and 14:30–16:30 (+ close auction)
const SET: Exchange = { tz: 'Asia/Bangkok', open: 600, cutoff: '17:00' };
const exchangeOf = (sym: string): Exchange => (toYahoo(sym).endsWith('.BK') ? SET : US);

async function yget<T>(path: string): Promise<T> {
  let last = 0;
  for (const h of HOSTS) {
    const r = await fetch(h + path, { headers: UA });
    if (r.ok) return (await r.json()) as T;
    last = r.status;
    if (r.status === 404) break;
  }
  throw new Error(`yahoo ${last}`);
}

// timeframe → Yahoo interval, seconds per bar, and how far back Yahoo serves that interval
const TF: Record<string, { iv: string; sec: number; maxBack: number }> = {
  '1m': { iv: '1m', sec: 60, maxBack: 7 * 86400 },
  '5m': { iv: '5m', sec: 300, maxBack: 59 * 86400 },
  '15m': { iv: '15m', sec: 900, maxBack: 59 * 86400 },
  '30m': { iv: '30m', sec: 1800, maxBack: 59 * 86400 },
  '1h': { iv: '60m', sec: 3600, maxBack: 729 * 86400 },
  '4h': { iv: '60m', sec: 14400, maxBack: 729 * 86400 },
  '1d': { iv: '1d', sec: 86400, maxBack: 40 * 365 * 86400 },
  '1w': { iv: '1wk', sec: 604800, maxBack: 40 * 365 * 86400 },
  '1M': { iv: '1mo', sec: 2592000, maxBack: 40 * 365 * 86400 },
};

interface ChartResult {
  meta: {
    symbol: string;
    regularMarketPrice?: number;
    chartPreviousClose?: number;
    previousClose?: number;
    regularMarketTime?: number;
    regularMarketDayHigh?: number;
    regularMarketDayLow?: number;
    regularMarketVolume?: number;
  };
  timestamp?: number[];
  indicators: { quote: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }[] };
}

async function chart(sym: string, q: string): Promise<ChartResult> {
  const r = await yget<{ chart: { result: ChartResult[] | null; error?: { description?: string } } }>(
    `/v8/finance/chart/${encodeURIComponent(toYahoo(sym))}?${q}`,
  );
  const res = r.chart.result?.[0];
  if (!res) throw new Error(r.chart.error?.description ?? 'not found');
  return res;
}

function toCandles(res: ChartResult): YCandle[] {
  const ts = res.timestamp ?? [];
  const q = res.indicators.quote[0];
  const out: YCandle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null) continue;
    out.push({ time: ts[i], open: o, high: h, low: l, close: c, volume: q.volume[i] ?? 0 });
  }
  return out;
}

// the exchange's local date / time of a bar (set per request by yahooCandles)
let ex: Exchange = US;
const nyDate = (sec: number) => new Date(sec * 1000).toLocaleDateString('en-CA', { timeZone: ex.tz });

const nyTime = (sec: number) =>
  new Date(sec * 1000).toLocaleTimeString('en-GB', { timeZone: ex.tz, hour: '2-digit', minute: '2-digit', hour12: false });

/** Session open on the same local day (Yahoo stamps daily bars at the session open). */
function sessionOpen(sec: number): number {
  const [h, mi] = nyTime(sec).split(':').map(Number);
  return sec - (sec % 60) - (h * 60 + mi - ex.open) * 60;
}

/** Yahoo's daily series can lag a day behind its live price: build today's bar from the quote. */
function withToday(rows: YCandle[], res: ChartResult, tf: string, p2: number): YCandle[] {
  const m = res.meta;
  if (m.regularMarketPrice == null || !m.regularMarketTime || m.regularMarketTime >= p2 + 86400) return rows;
  const last = rows[rows.length - 1];
  const day = nyDate(m.regularMarketTime);
  if (last && nyDate(last.time) >= day) return rows;
  const price = m.regularMarketPrice;
  const sameMonth = tf === '1M' && last && day.slice(0, 7) === nyDate(last.time).slice(0, 7);
  if (sameMonth || (tf === '1w' && last && Math.floor((Date.parse(day) - Date.parse(nyDate(last.time))) / 86400000) < 7)) {
    last!.close = price;
    last!.high = Math.max(last!.high, m.regularMarketDayHigh ?? price);
    last!.low = Math.min(last!.low, m.regularMarketDayLow ?? price);
    return rows;
  }
  // open of today isn't in the meta; the previous close is the closest stand-in
  const open = last?.close ?? price;
  return [
    ...rows,
    {
      time: sessionOpen(m.regularMarketTime),
      open,
      high: Math.max(open, m.regularMarketDayHigh ?? price, price),
      low: Math.min(open, m.regularMarketDayLow ?? price, price),
      close: price,
      volume: m.regularMarketVolume ?? 0,
    },
  ];
}

/** Same for months: an extra bar inside the current month is folded into it. */
function mergeMonthTail(rows: YCandle[]): YCandle[] {
  const out: YCandle[] = [];
  for (const c of rows) {
    const prev = out[out.length - 1];
    if (prev && nyDate(c.time).slice(0, 7) === nyDate(prev.time).slice(0, 7)) {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
      prev.volume = Math.max(prev.volume, c.volume);
    } else out.push({ ...c });
  }
  return out;
}

/** Yahoo sometimes adds the live price as an extra bar inside the current week: fold it in. */
function mergeWeekTail(rows: YCandle[]): YCandle[] {
  const out: YCandle[] = [];
  for (const c of rows) {
    const prev = out[out.length - 1];
    if (prev && c.time - prev.time < 6 * 86400) {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
      prev.volume = Math.max(prev.volume, c.volume);
    } else out.push({ ...c });
  }
  return out;
}

/** 4h bars: each trading day's hourly bars in groups of four (9:30–13:30, 13:30–close). */
function toFourHour(rows: YCandle[]): YCandle[] {
  const out: YCandle[] = [];
  let day = '';
  let n = 0;
  for (const c of rows) {
    const d = nyDate(c.time);
    if (d !== day) {
      day = d;
      n = 0;
    }
    if (n % 4 === 0) out.push({ ...c });
    else {
      const b = out[out.length - 1];
      b.high = Math.max(b.high, c.high);
      b.low = Math.min(b.low, c.low);
      b.close = c.close;
      b.volume += c.volume;
    }
    n++;
  }
  return out;
}

/** Candles ending before `end` (unix seconds), oldest first, at most `limit`. */
export async function yahooCandles(sym: string, tf: string, limit = 500, end?: number): Promise<YCandle[]> {
  if (isGold(sym)) return goldCandles(tf, limit, end);
  const t = TF[tf];
  if (!t) throw new Error('bad timeframe');
  const now = Math.floor(Date.now() / 1000);
  const p2 = Math.min(end ?? now, now);
  // markets trade ~1/4 of the hours → look back further for intraday
  const factor = tf === '1d' || tf === '1w' || tf === '1M' ? 1.6 : 6;
  const earliest = now - t.maxBack;
  // at least a few days so a short request still reaches past weekends / holidays
  const p1 = Math.max(earliest, p2 - Math.max(Math.ceil(limit * t.sec * factor), 5 * 86400));
  if (p1 >= p2) return [];
  // Yahoo leaves out the bar that is still forming unless period2 reaches past its start
  const res = await chart(sym, `interval=${t.iv}&period1=${p1}&period2=${p2 + t.sec}&includePrePost=false&events=split`);
  // no awaits from here on, so the exchange can't change under us
  ex = exchangeOf(sym);
  let rows = toCandles(res).filter((c) => c.time < p2);
  if (tf === '1w') rows = mergeWeekTail(rows);
  if (tf === '1M') rows = mergeMonthTail(rows);
  if (tf === '1d' || tf === '1w' || tf === '1M') rows = withToday(rows, res, tf, p2);
  // Yahoo adds a zero-volume tick at the close; it isn't a real intraday bar
  else rows = rows.filter((c) => nyTime(c.time) < ex.cutoff);
  if (tf === '4h') rows = toFourHour(rows);
  return rows.slice(-limit);
}

/** Latest price and previous close for each symbol. */
export async function yahooQuotes(symbols: string[]): Promise<YQuote[]> {
  const settled = await Promise.allSettled(
    symbols.map(async (s) => {
      if (isGold(s)) return goldQuote();
      const res = await chart(s, 'interval=1d&range=1d&includePrePost=false');
      const m = res.meta;
      if (m.regularMarketPrice == null) throw new Error('no price');
      return {
        symbol: fromYahoo(m.symbol),
        price: m.regularMarketPrice,
        ref: m.chartPreviousClose ?? m.previousClose ?? m.regularMarketPrice,
        time: (m.regularMarketTime ?? Math.floor(Date.now() / 1000)) * 1000,
      };
    }),
  );
  return settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
}

const US_EXCH = new Set(['NMS', 'NGM', 'NCM', 'NYQ', 'ASE', 'PCX', 'BTS', 'NAS', 'NYS', 'CXI', 'PNK', 'OQB', 'OQX', 'OEM']);

/** USD → THB from Yahoo (for adding Thai stocks to a USD total), null when unavailable. */
export async function yahooUsdThb(): Promise<number | null> {
  try {
    const res = await chart('THB=X', 'interval=1d&range=1d');
    return res.meta.regularMarketPrice ?? null;
  } catch {
    return null;
  }
}

/** THB per 1 USD: the latest, or the last daily close on/before `date` (YYYY-MM-DD) */
export async function yahooUsdThbOn(date?: string): Promise<number | null> {
  if (!date) return yahooUsdThb();
  const end = Date.parse(date + 'T23:59:59Z') / 1000;
  if (!Number.isFinite(end)) return null;
  try {
    const res = await chart('THB=X', `interval=1d&period1=${Math.floor(end - 7 * 86400)}&period2=${Math.floor(end)}`);
    const c = toCandles(res);
    return c.length ? c[c.length - 1].close : null;
  } catch {
    return null;
  }
}

/**
 * US-listed and Thai (SET, `.BK`) stocks & ETFs matching the query.
 * Thai results only with `withSet` (older app builds read `ticker` as a US ticker); `id` is the full app id.
 */
export async function yahooSearch(query: string, withSet = false): Promise<{ ticker: string; name: string; id: string; market: 'US' | 'SET' }[]> {
  const q = query.trim();
  if (!q) return [];
  const r = await yget<{ quotes?: { symbol: string; shortname?: string; longname?: string; quoteType?: string; exchange?: string }[] }>(
    `/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=20&newsCount=0&listsCount=0`,
  );
  return (r.quotes ?? [])
    .filter(
      (x) =>
        (x.quoteType === 'EQUITY' || x.quoteType === 'ETF') &&
        ((US_EXCH.has(x.exchange ?? '') && !x.symbol.includes('.')) || (withSet && x.exchange === 'SET' && x.symbol.endsWith('.BK'))),
    )
    .map((x) => {
      const id = fromYahoo(x.symbol);
      const market = id.startsWith('SET:') ? ('SET' as const) : ('US' as const);
      return { ticker: id.slice(id.indexOf(':') + 1), name: x.longname ?? x.shortname ?? x.symbol, id, market };
    });
}

// ── earnings / dividend dates ────────────────────────────────────────────────
export interface YEvents {
  /** next earnings date at the exchange (YYYY-MM-DD) */
  earnings: string | null;
  /** Yahoo gave a range, not a confirmed date */
  earningsEst: boolean;
  /** next ex-dividend date Yahoo announced (may be in the past) */
  exDiv: string | null;
  /** past ex-dividend dates with the amount per share, oldest first */
  divs: { date: string; amount: number }[];
}

const BROWSER = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15' };
let crumb: { c: string; cookie: string; at: number } | null = null;

/** quoteSummary needs a session cookie + crumb (else 401); kept for 6 hours */
async function yCrumb(): Promise<{ c: string; cookie: string } | null> {
  if (crumb && Date.now() - crumb.at < 6 * 3600_000) return crumb;
  const r = await fetch('https://fc.yahoo.com', { headers: BROWSER, redirect: 'manual' });
  await r.body?.cancel();
  const cookie = (r.headers.getSetCookie?.() ?? [])
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');
  if (!cookie) return null;
  const t = await fetch(`${HOSTS[1]}/v1/test/getcrumb`, { headers: { ...BROWSER, cookie } });
  const c = (await t.text()).trim();
  if (!t.ok || !c || c.length > 40 || /[<\s]/.test(c)) return null;
  crumb = { c, cookie, at: Date.now() };
  return crumb;
}

const dayIn = (sec: number, tz: string) => new Date(sec * 1000).toLocaleDateString('en-CA', { timeZone: tz });

async function calendar(sym: string): Promise<{ earnings: string | null; earningsEst: boolean; exDiv: string | null } | null> {
  const k = await yCrumb();
  if (!k) return null;
  const r = await fetch(`${HOSTS[1]}/v10/finance/quoteSummary/${encodeURIComponent(toYahoo(sym))}?modules=calendarEvents&crumb=${encodeURIComponent(k.c)}`, {
    headers: { ...BROWSER, cookie: k.cookie },
  });
  if (r.status === 401) crumb = null;
  if (!r.ok) return null;
  // deno-lint-ignore no-explicit-any
  const c = ((await r.json()) as any)?.quoteSummary?.result?.[0]?.calendarEvents;
  const e: { raw?: number }[] = c?.earnings?.earningsDate ?? [];
  const tz = exchangeOf(sym).tz;
  return {
    earnings: e[0]?.raw ? dayIn(e[0].raw, tz) : null,
    earningsEst: !!c?.earnings?.isEarningsDateEstimate || e.length > 1,
    // date-only field: midnight UTC
    exDiv: c?.exDividendDate?.raw ? dayIn(c.exDividendDate.raw, 'UTC') : null,
  };
}

export async function yahooEvents(sym: string): Promise<YEvents> {
  const [cal, ch] = await Promise.allSettled([calendar(sym), chart(sym, 'range=5y&interval=1mo&events=div')]);
  const tz = exchangeOf(sym).tz;
  const raw = ch.status === 'fulfilled' ? ((ch.value as unknown as { events?: { dividends?: Record<string, { date: number; amount: number }> } }).events?.dividends ?? {}) : {};
  const divs = Object.values(raw)
    .filter((d) => d.date > 0 && d.amount > 0)
    .sort((a, b) => a.date - b.date)
    .map((d) => ({ date: dayIn(d.date, tz), amount: d.amount }));
  const c = cal.status === 'fulfilled' ? cal.value : null;
  return { earnings: c?.earnings ?? null, earningsEst: c?.earningsEst ?? false, exDiv: c?.exDiv ?? null, divs };
}

// ---- Thai gold bar 96.5% in baht per baht-weight (app id GOLD:ทองคำแท่ง) ----
// Price = the Gold Traders Association's announced buy-back price (what a shop pays you), which
// every Thai gold shop follows. History: COMEX gold (GC=F) × THB, scaled so the last bar is that price.
export const GOLD_ID = 'GOLD:ทองคำแท่ง';
const isGold = (s: string) => s.toUpperCase().startsWith('GOLD:');
/** troy ounces of fine gold in 1 baht-weight (15.244 g) of 96.5% bar */
const OZ_PER_BAHT = (15.244 * 0.965) / 31.1035;

export interface ThaiGold {
  bid: number;
  ask: number;
  /** vs the previous day's last announcement */
  change: number | null;
  time: number;
}

const num = (s: string) => +s.replace(/,/g, '');

/** Reads the announcement from goldtraders.or.th's home page. */
export function parseGold(html: string): ThaiGold | null {
  const t = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const m = /ทองคำแท่ง 96\.5% รับซื้อ ([\d,]+(?:\.\d+)?) ขายออก ([\d,]+(?:\.\d+)?)(?:.{0,40}?เทียบกับวันก่อนหน้า ([+\-−]) ?([\d,]+))?/.exec(t);
  if (!m) return null;
  const bid = num(m[1]);
  const ask = num(m[2]);
  if (!(bid > 5000 && bid < 1_000_000 && ask >= bid)) return null;
  const d = /ประจำวันที่ (\d\d)\/(\d\d)\/(\d{4}) เวลา (\d\d):(\d\d)/.exec(t);
  // Buddhist year, Bangkok time (UTC+7)
  const time = d ? Date.UTC(+d[3] - 543, +d[2] - 1, +d[1], +d[4] - 7, +d[5]) / 1000 : Math.floor(Date.now() / 1000);
  const change = m[4] ? (m[3] === '+' ? 1 : -1) * num(m[4]) : null;
  return { bid, ask, change, time };
}

let goldCache: { at: number; v: ThaiGold | null } | null = null;
export async function thaiGold(): Promise<ThaiGold | null> {
  if (goldCache && Date.now() - goldCache.at < 60_000) return goldCache.v;
  let v: ThaiGold | null = null;
  try {
    const r = await fetch('https://www.goldtraders.or.th/', { headers: BROWSER });
    if (r.ok) v = parseGold(await r.text());
  } catch {
    /* site down — fall back to world gold × THB */
  }
  goldCache = { at: Date.now(), v };
  return v;
}

async function goldQuote(): Promise<YQuote> {
  const g = await thaiGold();
  if (g) return { symbol: GOLD_ID, price: g.bid, ref: g.change == null ? g.bid : g.bid - g.change, time: g.time * 1000 };
  // association page unavailable: world price in baht, rounded like the announcements (฿50 steps)
  const [res, thb] = await Promise.all([chart('GC=F', 'interval=1d&range=1d'), yahooUsdThb()]);
  const m = res.meta;
  if (m.regularMarketPrice == null || !thb) throw new Error('no price');
  const f = thb * OZ_PER_BAHT;
  const r50 = (x: number) => Math.round((x * f) / 50) * 50;
  return { symbol: GOLD_ID, price: r50(m.regularMarketPrice), ref: r50(m.chartPreviousClose ?? m.regularMarketPrice), time: (m.regularMarketTime ?? 0) * 1000 };
}

// shortcut: intraday bars come from the US-session filter of yahooCandles, so evening futures bars are missing; fine for a baht chart
async function goldCandles(tf: string, limit: number, end?: number): Promise<YCandle[]> {
  const daily = tf === '1d' || tf === '1w' || tf === '1M';
  const [gc, fx, latest, g, now] = await Promise.all([
    // Yahoo returns no futures bars for short windows (seen with range=5d): always ask for a longer one
    yahooCandles('GC=F', tf, Math.max(limit, 300), end).then((r) => r.slice(-limit)),
    daily ? yahooCandles('THB=X', tf, Math.max(limit, 300) + 5, end) : Promise.resolve([] as YCandle[]),
    yahooUsdThb(),
    thaiGold(),
    chart('GC=F', 'interval=1d&range=1d').then((r) => r.meta.regularMarketPrice ?? null, () => null),
  ]);
  // each bar at the rate of its own day (intraday: today's rate)
  let j = 0;
  const rates = gc.map((b) => {
    while (j + 1 < fx.length && fx[j + 1].time <= b.time + 86400) j++;
    const x = fx[j];
    return x && x.time <= b.time + 86400 ? x.close : latest;
  });
  // one factor for every page of history, so it lines up with the announced price now
  let k = 1;
  if (g && now && latest) {
    const kk = g.bid / (now * latest * OZ_PER_BAHT);
    if (kk > 0.9 && kk < 1.1) k = kk;
  }
  const out: YCandle[] = [];
  gc.forEach((b, i) => {
    const r = rates[i];
    if (!r) return;
    const f = r * OZ_PER_BAHT * k;
    // Yahoo's newest futures bar can come with open/high/low = 0
    const prev = out[out.length - 1]?.close;
    const close = b.close * f;
    const open = b.open > 0 ? b.open * f : (prev ?? close);
    const high = Math.max(open, close, b.high > 0 ? b.high * f : 0);
    const low = Math.min(open, close, b.low > 0 ? b.low * f : Infinity);
    out.push({ time: b.time, open, high, low, close, volume: 0 });
  });
  return out;
}
