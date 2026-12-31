import type { Market, SymbolInfo } from '../../types';

export function parseSymbol(id: string): { market: Market; ticker: string } {
  const i = id.indexOf(':');
  if (i < 0) return { market: 'BINANCE', ticker: id.toUpperCase() };
  return { market: id.slice(0, i) as Market, ticker: id.slice(i + 1) };
}

export function shortName(id: string | null | undefined): string {
  if (!id) return '';
  return parseSymbol(id).ticker;
}

export function isUS(id: string): boolean {
  return id.startsWith('US:');
}

/** Thai stock on the SET (prices in baht, via Yahoo `.BK`). */
export function isSET(id: string): boolean {
  return id.startsWith('SET:');
}

/** Thai gold bar 96.5%, baht per baht-weight (Gold Traders Association price) */
export const GOLD_TH = 'GOLD:ทองคำแท่ง';
export const isGold = (id: string) => id.startsWith('GOLD:');
/** priced in baht: Thai stocks and Thai gold */
export const isThb = (id: string) => isSET(id) || isGold(id);
export const isCrypto = (id: string) => !isStock(id) && !isGold(id);

/** Stock (US or Thai) — not crypto. */
export function isStock(id: string): boolean {
  return isUS(id) || isSET(id);
}

/** 'หุ้น US' / 'หุ้นไทย' / 'คริปโต' */
export function marketLabel(id: string): string {
  return isUS(id) ? 'หุ้น US' : isSET(id) ? 'หุ้นไทย' : isGold(id) ? 'ทองคำ' : 'คริปโต';
}

export function info(id: string, name?: string): SymbolInfo {
  const { market, ticker } = parseSymbol(id);
  return { id, market, ticker, name };
}

/** Cache helper for large lists in localStorage with a TTL. */
export function readCache<T>(key: string, ttlMs: number): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const { at, data } = JSON.parse(raw) as { at: number; data: T };
    if (Date.now() - at > ttlMs) return null;
    return data;
  } catch {
    return null;
  }
}

export function writeCache(key: string, data: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* quota exceeded — skip caching */
  }
}

export function rankMatches<T extends { ticker: string; name?: string }>(list: T[], q: string, max = 50): T[] {
  const Q = q.trim().toUpperCase();
  if (!Q) return list.slice(0, max);
  const scored: { s: number; x: T }[] = [];
  for (const x of list) {
    const t = x.ticker.toUpperCase();
    const n = (x.name ?? '').toUpperCase();
    let s = -1;
    if (t === Q) s = 0;
    else if (t.startsWith(Q)) s = 1 + t.length / 100;
    else if (t.includes(Q)) s = 3;
    else if (n.includes(Q)) s = 4;
    if (s >= 0) scored.push({ s, x });
  }
  scored.sort((a, b) => a.s - b.s);
  return scored.slice(0, max).map((v) => v.x);
}
