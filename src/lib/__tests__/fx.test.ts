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
