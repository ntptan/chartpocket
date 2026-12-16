import { useEffect, useMemo, useState } from 'react';
import { usePortfolio } from '../../store/portfolioStore';
import { useSettings } from '../../store/settingsStore';
import { providerFor } from '../data/providers';
import { buildHistory, type DailyClose, type HistoryPoint } from '../portfolio/history';
import { todayIso } from '../format';
import { tradesInUsd, usdPer } from '../portfolio/ccy';
import { useUsdThb } from './usePortfolioView';

/** Daily closes per symbol, kept for 30 minutes and shared by every chart. */
const cache = new Map<string, { at: number; days: number; closes: DailyClose[] }>();
const TTL = 30 * 60_000;

async function dailyCloses(symbol: string, days: number): Promise<DailyClose[]> {
  const hit = cache.get(symbol);
  if (hit && hit.days >= days && Date.now() - hit.at < TTL) return hit.closes;
  const candles = await providerFor(symbol).getCandles(symbol, '1d', { limit: Math.min(1000, days + 5) });
  const closes = candles.map((c) => ({ date: new Date(c.time * 1000).toISOString().slice(0, 10), close: c.close }));
  cache.set(symbol, { at: Date.now(), days, closes });
  return closes;
}

export function useDailyCloses(symbol: string | null, days: number): DailyClose[] | null {
  const [data, setData] = useState<DailyClose[] | null>(null);
  useEffect(() => {
    if (!symbol) return setData(null);
    let alive = true;
    dailyCloses(symbol, days)
      .then((c) => alive && setData(c))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [symbol, days]);
  return data;
}

/** Portfolio value per day since the first trade (overall + per symbol). */
export function usePortfolioHistory(): { points: HistoryPoint[]; loading: boolean; missing: string[] } {
  const trades = usePortfolio((s) => s.trades);
  const tz = useSettings((s) => s.timezone);
  const alpacaKey = useSettings((s) => s.alpacaKey);
  const live = useMemo(() => trades.filter((t) => !t.deletedAt), [trades]);
  const symbols = useMemo(() => [...new Set(live.map((t) => t.symbol))].sort(), [live]);
  const from = useMemo(() => live.reduce((m, t) => (t.date < m ? t.date : m), '9999-12-31'), [live]);
  const today = todayIso(tz);
  const [closes, setCloses] = useState<Record<string, DailyClose[]>>({});
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);

  useEffect(() => {
    if (!symbols.length) return;
    const days = Math.max(30, Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000) + 2);
    let alive = true;
    setLoading(true);
    Promise.all(
      symbols.map(async (s) => {
        try {
          return [s, await dailyCloses(s, days)] as const;
        } catch {
          return [s, null] as const;
        }
      }),
    ).then((res) => {
      if (!alive) return;
      const map: Record<string, DailyClose[]> = {};
      const miss: string[] = [];
      for (const [s, c] of res) c ? (map[s] = c) : miss.push(s);
      setCloses(map);
      setMissing(miss);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [symbols.join(','), from, today, alpacaKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // SET symbols are in baht: add them up in USD like the rest of the portfolio
  const thb = useUsdThb();
  const points = useMemo(() => {
    if (!symbols.length || from > today) return [];
    const usd: Record<string, DailyClose[]> = {};
    for (const [s, list] of Object.entries(closes)) {
      const f = usdPer(s, thb);
      usd[s] = f === 1 ? list : list.map((c) => ({ date: c.date, close: c.close * f }));
    }
    return buildHistory(tradesInUsd(live, thb), usd, from, today);
  }, [live, closes, from, today, symbols.length, thb]);
  return { points, loading, missing };
}
