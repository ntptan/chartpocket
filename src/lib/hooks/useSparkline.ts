import { useEffect, useState } from 'react';
import { providerFor } from '../data/providers';
import { isUS } from '../data/symbols';
import { hasAlpaca } from '../../store/settingsStore';

/** Last ~2 days of hourly closes per symbol, shared across rows and refreshed every 10 minutes. */
const cache = new Map<string, { at: number; closes: number[] }>();
const inflight = new Map<string, Promise<number[]>>();
const TTL = 10 * 60_000;

function load(symbol: string): Promise<number[]> {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.closes);
  if (isUS(symbol) && !hasAlpaca()) return Promise.resolve([]);
  let p = inflight.get(symbol);
  if (!p) {
    p = providerFor(symbol)
      .getCandles(symbol, '1h', { limit: 48 })
      .then((c) => c.map((x) => x.close))
      .catch(() => [] as number[])
      .then((closes) => {
        cache.set(symbol, { at: Date.now(), closes });
        inflight.delete(symbol);
        return closes;
      });
    inflight.set(symbol, p);
  }
  return p;
}

export function useSparkline(symbol: string): number[] {
  const [data, setData] = useState<number[]>(() => cache.get(symbol)?.closes ?? []);
  useEffect(() => {
    let alive = true;
    const run = () => load(symbol).then((c) => alive && setData(c));
    run();
    const iv = setInterval(run, TTL);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [symbol]);
  return data;
}
