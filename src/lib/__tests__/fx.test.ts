import { afterEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, string> = {};
vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v) });
const { fx } = await import('../fx');

afterEach(() => vi.unstubAllGlobals());

describe('fx.latest', () => {
  it('keeps the last rate for when the API is down', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ rates: { THB: 35.2 } }) }));
    expect(await fx.latest()).toBe(35.2);
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    expect(await fx.latest()).toBe(35.2);
    vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
    expect(await fx.latest()).toBe(35.2);
  });
});

describe('fx via our server', () => {
  it('uses us-data first, falls back to ECB, rejects junk', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v) });
    vi.stubEnv('VITE_SUPABASE_URL', 'https://x.supabase.co');
    const { fx: f } = await import('../fx');
    vi.stubGlobal('fetch', async (u: string) => ({ ok: true, json: async () => (u.includes('us-data') ? { thb: 33.1 } : { rates: { THB: 34 } }) }));
    expect(await f.latest()).toBe(33.1);
    vi.stubGlobal('fetch', async (u: string) => (u.includes('us-data') ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ rates: { THB: 34 } }) }));
    expect(await f.rateOn('2026-01-05')).toBe(34);
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ thb: 0.03, rates: { THB: 0 } }) }));
    expect(await f.rateOn('2026-01-06')).toBeNull();
    vi.unstubAllEnvs();
  });
});
