// Read-only Bitkub relay: signs one request with the user's API key + secret and returns Bitkub's JSON.
// The key and secret arrive in each request body from the app (kept on the user's device) and are
// never stored or logged here. Only the two read endpoints the app needs are reachable.
// POST { key, secret, op: 'balances' } | { key, secret, op: 'history', sym: 'BTC_THB', page?: number }
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const API = 'https://api.bitkub.com';
const SYM = /^[A-Z0-9]{1,15}_THB$/;
const CRED = /^[A-Za-z0-9]{16,128}$/;

const out = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function hmacHex(secret: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return out({ error: 'POST only' }, 405);
  let b: { key?: string; secret?: string; op?: string; sym?: string; page?: number };
  try {
    b = await req.json();
  } catch {
    return out({ error: 'bad json' }, 400);
  }
  const { key = '', secret = '', op } = b;
  if (!CRED.test(key) || !CRED.test(secret)) return out({ error: 'bad key' }, 400);
  let path: string;
  if (op === 'balances') path = '/api/v4/wallet/balances';
  else if (op === 'history') {
    const sym = String(b.sym ?? '').toUpperCase();
    const page = Math.trunc(Number(b.page ?? 1));
    if (!SYM.test(sym) || !(page >= 1 && page <= 1000)) return out({ error: 'bad params' }, 400);
    path = `/api/v3/market/my-order-history?sym=${sym}&p=${page}&lmt=100`;
  } else return out({ error: 'bad op' }, 400);
  try {
    const ts = String(await (await fetch(`${API}/api/v3/servertime`)).json());
    const sign = await hmacHex(secret, `${ts}GET${path}`);
    const r = await fetch(API + path, {
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-BTK-APIKEY': key, 'X-BTK-TIMESTAMP': ts, 'X-BTK-SIGN': sign },
    });
    const text = await r.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return out({ error: `bitkub ${r.status}` }, 502);
    }
    return out({ status: r.status, data });
  } catch (e) {
    return out({ error: String((e as Error).message ?? e) }, 502);
  }
});
