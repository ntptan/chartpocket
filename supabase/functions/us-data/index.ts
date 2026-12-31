// Keyless US stock prices for the app (Yahoo Finance via the server — the browser can't call Yahoo: no CORS).
// GET ?fn=quotes&s=AAPL,NVDA,SET:PTT | ?fn=candles&s=AAPL&tf=1d&limit=500[&end=unix] | ?fn=search&q=nvd[&th=1] | ?fn=fx[&date=YYYY-MM-DD] (THB per USD)
// | ?fn=events&s=AAPL (next earnings date, ex-dividend dates)
// Thai stocks (SET) go by their app id SET:PTT (Yahoo PTT.BK).
// Public read-only market data, so no auth; responses are cached briefly to stay gentle on Yahoo.
import { yahooCandles, yahooEvents, yahooQuotes, yahooSearch, yahooUsdThbOn } from '../_shared/yahoo.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const cache = new Map<string, { at: number; body: string }>();
const TTL: Record<string, number> = { quotes: 10_000, candles: 20_000, search: 3600_000, fx: 600_000, events: 6 * 3600_000 };

// GOLD:ทองคำแท่ง = Thai gold bar
const TICKER = /^(SET:)?[A-Z][A-Z0-9.\-&]{0,11}$|^GOLD:[\u0E00-\u0E7F]{1,20}$/;

function json(body: string, status = 200, maxAge = 0) {
  return new Response(body, {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${maxAge}` },
  });
}

async function run(fn: string, p: URLSearchParams): Promise<unknown> {
  if (fn === 'quotes') {
    const syms = (p.get('s') ?? '').toUpperCase().split(',').filter((t) => TICKER.test(t)).slice(0, 60);
    return yahooQuotes(syms);
  }
  if (fn === 'candles') {
    const s = (p.get('s') ?? '').toUpperCase();
    if (!TICKER.test(s)) throw new Error('bad symbol');
    const limit = Math.min(Math.max(+(p.get('limit') ?? 500) || 500, 1), 1000);
    const end = p.get('end') ? +p.get('end')! : undefined;
    return yahooCandles(s, p.get('tf') ?? '1d', limit, end);
  }
  if (fn === 'events') {
    const s = (p.get('s') ?? '').toUpperCase();
    if (!TICKER.test(s)) throw new Error('bad symbol');
    return yahooEvents(s);
  }
  if (fn === 'search') return yahooSearch((p.get('q') ?? '').slice(0, 40), p.get('th') === '1');
  if (fn === 'fx') {
    const d = p.get('date') ?? undefined;
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('bad date');
    return { thb: await yahooUsdThbOn(d) };
  }
  throw new Error('bad fn');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const url = new URL(req.url);
  const fn = url.searchParams.get('fn') ?? '';
  const key = url.search;
  const ttl = TTL[fn] ?? 10_000;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return json(hit.body, 200, Math.floor(ttl / 1000));
  try {
    const body = JSON.stringify(await run(fn, url.searchParams));
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), body });
    return json(body, 200, Math.floor(ttl / 1000));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json(JSON.stringify({ error: msg }), /not found|bad/.test(msg) ? 400 : 502);
  }
});
