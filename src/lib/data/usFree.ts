// US stocks without an Alpaca key, and Thai stocks (SET:PTT → Yahoo PTT.BK): prices from our own
// Supabase Edge Function `us-data` (it reads Yahoo Finance server-side). Delayed a little and polled.
import type { Candle, SymbolInfo } from '../../types';
import { ProviderError, type DataProvider, type Quote } from './DataProvider';
import { getJson } from './http';
import { marketSession, setSession } from './marketClock';
import { GOLD_TH, rankMatches } from './symbols';
import { US_POPULAR } from './usPopular';
import { TH_POPULAR } from './thPopular';

const GOLD: SymbolInfo[] = [{ id: GOLD_TH, market: 'GOLD', ticker: 'ทองคำแท่ง', name: 'ทองคำแท่ง 96.5% · ราคาสมาคมค้าทองคำ (gold)' }];

const BASE = import.meta.env.VITE_SUPABASE_URL as string | undefined;
/** what the server takes: AAPL for US stocks, SET:PTT for Thai ones */
const tickerOf = (id: string) => id.replace(/^US:/, '').toUpperCase();

function call<T>(params: Record<string, string>): Promise<T> {
  if (!BASE) return Promise.reject(new ProviderError('ใส่ Alpaca API key ในหน้าตั้งค่าเพื่อดูหุ้น US', 'config'));
  return getJson<T>(`${BASE}/functions/v1/us-data?${new URLSearchParams(params)}`);
}

/** poll faster while the market trades */
const every = () => {
  const s = marketSession();
  if (s === 'open' || setSession() === 'open') return 15_000;
  return s === 'closed' ? 120_000 : 30_000;
};

function poll(task: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;
  const loop = () => {
    if (stopped) return;
    if (document.visibilityState !== 'hidden') task();
    timer = setTimeout(loop, every());
  };
  timer = setTimeout(loop, every());
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export const usFree: DataProvider = {
  getCandles(symbol, tf, opts) {
    const p: Record<string, string> = { fn: 'candles', s: tickerOf(symbol), tf, limit: String(opts?.limit ?? 500) };
    if (opts?.endTime) p.end = String(opts.endTime);
    return call<Candle[]>(p);
  },

  subscribeCandles(symbol, tf, cb) {
    let last: Candle | undefined;
    const tick = () =>
      usFree
        .getCandles(symbol, tf, { limit: 2 })
        .then((rows) => {
          const cur = rows[rows.length - 1];
          if (!cur) return;
          if (last && cur.time > last.time) cb(rows.length > 1 ? rows[rows.length - 2] : last, true);
          if (!last || cur.time >= last.time) {
            last = cur;
            cb({ ...cur }, false);
          }
        })
        .catch(() => undefined);
    return poll(tick);
  },

  async searchSymbols(query) {
    const local = [...rankMatches(US_POPULAR, query, 30), ...rankMatches(GOLD, query), ...rankMatches(TH_POPULAR, query, query.trim() ? 30 : 8)];
    if (query.trim().length < 1) return local;
    try {
      const rows = await call<{ ticker: string; name: string; id?: string; market?: 'US' | 'SET' }[]>({ fn: 'search', q: query.trim(), th: '1' });
      const seen = new Set(local.map((s) => s.id));
      const extra: SymbolInfo[] = rows
        .map((r): SymbolInfo => ({ id: r.id ?? `US:${r.ticker}`, market: r.market ?? 'US', ticker: r.ticker, name: r.name }))
        .filter((r) => !seen.has(r.id));
      return [...local, ...extra];
    } catch {
      return local;
    }
  },

  getQuotes(symbols) {
    if (!symbols.length) return Promise.resolve([]);
    return call<Quote[]>({ fn: 'quotes', s: symbols.map(tickerOf).join(',') });
  },

  subscribeQuotes(symbols, cb) {
    const tick = () => usFree.getQuotes(symbols).then((qs) => qs.forEach(cb)).catch(() => undefined);
    tick();
    return poll(tick);
  },
};

/** Next earnings date + ex-dividend dates of a US / Thai stock (Yahoo, via us-data). */
export const stockEvents = (id: string) => call<import('../alerts').MarketEvents>({ fn: 'events', s: tickerOf(id) });
