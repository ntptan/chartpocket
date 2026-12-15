import type { Candle, SymbolInfo, Timeframe } from '../../types';

export interface Quote {
  symbol: string;
  price: number;
  /** reference for % change: 24h open (crypto) or previous close (US stocks) */
  ref: number;
  time: number;
}

export interface DataProvider {
  getCandles(symbol: string, tf: Timeframe, opts?: { endTime?: number; limit?: number }): Promise<Candle[]>;
  subscribeCandles(symbol: string, tf: Timeframe, cb: (c: Candle, closed: boolean) => void): () => void;
  searchSymbols(query: string): Promise<SymbolInfo[]>;
  /** live quotes for many symbols (watchlist, alerts, portfolio) */
  subscribeQuotes(symbols: string[], cb: (q: Quote) => void): () => void;
  getQuotes(symbols: string[]): Promise<Quote[]>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly kind: 'network' | 'auth' | 'notfound' | 'ratelimit' | 'config' = 'network',
  ) {
    super(message);
  }
}
