import { usFree } from './usFree';
import type { SymbolInfo } from '../../types';
import { hasAlpaca } from '../../store/settingsStore';
import { alpaca } from './alpaca';
import { binance } from './binance';
import type { DataProvider, Quote } from './DataProvider';
import { parseSymbol } from './symbols';

export function providerFor(symbol: string): DataProvider {
  return parseSymbol(symbol).market === 'US' ? usProvider() : binance;
}

/** Alpaca when the user added keys (real-time), otherwise our keyless server proxy. */
function usProvider(): DataProvider {
  return hasAlpaca() ? alpaca : usFree;
}

/** Search crypto and (when keys exist) US stocks in parallel. US results first when query looks like a stock ticker. */
export async function searchAll(query: string): Promise<{ results: SymbolInfo[]; errors: string[] }> {
  const jobs: Promise<SymbolInfo[]>[] = [binance.searchSymbols(query)];
  jobs.push(hasAlpaca() ? alpaca.searchSymbols(query).catch(() => usFree.searchSymbols(query)) : usFree.searchSymbols(query));
  const settled = await Promise.allSettled(jobs);
  const errors: string[] = [];
  const lists = settled.map((s) => {
    if (s.status === 'fulfilled') return s.value;
    errors.push(s.reason instanceof Error ? s.reason.message : String(s.reason));
    return [];
  });
  const [crypto, us = []] = lists;
  const Q = query.trim().toUpperCase();
  // empty box: a few of each so both markets are visible
  if (!Q) return { results: [...us.slice(0, 8), ...crypto.slice(0, 8)], errors };
  const usFirst = us.some((u) => u.ticker === Q) || (Q.length <= 5 && !crypto.some((c) => c.base === Q));
  return { results: usFirst ? [...us, ...crypto] : [...crypto, ...us], errors };
}

/** Subscribe to quotes for a mixed list of symbols, routed to each provider. */
export function subscribeQuotesMixed(symbols: string[], cb: (q: Quote) => void): () => void {
  const crypto = symbols.filter((s) => parseSymbol(s).market === 'BINANCE');
  const us = symbols.filter((s) => parseSymbol(s).market === 'US');
  const offs: (() => void)[] = [];
  if (crypto.length) {
    binance.getQuotes(crypto).then((qs) => qs.forEach(cb)).catch(() => undefined);
    offs.push(binance.subscribeQuotes(crypto, cb));
  }
  if (us.length) offs.push(usProvider().subscribeQuotes(us, cb));
  return () => offs.forEach((o) => o());
}
