// THB per 1 USD: our server (Yahoo THB=X, via the us-data Edge Function) first, ECB rates from
// frankfurter.app as a fallback — either can be unreachable on a phone. Past dates are cached forever.
const KEY = 'cp-fx-usdthb';
const LATEST = 'cp-fx-latest';

function load(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

const cache = load();
const BASE = import.meta.env.VITE_SUPABASE_URL as string | undefined;
// a sane THB/USD range: never save junk from a broken response
const ok = (v: unknown): v is number => typeof v === 'number' && v > 10 && v < 100;

async function server(date?: string): Promise<number | null> {
  if (!BASE) return null;
  try {
    const r = await fetch(`${BASE}/functions/v1/us-data?fn=fx${date ? `&date=${date}` : ''}`);
    if (!r.ok) return null;
    const v = ((await r.json()) as { thb?: number }).thb;
    return ok(v) ? v : null;
  } catch {
    return null;
  }
}

async function ecb(path: string): Promise<number | null> {
  try {
    const r = await fetch(`https://api.frankfurter.app/${path}?from=USD&to=THB`);
    if (!r.ok) return null;
    const v = ((await r.json()) as { rates?: { THB?: number } }).rates?.THB;
    return ok(v) ? v : null;
  } catch {
    return null;
  }
}

export interface FxProvider {
  rateOn(date: string): Promise<number | null>;
  latest(): Promise<number | null>;
}

export const fx: FxProvider = {
  async rateOn(date) {
    if (cache[date]) return cache[date];
    const v = (await server(date)) ?? (await ecb(date));
    if (v && date < new Date().toISOString().slice(0, 10)) {
      cache[date] = v;
      localStorage.setItem(KEY, JSON.stringify(cache));
    }
    return v;
  },
  async latest() {
    // offline / API down: the last rate we saw beats none (else THB plans and Thai stocks count as 0)
    const v = (await server()) ?? (await ecb('latest'));
    if (!v) return Number(localStorage.getItem(LATEST)) || null;
    localStorage.setItem(LATEST, String(v));
    return v;
  },
};
