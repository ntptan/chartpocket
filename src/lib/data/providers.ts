import { US_POPULAR } from './usPopular';
import type { SymbolInfo } from '../../types';
import { hasAlpaca } from '../../store/settingsStore';
import { alpaca } from './alpaca';
import { binance } from './binance';
import type { DataProvider, Quote } from './DataProvider';
import { parseSymbol, rankMatches } from './symbols';

export function providerFor(symbol: string): DataProvider {
  return parseSymbol(symbol).market === 'US' ? alpaca : binance;
}

/** Search crypto and (when keys exist) US stocks in parallel. US results first when query looks like a stock ticker. */
export async function searchAll(query: string): Promise<{ results: SymbolInfo[]; errors: string[] }> {
  const jobs: Promise<SymbolInfo[]>[] = [binance.searchSymbols(query)];
  // with a key: Alpaca's full list; without one: the built-in popular US stocks & ETFs
  jobs.push(hasAlpaca() ? alpaca.searchSymbols(query).catch(() => rankMatches(US_POPULAR, query, 30)) : Promise.resolve(rankMatches(US_POPULAR, query, 30)));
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
  if (us.length && hasAlpaca()) offs.push(alpaca.subscribeQuotes(us, cb));
  return () => offs.forEach((o) => o());
}
