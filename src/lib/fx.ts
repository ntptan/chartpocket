// THB per 1 USD, daily reference rates (ECB via frankfurter.app). Cached forever per date.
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

export interface FxProvider {
  rateOn(date: string): Promise<number | null>;
  latest(): Promise<number | null>;
}

export const fx: FxProvider = {
  async rateOn(date) {
    if (cache[date]) return cache[date];
    try {
      const r = await fetch(`https://api.frankfurter.app/${date}?from=USD&to=THB`);
      if (!r.ok) return null;
      const j = (await r.json()) as { rates?: { THB?: number } };
      const v = j.rates?.THB ?? null;
      if (v && date < new Date().toISOString().slice(0, 10)) {
        cache[date] = v;
        localStorage.setItem(KEY, JSON.stringify(cache));
      }
      return v;
    } catch {
      return null;
    }
  },
  async latest() {
    // offline / API down: the last rate we saw beats none (else THB plans and Thai stocks count as 0)
    const saved = Number(localStorage.getItem(LATEST)) || null;
    try {
      const r = await fetch('https://api.frankfurter.app/latest?from=USD&to=THB');
      if (!r.ok) return saved;
      const j = (await r.json()) as { rates?: { THB?: number } };
      const v = j.rates?.THB;
      if (!v) return saved;
      localStorage.setItem(LATEST, String(v));
      return v;
    } catch {
      return saved;
    }
  },
};
