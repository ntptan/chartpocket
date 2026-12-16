// US stocks via Alpaca Market Data (free plan: IEX real-time feed).
// Keys are entered by the user in Settings and kept in localStorage only.
import type { Candle, SymbolInfo, Timeframe } from '../../types';
import { TF_SECONDS } from '../../types';
import { useSettings } from '../../store/settingsStore';
import { ProviderError, type DataProvider, type Quote } from './DataProvider';
import { getJson } from './http';
import { nyParts } from './marketClock';
import { readCache, rankMatches, writeCache } from './symbols';
import { ReconnectingWS } from './ws';

const DATA = 'https://data.alpaca.markets';
const TRADING = 'https://paper-api.alpaca.markets';

const TF_MAP: Record<Timeframe, string> = {
  '1m': '1Min',
  '5m': '5Min',
  '15m': '15Min',
  '30m': '30Min',
  '1h': '1Hour',
  '4h': '4Hour',
  '1d': '1Day',
  '1w': '1Week',
  '1M': '1Month',
};

const tickerOf = (id: string) => id.replace(/^US:/, '').toUpperCase();

function headers(): HeadersInit {
  const s = useSettings.getState();
  if (!s.alpacaKey || !s.alpacaSecret) throw new ProviderError('ใส่ Alpaca API key ในหน้าตั้งค่าเพื่อดูหุ้น US', 'config');
  return { 'APCA-API-KEY-ID': s.alpacaKey, 'APCA-API-SECRET-KEY': s.alpacaSecret };
}

interface Bar {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

const toCandle = (b: Bar): Candle => ({
  time: Math.floor(Date.parse(b.t) / 1000),
  open: b.o,
  high: b.h,
  low: b.l,
  close: b.c,
  volume: b.v,
});

interface TradeMsg {
  T: 't';
  S: string;
  p: number;
  s: number;
  t: string;
}

type TradeCb = (t: { price: number; size: number; time: number }) => void;

/**
 * Alpaca's free plan allows ONE concurrent stream connection,
 * so the chart and quotes share this singleton.
 */
class AlpacaStream {
  private ws: ReconnectingWS | null = null;
  private authed = false;
  private subs = new Map<string, Set<TradeCb>>();
  status: 'idle' | 'connecting' | 'open' | 'error' = 'idle';
  lastError = '';

  add(symbol: string, cb: TradeCb): () => void {
    const t = tickerOf(symbol);
    let set = this.subs.get(t);
    const fresh = !set;
    if (!set) {
      set = new Set();
      this.subs.set(t, set);
    }
    set.add(cb);
    this.ensure();
    if (fresh && this.authed) this.ws?.send({ action: 'subscribe', trades: [t] });
    return () => {
      const s = this.subs.get(t);
      if (!s) return;
      s.delete(cb);
      if (s.size === 0) {
        this.subs.delete(t);
        if (this.authed) this.ws?.send({ action: 'unsubscribe', trades: [t] });
      }
      if (this.subs.size === 0) {
        this.ws?.close();
        this.ws = null;
        this.authed = false;
        this.status = 'idle';
      }
    };
  }

  /** call after the user changes keys or feed */
  reset(): void {
    this.ws?.close();
    this.ws = null;
    this.authed = false;
    if (this.subs.size) this.ensure();
  }

