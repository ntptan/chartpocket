import type { Candle, SymbolInfo, Timeframe } from '../../types';
import { useSettings } from '../../store/settingsStore';
import type { DataProvider, Quote } from './DataProvider';
import { getJson } from './http';
import { readCache, rankMatches, writeCache } from './symbols';
import { ReconnectingWS } from './ws';

type Kline = [number, string, string, string, string, string, number, ...unknown[]];

const rest = () => useSettings.getState().binanceRest.replace(/\/$/, '');
const wsBase = () => useSettings.getState().binanceWs.replace(/\/$/, '');
const tickerOf = (id: string) => id.replace(/^BINANCE:/, '').toUpperCase();

function toCandle(k: Kline): Candle {
  return {
    time: Math.floor(k[0] / 1000),
    open: +k[1],
    high: +k[2],
    low: +k[3],
    close: +k[4],
    volume: +k[5],
  };
}

interface KlineMsg {
  e: 'kline';
  k: { t: number; o: string; h: string; l: string; c: string; v: string; x: boolean };
}
interface MiniTicker {
  e: '24hrMiniTicker';
  s: string;
  c: string;
  o: string;
  E: number;
}

/** One shared socket for all quote subscriptions, using SUBSCRIBE/UNSUBSCRIBE messages. */
class QuoteHub {
  private ws: ReconnectingWS | null = null;
  private listeners = new Map<string, Set<(q: Quote) => void>>();
  private msgId = 1;

  add(symbols: string[], cb: (q: Quote) => void): () => void {
    const fresh: string[] = [];
    for (const s of symbols) {
      let set = this.listeners.get(s);
      if (!set) {
        set = new Set();
        this.listeners.set(s, set);
        fresh.push(s);
      }
      set.add(cb);
    }
    this.ensure();
    if (fresh.length) this.sub('SUBSCRIBE', fresh);
    return () => {
      const gone: string[] = [];
      for (const s of symbols) {
        const set = this.listeners.get(s);
        if (!set) continue;
        set.delete(cb);
        if (set.size === 0) {
          this.listeners.delete(s);
          gone.push(s);
        }
      }
      if (gone.length) this.sub('UNSUBSCRIBE', gone);
      if (this.listeners.size === 0) {
        this.ws?.close();
        this.ws = null;
      }
    };
  }

  private sub(method: 'SUBSCRIBE' | 'UNSUBSCRIBE', symbols: string[]) {
    this.ws?.send({ method, params: symbols.map((s) => `${tickerOf(s).toLowerCase()}@miniTicker`), id: this.msgId++ });
  }

  private ensure() {
    if (this.ws) return;
    this.ws = new ReconnectingWS({
      url: () => wsBase(),
      onOpen: () => {
        const all = [...this.listeners.keys()];
        if (all.length) this.sub('SUBSCRIBE', all);
      },
      onMessage: (d) => {
        const m = d as MiniTicker;
        if (m?.e !== '24hrMiniTicker') return;
        const id = `BINANCE:${m.s}`;
        const q: Quote = { symbol: id, price: +m.c, ref: +m.o, time: m.E };
        this.listeners.get(id)?.forEach((cb) => cb(q));
      },
    });
  }
}

const hub = new QuoteHub();

export const binance: DataProvider = {
  async getCandles(symbol, tf, opts) {
    const p = new URLSearchParams({ symbol: tickerOf(symbol), interval: tf, limit: String(opts?.limit ?? 500) });
    if (opts?.endTime) p.set('endTime', String(opts.endTime * 1000 - 1));
    const rows = await getJson<Kline[]>(`${rest()}/api/v3/klines?${p}`);
    return rows.map(toCandle);
  },

  subscribeCandles(symbol, tf: Timeframe, cb) {
    let lastTime = 0;
    let opened = false;
    const stream = `${tickerOf(symbol).toLowerCase()}@kline_${tf}`;
    const emit = (c: Candle, closed: boolean) => {
      if (c.time < lastTime) return;
      lastTime = c.time;
      cb(c, closed);
    };
    const ws = new ReconnectingWS({
      url: () => `${wsBase()}/${stream}`,
      onOpen: () => {
        // backfill bars missed while disconnected / in background
        if (opened && lastTime) {
          binance
            .getCandles(symbol, tf, { limit: 1000 })
            .then((rows) => {
              const missed = rows.filter((r) => r.time >= lastTime);
              missed.forEach((r, i) => emit(r, i < missed.length - 1));
            })
            .catch(() => undefined);
        }
        opened = true;
      },
      onMessage: (d) => {
        const m = d as KlineMsg;
        if (m?.e !== 'kline') return;
        const k = m.k;
        emit(
          { time: Math.floor(k.t / 1000), open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v },
          k.x,
        );
      },
    });
    return () => ws.close();
  },

  async searchSymbols(query) {
    const key = 'cp-binance-symbols';
    let list = readCache<[string, string, string][]>(key, 24 * 3600_000);
    if (!list) {
      const info = await getJson<{ symbols: { symbol: string; baseAsset: string; quoteAsset: string; status: string }[] }>(
        `${rest()}/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING`,
      );
      list = info.symbols.filter((s) => s.status === 'TRADING').map((s) => [s.symbol, s.baseAsset, s.quoteAsset]);
      writeCache(key, list);
    }
    const items: SymbolInfo[] = list.map(([s, b, q]) => ({
      id: `BINANCE:${s}`,
      market: 'BINANCE',
      ticker: s,
      base: b,
      quote: q,
      name: `${b} / ${q}`,
    }));
    // prefer USDT pairs when ranking ties
    const ranked = rankMatches(items, query, 200);
    return ranked.sort((a, b) => Number(b.quote === 'USDT') - Number(a.quote === 'USDT')).slice(0, 40);
  },

  async getQuotes(symbols) {
    if (!symbols.length) return [];
    const p = encodeURIComponent(JSON.stringify(symbols.map(tickerOf)));
    const rows = await getJson<{ symbol: string; lastPrice: string; openPrice: string; closeTime: number }[]>(
      `${rest()}/api/v3/ticker/24hr?symbols=${p}&type=MINI`,
    );
    return rows.map((r) => ({ symbol: `BINANCE:${r.symbol}`, price: +r.lastPrice, ref: +r.openPrice, time: r.closeTime }));
  },

  subscribeQuotes(symbols, cb) {
    return hub.add(symbols, cb);
  },
};
