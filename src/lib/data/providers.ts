import { usFree } from './usFree';
import type { SymbolInfo } from '../../types';
import { hasAlpaca } from '../../store/settingsStore';
import { alpaca } from './alpaca';
import { binance } from './binance';
import type { DataProvider, Quote } from './DataProvider';
import { parseSymbol } from './symbols';

export function providerFor(symbol: string): DataProvider {
  const m = parseSymbol(symbol).market;
  // Thai stocks and gold always come through our server (Alpaca has US stocks only)
  return m === 'US' ? usProvider() : m === 'SET' || m === 'GOLD' ? usFree : binance;
}

/** Alpaca when the user added keys (real-time), otherwise our keyless server proxy. */
function usProvider(): DataProvider {
  return hasAlpaca() ? alpaca : usFree;
}

/** Search crypto and (when keys exist) US stocks in parallel. US results first when query looks like a stock ticker. */
export async function searchAll(query: string): Promise<{ results: SymbolInfo[]; errors: string[] }> {
  const jobs: Promise<SymbolInfo[]>[] = [binance.searchSymbols(query)];
  // usFree also finds Thai stocks; with Alpaca keys add those to Alpaca's US list
  jobs.push(
    hasAlpaca()
      ? Promise.all([alpaca.searchSymbols(query), usFree.searchSymbols(query).catch(() => [])]).then(([u, f]) => [...u, ...f.filter((x) => x.market === 'SET' || x.market === 'GOLD')]).catch(() => usFree.searchSymbols(query))
      : usFree.searchSymbols(query),
  );
  const settled = await Promise.allSettled(jobs);
  const errors: string[] = [];
  const lists = settled.map((s) => {
    if (s.status === 'fulfilled') return s.value;
    errors.push(s.reason instanceof Error ? s.reason.message : String(s.reason));
    return [];
  });
  const [crypto, stocks = []] = lists;
  const us = stocks.filter((s) => s.market === 'US');
  const th = stocks.filter((s) => s.market === 'SET' || s.market === 'GOLD');
  const Q = query.trim().toUpperCase();
  // empty box: a few of each so every market is visible
  if (!Q) return { results: [...us.slice(0, 8), ...th.slice(0, 6), ...crypto.slice(0, 8)], errors };
  // an exact ticker match goes first, whatever the market
  const exact = (l: SymbolInfo[]) => l.some((u) => u.ticker === Q);
  const thai = /[\u0E00-\u0E7F]/.test(query);
  const groups = thai || (exact(th) && !exact(us)) ? [th, us, crypto] : exact(us) || (Q.length <= 5 && !crypto.some((c) => c.base === Q)) ? [us, th, crypto] : [crypto, us, th];
  return { results: groups.flat(), errors };
}

/** Subscribe to quotes for a mixed list of symbols, routed to each provider. */
export function subscribeQuotesMixed(symbols: string[], cb: (q: Quote) => void): () => void {
  const crypto = symbols.filter((s) => parseSymbol(s).market === 'BINANCE');
  const us = symbols.filter((s) => parseSymbol(s).market === 'US');
  const th = symbols.filter((s) => ['SET', 'GOLD'].includes(parseSymbol(s).market));
  const offs: (() => void)[] = [];
  if (th.length) offs.push(usFree.subscribeQuotes(th, cb));
  if (crypto.length) {
    binance.getQuotes(crypto).then((qs) => qs.forEach(cb)).catch(() => undefined);
    offs.push(binance.subscribeQuotes(crypto, cb));
  }
  if (us.length) offs.push(usProvider().subscribeQuotes(us, cb));
  return () => offs.forEach((o) => o());
}