  private ensure() {
    if (this.ws) return;
    const s = useSettings.getState();
    if (!s.alpacaKey || !s.alpacaSecret) return;
    this.status = 'connecting';
    this.ws = new ReconnectingWS({
      url: () => `wss://stream.data.alpaca.markets/v2/${useSettings.getState().alpacaFeed}`,
      onOpen: (ws) => {
        this.authed = false;
        const st = useSettings.getState();
        ws.send(JSON.stringify({ action: 'auth', key: st.alpacaKey, secret: st.alpacaSecret }));
      },
      onMessage: (d) => {
        const arr = Array.isArray(d) ? d : [d];
        for (const m of arr as Record<string, unknown>[]) {
          if (m.T === 'success' && m.msg === 'authenticated') {
            this.authed = true;
            this.status = 'open';
            const all = [...this.subs.keys()];
            if (all.length) this.ws?.send({ action: 'subscribe', trades: all });
          } else if (m.T === 'error') {
            this.status = 'error';
            this.lastError = String(m.msg ?? 'stream error');
          } else if (m.T === 't') {
            const tr = m as unknown as TradeMsg;
            const time = Date.parse(tr.t);
            this.subs.get(tr.S)?.forEach((cb) => cb({ price: tr.p, size: tr.s, time }));
          }
        }
      },
    });
  }
}

export const alpacaStream = new AlpacaStream();

function bucketStart(tf: Timeframe, ms: number, current?: Candle): number {
  const sec = Math.floor(ms / 1000);
  if (tf === '1d' || tf === '1w' || tf === '1M') {
    if (!current) return sec;
    const cur = nyParts(current.time * 1000);
    const now = nyParts(ms);
    // monthly: same bar until the New York month changes
    if (tf === '1M') return cur.date.slice(0, 7) === now.date.slice(0, 7) ? current.time : sec;
    if (tf === '1d') return cur.date === now.date ? current.time : current.time + daysBetween(cur.date, now.date) * 86400;
    // weekly: a new bar starts when we've moved into a later Mon–Sun week
    const days = daysBetween(cur.date, now.date);
    const curDow = WEEKDAY.indexOf(cur.weekday);
    if (days <= 0 || curDow + days < 7) return current.time;
    return current.time + Math.ceil((days - (6 - curDow)) / 7) * 604800;
  }
  const size = TF_SECONDS[tf];
  return sec - (sec % size);
}

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

export const alpaca: DataProvider = {
  async getCandles(symbol, tf, opts) {
    const limit = Math.min(opts?.limit ?? 500, 1000);
    const end = opts?.endTime ? opts.endTime - 1 : Math.floor(Date.now() / 1000);
    // markets are closed most of the time → look back far enough to fill `limit` bars
    const factor = tf === '1d' || tf === '1w' || tf === '1M' ? 1.6 : 7;
    const start = end - Math.ceil(limit * TF_SECONDS[tf] * factor);
    const p = new URLSearchParams({
      timeframe: TF_MAP[tf],
      limit: String(limit),
      sort: 'desc',
      adjustment: 'split',
      feed: useSettings.getState().alpacaFeed,
      start: new Date(start * 1000).toISOString(),
      end: new Date(end * 1000).toISOString(),
    });
    const r = await getJson<{ bars: Bar[] | null }>(`${DATA}/v2/stocks/${tickerOf(symbol)}/bars?${p}`, { headers: headers() });
    return (r.bars ?? []).map(toCandle).reverse();
  },

  subscribeCandles(symbol, tf, cb) {
    let current: Candle | undefined;
    let stopped = false;
    // seed with the latest bar so trades extend it instead of starting from scratch
    alpaca
      .getCandles(symbol, tf, { limit: 2 })
      .then((rows) => {
        if (!stopped && rows.length && !current) current = { ...rows[rows.length - 1] };
      })
      .catch(() => undefined);
    const off = alpacaStream.add(symbol, ({ price, size, time }) => {
      const start = bucketStart(tf, time, current);
      if (!current || start > current.time) {
        if (current) cb(current, true);
        current = { time: start, open: price, high: price, low: price, close: price, volume: size };
      } else if (start === current.time) {
        current.high = Math.max(current.high, price);
        current.low = Math.min(current.low, price);
        current.close = price;
        current.volume += size;
      } else return;
      cb({ ...current }, false);
    });
    return () => {
      stopped = true;
      off();
    };
  },

  async searchSymbols(query) {
    const key = 'cp-us-assets';
    let list = readCache<[string, string][]>(key, 24 * 3600_000);
    if (!list) {
      try {
        const assets = await getJson<{ symbol: string; name: string; tradable: boolean }[]>(
          `${TRADING}/v2/assets?status=active&asset_class=us_equity`,
          { headers: headers() },
        );
        list = assets.filter((a) => a.tradable).map((a) => [a.symbol, a.name]);
        writeCache(key, list);
      } catch (e) {
        if (e instanceof ProviderError && e.kind === 'config') throw e;
        list = null;
      }
    }
    if (list) {
      const items: SymbolInfo[] = list.map(([s, n]) => ({ id: `US:${s}`, market: 'US', ticker: s, name: n }));
      return rankMatches(items, query, 40);
    }
    // fallback when the asset list is unavailable: validate the typed ticker directly
    const t = query.trim().toUpperCase();
    if (!/^[A-Z.]{1,6}$/.test(t)) return [];
    const q = await alpaca.getQuotes([`US:${t}`]);
    return q.length ? [{ id: `US:${t}`, market: 'US', ticker: t }] : [];
  },

  async getQuotes(symbols) {
    if (!symbols.length) return [];
    const p = new URLSearchParams({ symbols: symbols.map(tickerOf).join(','), feed: useSettings.getState().alpacaFeed });
    const r = await getJson<
      Record<string, { latestTrade?: { p: number; t: string }; dailyBar?: { c: number }; prevDailyBar?: { c: number } }>
    >(`${DATA}/v2/stocks/snapshots?${p}`, { headers: headers() });
    const out: Quote[] = [];
    for (const [s, v] of Object.entries(r)) {
      const price = v.latestTrade?.p ?? v.dailyBar?.c;
      if (price == null) continue;
      out.push({
        symbol: `US:${s}`,
        price,
        ref: v.prevDailyBar?.c ?? price,
        time: v.latestTrade ? Date.parse(v.latestTrade.t) : Date.now(),
      });
    }
    return out;
  },

  subscribeQuotes(symbols, cb) {
    const refs = new Map<string, number>();
    let stopped = false;
    alpaca
      .getQuotes(symbols)
      .then((qs) => {
        if (stopped) return;
        for (const q of qs) {
          refs.set(q.symbol, q.ref);
          cb(q);
        }
      })
      .catch(() => undefined);
    const offs = symbols.map((s) =>
      alpacaStream.add(s, ({ price, time }) => {
        const ref = refs.get(s);
        if (ref !== undefined) cb({ symbol: s, price, ref, time });
      }),
    );
    return () => {
      stopped = true;
      offs.forEach((o) => o());
    };
  },
};

/** Quick credential check for the Settings screen. */
export async function testAlpaca(): Promise<string> {
  const q = await alpaca.getQuotes(['US:AAPL']);
  if (!q.length) throw new ProviderError('เชื่อมต่อได้ แต่ไม่มีข้อมูลกลับมา', 'network');
  return `เชื่อมต่อได้ — AAPL ${q[0].price.toFixed(2)}`;
}
