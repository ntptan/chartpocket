// Earnings / ex-dividend dates of held stocks, kept 12 hours on the device.
import { useEffect, useState } from 'react';
import { upcomingEvents, type MarketEvents, type UpcomingEvent } from '../alerts';
import { stockEvents } from './usFree';

const KEY = 'cp-events';
const TTL = 12 * 3600_000;
type Store = Record<string, { at: number; ev: MarketEvents }>;
const load = (): Store => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
};

async function eventsOf(sym: string): Promise<MarketEvents | null> {
  const st = load();
  const hit = st[sym];
  if (hit && Date.now() - hit.at < TTL) return hit.ev;
  try {
    const ev = await stockEvents(sym);
    if (!ev || !Array.isArray(ev.divs)) return hit?.ev ?? null;
    const now = load();
    now[sym] = { at: Date.now(), ev };
    localStorage.setItem(KEY, JSON.stringify(now));
    return ev;
  } catch {
    // offline / server down: yesterday's dates beat none
    return hit?.ev ?? null;
  }
}

/** Upcoming events of `symbols` (stocks only), soonest first. */
export function useUpcomingEvents(symbols: string[], today: string): { list: UpcomingEvent[]; loading: boolean } {
  const [list, setList] = useState<UpcomingEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const key = symbols.join(',');
  useEffect(() => {
    if (!symbols.length) return setList([]);
    let alive = true;
    setLoading(true);
    Promise.all(symbols.map(async (s) => {
      const ev = await eventsOf(s);
      return ev ? upcomingEvents(s, ev, today) : [];
    })).then((r) => {
      if (!alive) return;
      setList(r.flat().sort((a, b) => a.date.localeCompare(b.date)));
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [key, today]); // eslint-disable-line react-hooks/exhaustive-deps
  return { list, loading };
}
