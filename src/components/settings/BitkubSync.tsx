import { useState } from 'react';
import type { Trade } from '../../types';
import { supabase } from '../../lib/supabase';
import { fx } from '../../lib/fx';
import { bkTag, fromBitkub, type BkFill } from '../../lib/bitkub';
import { computePortfolio } from '../../lib/portfolio';
import { fmtQty } from '../../lib/format';
import { zonedParts } from '../../lib/time';
import { usePortfolio } from '../../store/portfolioStore';
import { useSettings } from '../../store/settingsStore';
import { toast } from '../../store/uiStore';

// key + secret live on this device only (like the Alpaca key); the bitkub Edge Function signs each
// request and keeps nothing
const KEY = 'cp-bitkub';
type Cred = { key: string; secret: string };
const loadCred = (): Cred => {
  try {
    return { key: '', secret: '', ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { key: '', secret: '' };
  }
};

type NewTrade = Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>;
interface Preview {
  rows: { coin: string; bitkub: number; app: number; added: number }[];
  trades: NewTrade[];
  warn: string[];
}

async function call<T>(cred: Cred, body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('เวอร์ชันนี้ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์');
  const { data, error } = await supabase.functions.invoke('bitkub', { body: { ...cred, ...body } });
  if (error) throw new Error('ติดต่อเซิร์ฟเวอร์ไม่ได้');
  const r = data as { error?: string; status?: number; data?: unknown };
  if (r.error) throw new Error(r.error === 'bad key' ? 'API key / secret ไม่ถูกรูปแบบ' : r.error);
  return r.data as T;
}

// Bitkub v4 answers { code, message, data }, v3 { error, result, pagination }
const bkError = (d: { code?: string; message?: string; error?: number }) =>
  d.code !== undefined && d.code !== '0' ? `Bitkub: ${d.message ?? d.code}` : d.error ? `Bitkub ตอบ error ${d.error}` : '';

/** Balances + every fill not imported yet (tags `bk:<txn>`), compared with what the app holds after adding them. */
async function fetchBitkub(cred: Cred, tz: string, step: (s: string) => void): Promise<Preview> {
  step('กำลังดึงยอดคงเหลือ…');
  const bal = await call<{ code?: string; message?: string; data?: { currency: string; total: string }[] }>(cred, { op: 'balances' });
  const e1 = bkError(bal);
  if (e1) throw new Error(e1);
  const held = new Map((bal.data ?? []).filter((b) => b.currency !== 'THB' && Number(b.total) > 0).map((b) => [b.currency, Number(b.total)]));
  const trades = usePortfolio.getState().trades.filter((t) => !t.deletedAt);
  const have = new Set(trades.flatMap((t) => t.tags ?? []));
  // coins sold to zero drop out of the balances: also re-check ones imported before
  const coins = new Set(held.keys());
  for (const t of trades) if (t.account === 'Bitkub') coins.add(t.symbol.replace(/^BINANCE:/, '').replace(/USDT$/, ''));
  const fresh: NewTrade[] = [];
  const warn: string[] = [];
  for (const coin of coins) {
    if (!/^[A-Z0-9]{1,15}$/.test(coin)) continue;
    step(`กำลังดึงประวัติ ${coin}…`);
    // shortcut: stops at 50 pages × 100 fills per coin, enough for a personal account
    for (let page = 1; page <= 50; page++) {
      const h = await call<{ error?: number; code?: string; message?: string; result?: BkFill[]; pagination?: { next?: number | null } }>(cred, { op: 'history', sym: `${coin}_THB`, page });
      const e2 = bkError(h);
      if (e2) {
        warn.push(`${coin}: ${e2}`);
        break;
      }
      for (const f of h.result ?? []) {
        if (have.has(bkTag(f))) continue;
        const z = zonedParts(f.ts, tz);
        const d = `${z.y}-${String(z.mo).padStart(2, '0')}-${String(z.d).padStart(2, '0')}`;
        const rate = (await fx.rateOn(d)) ?? (await fx.latest());
        const t = rate ? fromBitkub(f, coin, rate, tz) : null;
        if (t) {
          fresh.push(t);
          have.add(bkTag(f));
        } else warn.push(`${coin}: ข้ามรายการ ${f.txn_id} (ไม่มีเรตบาท / ข้อมูลไม่ครบ)`);
      }
      if (!h.pagination?.next) break;
    }
  }
  const after = computePortfolio([...trades, ...fresh.map((t, i) => ({ ...t, id: `_bk${i}`, createdAt: 0, updatedAt: 0 }))]).holdings;
  const rows = [...coins].map((coin) => ({
    coin,
    bitkub: held.get(coin) ?? 0,
    app: after[`BINANCE:${coin}USDT`]?.qty ?? 0,
    added: fresh.filter((t) => t.symbol === `BINANCE:${coin}USDT`).length,
  }));
  return { rows, trades: fresh, warn };
}

const AUTO = 'cp-bitkub-auto';
const AUTO_AT = 'cp-bitkub-at';
/** App start: add new Bitkub fills by itself (key saved + auto on), at most every 6 hours. */
export async function autoBitkub() {
  const cred = loadCred();
  if (!cred.key || !cred.secret || localStorage.getItem(AUTO) === '0') return;
  if (Date.now() - Number(localStorage.getItem(AUTO_AT) || 0) < 6 * 3600_000) return;
  localStorage.setItem(AUTO_AT, String(Date.now()));
  try {
    const p = await fetchBitkub(cred, useSettings.getState().timezone, () => {});
    if (p.trades.length) toast(`เพิ่ม ${usePortfolio.getState().addMany(p.trades)} รายการใหม่จาก Bitkub`, 'success');
  } catch (e) {
    console.warn('bitkub auto', (e as Error).message);
  }
}

export function BitkubSync() {
  const [cred, setCred] = useState(loadCred);
  const [remember, setRemember] = useState(true);
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO) !== '0');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const tz = useSettings((s) => s.timezone);

  const run = async () => {
    setErr('');
    setPreview(null);
    if (remember) localStorage.setItem(KEY, JSON.stringify(cred));
    else localStorage.removeItem(KEY);
    try {
      setPreview(await fetchBitkub(cred, tz, setBusy));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const save = () => {
    if (!preview) return;
    const n = usePortfolio.getState().addMany(preview.trades);
    toast(`เพิ่ม ${n} รายการจาก Bitkub แล้ว`, 'success');
    setPreview(null);
  };

  const ready = cred.key.length >= 16 && cred.secret.length >= 16;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        ดึงประวัติซื้อขายจาก Bitkub มาเป็นรายการในพอร์ต (ทุนเฉลี่ยถูกต้อง) และเทียบยอดเหรียญที่ถือ · สร้าง API key ที่ bitkub.com → API Management <b>โดยไม่ติ๊กสิทธิ์ Trade / Deposit / Withdraw</b> (อ่านอย่างเดียว)
      </p>
      <label className="block">
        <span className="label">API key</span>
        <input className="field font-mono" autoComplete="off" spellCheck={false} value={cred.key} onChange={(e) => setCred({ ...cred, key: e.target.value.trim() })} />
      </label>
      <label className="block">
        <span className="label">API secret</span>
        <input className="field font-mono" type="password" autoComplete="off" value={cred.secret} onChange={(e) => setCred({ ...cred, secret: e.target.value.trim() })} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" className="h-5 w-5" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        จำไว้ในเครื่องนี้ (ไม่ส่งขึ้นบัญชี / ไม่ซิงก์ไปเครื่องอื่น)
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={auto && remember}
          disabled={!remember}
          onChange={(e) => {
            setAuto(e.target.checked);
            localStorage.setItem(AUTO, e.target.checked ? '1' : '0');
          }}
        />
        ดึงรายการใหม่อัตโนมัติเมื่อเปิดแอป (ทุก 6 ชม.)
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-primary" disabled={!ready || !!busy} onClick={() => void run()}>
          {busy ? 'กำลังดึง…' : 'ดึงข้อมูลจาก Bitkub'}
        </button>
        <button
          className="btn-ghost"
          onClick={() => {
            localStorage.removeItem(KEY);
            setCred({ key: '', secret: '' });
            setRemember(false);
            setPreview(null);
          }}
        >
          ลบ key
        </button>
      </div>
      {busy && <p className="text-sm text-muted">{busy}</p>}
      {err && <p className="text-sm text-down">{err}</p>}
      {preview && (
        <div className="space-y-2 rounded-xl bg-panel2 p-3">
          {preview.rows.length === 0 ? (
            <p className="text-sm text-muted">ไม่มีเหรียญใน Bitkub</p>
          ) : (
            <table className="num w-full text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="text-left font-normal">เหรียญ</th>
                  <th className="text-right font-normal">ใน Bitkub</th>
                  <th className="text-right font-normal">ในแอป (หลังเพิ่ม)</th>
                  <th className="text-right font-normal">ใหม่</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.coin}>
                    <td className="py-1 font-semibold">{r.coin}</td>
                    <td className="text-right">{fmtQty(r.bitkub)}</td>
                    <td className={`text-right ${Math.abs(r.app - r.bitkub) > Math.max(r.bitkub, r.app) * 0.01 ? 'text-accent-ink' : ''}`}>{fmtQty(r.app)}</td>
                    <td className="text-right">{r.added}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {preview.rows.some((r) => Math.abs(r.app - r.bitkub) > Math.max(r.bitkub, r.app) * 0.01) && (
            <p className="text-xs text-muted">ตัวเลขสีทอง = ยอดไม่ตรงกับ Bitkub เช่น โอนเหรียญเข้า/ออก, แลกเหรียญ (Coin Convert) หรือมีรายการที่บันทึกเองซ้ำ — ปรับด้วย "หุ้นที่มีอยู่" หรือแก้รายการในประวัติ</p>
          )}
          {preview.warn.map((w) => (
            <p key={w} className="text-xs text-down">
              {w}
            </p>
          ))}
          {preview.trades.length > 0 ? (
            <button className="btn-primary w-full" onClick={save}>
              เพิ่ม {preview.trades.length} รายการเข้าพอร์ต
            </button>
          ) : (
            <p className="text-sm text-muted">ไม่มีรายการใหม่ · ดึงซ้ำได้ รายการที่เคยเพิ่มจะไม่ซ้ำ</p>
          )}
        </div>
      )}
    </div>
  );
}
