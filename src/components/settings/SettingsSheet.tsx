import { useEffect, useState, type ReactNode } from 'react';
import { BitkubSync } from './BitkubSync';
import { DEFAULT_BINANCE_REST, DEFAULT_BINANCE_WS, useSettings } from '../../store/settingsStore';
import { toast } from '../../store/uiStore';
import { authError, sendPasswordReset, setPassword, signInWithEmail, signInWithPassword, signOut, signUpWithPassword, useAuth } from '../../store/authStore';
import { supabase } from '../../lib/supabase';
import { pullAll } from '../../lib/sync';
import { alpacaStream, testAlpaca } from '../../lib/data/alpaca';
import { disablePush, enablePush, isIos, pushState, testPush, type PushState } from '../../lib/push';
import { fmtDateTimeTh } from '../../lib/format';
import { BottomSheet, Segmented, Switch } from '../layout/BottomSheet';
import { Page } from '../layout/Page';
import { Icon } from '../common/Icon';
import { checkForUpdate } from '../layout/UpdateBanner';
import { CsvTools } from '../portfolio/PortfolioSheet';

const TIMEZONES = ['Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Hong_Kong', 'Europe/London', 'America/New_York', 'UTC'];

/** A labelled group of rows on one panel (iOS-settings style). */
function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mb-5 break-inside-avoid">
      <h2 className="mb-1.5 px-1 text-[13px] font-semibold text-muted">{title}</h2>
      <div className="divide-y divide-line rounded-[18px] bg-panel px-4">{children}</div>
      {note && <p className="mt-1.5 px-1 text-xs text-muted">{note}</p>}
    </section>
  );
}

/** A tappable row: icon, label, current value, chevron. */
const BUILT = new Date(__BUILD_TIME__).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Row({ icon, label, value, onClick, tone }: { icon: string; label: string; value?: ReactNode; onClick: () => void; tone?: 'warn' | 'ok' }) {
  return (
    <button className="flex min-h-[54px] w-full items-center gap-3 text-left" onClick={onClick}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-panel2">
        <Icon name={icon} size={17} />
      </span>
      <span className="min-w-0 flex-1">{label}</span>
      {value != null && <span className={`max-w-[48%] truncate text-sm ${tone === 'warn' ? 'text-accent-ink' : tone === 'ok' ? 'text-up' : 'text-muted'}`}>{value}</span>}
      <Icon name="next" size={16} className="shrink-0 text-muted" />
    </button>
  );
}

/** A row with a control on the right (no navigation). */
function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[54px] items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

const Toggle = Switch;

function Account() {
  const user = useAuth((s) => s.user);
  const syncing = useAuth((s) => s.syncing);
  const lastSync = useAuth((s) => s.lastSync);
  const recovery = useAuth((s) => s.recovery);
  const tz = useSettings((s) => s.timezone);
  const [mode, setMode] = useState<'in' | 'up' | 'forgot' | 'link'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [done, setDone] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);

  if (!supabase)
    return <p className="text-sm text-muted">เวอร์ชันนี้ยังไม่ได้ตั้งค่าการซิงก์ ข้อมูลจะอยู่ในเครื่องนี้เท่านั้น — สำรองข้อมูลได้ที่ ตั้งค่า → ข้อมูลของฉัน → ส่งออก CSV</p>;

  const run = async (job: () => Promise<string | void>) => {
    setBusy(true);
    setErr('');
    setDone('');
    try {
      const msg = await job();
      if (msg) setDone(msg);
    } catch (e) {
      setErr(authError(e));
    } finally {
      setBusy(false);
    }
  };

  const pwField = (label: string, auto: string) => (
    <label className="block">
      <span className="label">{label}</span>
      <span className="relative block">
        <input className="field pr-12" type={showPw ? 'text' : 'password'} required minLength={6} autoComplete={auto} value={pw} onChange={(e) => setPw(e.target.value)} />
        <button type="button" className="absolute top-0 right-0 flex h-full w-12 items-center justify-center text-muted" aria-label={showPw ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'} onClick={() => setShowPw((v) => !v)}>
          <Icon name={showPw ? 'eyeOff' : 'eye'} size={18} />
        </button>
      </span>
    </label>
  );
  const notes = (
    <>
      {err && <p className="text-sm text-down" role="alert">{err}</p>}
      {done && <p className="text-sm text-up" role="status">{done}</p>}
    </>
  );

  // signed in (or back from a reset-password email): set / change the password
  if (user && (recovery || pwOpen))
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await setPassword(pw);
            setPw('');
            setPwOpen(false);
            toast('ตั้งรหัสผ่านแล้ว — ใช้รหัสนี้เข้าสู่ระบบในแอปได้เลย');
          });
        }}
      >
        <p className="text-sm">{recovery ? 'ตั้งรหัสผ่านใหม่' : 'ตั้ง / เปลี่ยนรหัสผ่าน'} สำหรับ <b>{user.email}</b></p>
        {pwField('รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)', 'new-password')}
        {notes}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-ghost" onClick={() => (setPwOpen(false), useAuth.setState({ recovery: false }))}>
            ยกเลิก
          </button>
          <button className="btn-primary" disabled={busy}>
            บันทึกรหัสผ่าน
          </button>
        </div>
      </form>
    );

  if (user)
    return (
      <div className="space-y-3">
        <p className="text-sm">
          เข้าสู่ระบบด้วย <b>{user.email}</b>
        </p>
        <p className="text-xs text-muted">{syncing ? 'กำลังซิงก์…' : lastSync ? `ซิงก์ล่าสุด ${fmtDateTimeTh(lastSync, tz)}` : 'ยังไม่ได้ซิงก์'}</p>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" disabled={syncing} onClick={() => pullAll()}>
            ซิงก์ตอนนี้
          </button>
          <button className="btn-ghost" onClick={() => signOut()}>
            ออกจากระบบ
          </button>
        </div>
        <button className="btn-ghost w-full" onClick={() => (setPw(''), setErr(''), setPwOpen(true))}>
          ตั้ง / เปลี่ยนรหัสผ่าน
        </button>
      </div>
    );

  const go = (m: typeof mode) => {
    setMode(m);
    setErr('');
    setDone('');
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">เข้าสู่ระบบเพื่อซิงก์รายการติดตาม เส้นที่วาด การเตือน และพอร์ตข้ามเครื่อง และรับแจ้งเตือนแม้ปิดแอป</p>
      {(mode === 'in' || mode === 'up') && (
        <Segmented value={mode} onChange={go} items={[['in', 'เข้าสู่ระบบ'], ['up', 'สมัครใหม่']]} />
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const em = email.trim();
          void run(async () => {
            if (mode === 'in') return void (await signInWithPassword(em, pw));
            if (mode === 'up') {
              const r = await signUpWithPassword(em, pw);
              if (r === 'exists') throw new Error('already registered');
              if (r === 'confirm') {
                setMode('in');
                return `สร้างบัญชีแล้ว — เปิดลิงก์ยืนยันในอีเมล ${em} (เปิดในเบราว์เซอร์ได้) แล้วกลับมาเข้าสู่ระบบที่นี่ด้วยรหัสผ่าน`;
              }
              return;
            }
            if (mode === 'forgot') {
              await sendPasswordReset(em);
              return `ส่งลิงก์ตั้งรหัสใหม่ไปที่ ${em} แล้ว — เปิดลิงก์ ตั้งรหัสใหม่ในหน้าที่เปิดขึ้น แล้วกลับมาเข้าสู่ระบบในแอปด้วยรหัสใหม่`;
            }
            await signInWithEmail(em);
            return 'ส่งลิงก์ไปที่อีเมลแล้ว — เปิดลิงก์บนเครื่องนี้ (บน iPhone ลิงก์จะเปิดใน Safari ไม่ใช่แอปบนหน้าจอโฮม ให้ใช้รหัสผ่านแทน)';
          });
        }}
      >
        <label className="block">
          <span className="label">อีเมล</span>
          <input className="field" type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode === 'in' && pwField('รหัสผ่าน', 'current-password')}
        {mode === 'up' && pwField('ตั้งรหัสผ่าน (อย่างน้อย 6 ตัว)', 'new-password')}
        {notes}
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? 'กำลังดำเนินการ…' : mode === 'in' ? 'เข้าสู่ระบบ' : mode === 'up' ? 'สมัครและเข้าสู่ระบบ' : mode === 'forgot' ? 'ส่งลิงก์ตั้งรหัสใหม่' : 'ส่งลิงก์เข้าสู่ระบบ'}
        </button>
      </form>
      <div className="flex flex-wrap justify-center gap-x-4">
        {mode !== 'in' && (
          <button className="min-h-11 text-sm text-accent-ink" onClick={() => go('in')}>
            กลับไปเข้าสู่ระบบด้วยรหัสผ่าน
          </button>
        )}
        {mode === 'in' && (
          <button className="min-h-11 text-sm text-accent-ink" onClick={() => go('forgot')}>
            ลืมรหัสผ่าน / ยังไม่เคยตั้งรหัส
          </button>
        )}
        {mode === 'in' && (
          <button className="min-h-11 text-sm text-muted" onClick={() => go('link')}>
            ส่งลิงก์เข้าระบบทางอีเมลแทน
          </button>
        )}
      </div>
    </div>
  );
}

function PushControls() {
  const user = useAuth((s) => s.user);
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => pushState().then(setSt);
  useEffect(() => {
    void refresh();
  }, [user]);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">การเตือนราคาและรอบ DCA จะเด้งเข้ามือถือแม้ปิดแอปอยู่</p>
      {st === 'on' && <p className="text-sm text-up">เปิดอยู่ในเครื่องนี้</p>}
      {st === 'needs-install' && (
        <p className="text-sm">
          บน iPhone ต้องเพิ่มแอปไว้ที่หน้าจอโฮมก่อน (iOS 16.4 ขึ้นไป): กด <b>แชร์</b> → <b>เพิ่มไปยังหน้าจอโฮม</b> แล้วเปิดจากไอคอน
        </p>
      )}
      {st === 'unsupported' && <p className="text-sm text-muted">เบราว์เซอร์นี้รับการแจ้งเตือนไม่ได้</p>}
      {st === 'not-configured' && <p className="text-sm text-muted">เวอร์ชันนี้ยังไม่ได้ตั้งค่าการแจ้งเตือน</p>}
      {st === 'signed-out' && <p className="text-sm text-muted">ต้องเข้าสู่ระบบก่อน (บัญชี ด้านบนสุดของหน้าตั้งค่า) จึงจะรับแจ้งเตือนตอนปิดแอปได้</p>}
      {st === 'denied' && <p className="text-sm text-down">การแจ้งเตือนถูกปิด — เปิดในการตั้งค่า{isIos() ? 'ของ iPhone' : 'ของเบราว์เซอร์'}</p>}
      {(st === 'off' || st === 'on') && (
        <div className="grid grid-cols-2 gap-2">
          {st === 'off' ? (
            <button className="btn-primary col-span-2" disabled={busy} onClick={() => run(enablePush, 'เปิดการแจ้งเตือนแล้ว')}>
              เปิดการแจ้งเตือน
            </button>
          ) : (
            <>
              <button className="btn-ghost" disabled={busy} onClick={() => run(testPush, 'ส่งแล้ว — ดูที่การแจ้งเตือนของเครื่อง')}>
                ส่งทดสอบ
              </button>
              <button className="btn-ghost" disabled={busy} onClick={() => run(disablePush, 'ปิดการแจ้งเตือนในเครื่องนี้แล้ว')}>
                ปิดการแจ้งเตือน
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function UsStocks() {
  const s = useSettings();
  const [key, setKey] = useState(s.alpacaKey);
  const [secret, setSecret] = useState(s.alpacaSecret);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        ไม่ใส่ก็ดูราคาหุ้น US ได้ (อัปเดตทุก ~15 วินาที อาจช้ากว่าตลาดเล็กน้อย) — ถ้าอยากได้ราคาแบบเรียลไทม์ทุกวินาที สมัคร Alpaca (ฟรี) บัญชี <b>Paper Trading</b> ที่ alpaca.markets แล้วสร้าง API key มาใส่ที่นี่ key จะเก็บไว้ในเครื่องนี้เท่านั้น
      </p>
      <label className="block">
        <span className="label">API Key ID</span>
        <input className="field" value={key} autoComplete="off" spellCheck={false} onChange={(e) => setKey(e.target.value.trim())} />
      </label>
      <label className="block">
        <span className="label">Secret Key</span>
        <input className="field" type="password" value={secret} autoComplete="off" onChange={(e) => setSecret(e.target.value.trim())} />
      </label>
      <label className="block">
        <span className="label">แหล่งราคา</span>
        <select className="field" value={s.alpacaFeed} onChange={(e) => s.set({ alpacaFeed: e.target.value as 'iex' | 'sip' })}>
          <option value="iex">IEX (ฟรี, เรียลไทม์, volume บางส่วน)</option>
          <option value="sip">SIP (ทุกตลาด — แพ็กเกจเสียเงิน)</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button
          className="btn-primary"
          disabled={busy}
          onClick={async () => {
            s.set({ alpacaKey: key, alpacaSecret: secret });
            alpacaStream.reset();
            setBusy(true);
            setMsg('');
            try {
              setMsg(await testAlpaca());
            } catch (e) {
              setMsg((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          บันทึกและทดสอบ
        </button>
        <button
          className="btn-ghost"
          onClick={() => {
            setKey('');
            setSecret('');
            s.set({ alpacaKey: '', alpacaSecret: '' });
            alpacaStream.reset();
            setMsg('ลบ key แล้ว');
          }}
        >
          ลบ key
        </button>
      </div>
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  );
}

type SheetKey = 'account' | 'push' | 'us' | 'crypto' | 'csv' | 'bitkub' | 'about';

const PUSH_LABEL: Record<PushState, string> = {
  on: 'เปิดอยู่',
  off: 'ปิดอยู่',
  denied: 'ถูกปิดในเครื่อง',
  'signed-out': 'ต้องเข้าสู่ระบบ',
  'needs-install': 'ต้องเพิ่มลงหน้าจอโฮม',
  unsupported: 'ใช้ไม่ได้',
  'not-configured': 'ยังไม่พร้อม',
};

const SHEET_TITLE: Record<SheetKey, string> = {
  account: 'บัญชีและการซิงก์',
  push: 'แจ้งเตือนมือถือ',
  us: 'ราคาหุ้น US แบบเรียลไทม์ (Alpaca)',
  crypto: 'แหล่งข้อมูลคริปโต',
  csv: 'นำเข้า / ส่งออก CSV',
  bitkub: 'เชื่อม Bitkub',
  about: 'เกี่ยวกับแอป',
};

function AccountCard({ onOpen }: { onOpen: () => void }) {
  const user = useAuth((s) => s.user);
  const syncing = useAuth((s) => s.syncing);
  const lastSync = useAuth((s) => s.lastSync);
  const tz = useSettings((s) => s.timezone);
  const name = user?.email ?? '';
  return (
    <button className="mb-5 flex w-full items-center gap-3 rounded-[18px] bg-panel p-4 text-left" onClick={onOpen}>
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-bold ${user ? 'bg-accent text-on-accent' : 'bg-panel2 text-muted'}`}>
        {user ? name.slice(0, 1).toUpperCase() : <Icon name="user" size={22} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{user ? name : 'เข้าสู่ระบบ'}</span>
        <span className="block truncate text-xs text-muted">
          {user ? (syncing ? 'กำลังซิงก์…' : lastSync ? `ซิงก์ล่าสุด ${fmtDateTimeTh(lastSync, tz)}` : 'ยังไม่ได้ซิงก์') : 'ซิงก์พอร์ตข้ามเครื่อง และรับแจ้งเตือนตอนปิดแอป'}
        </span>
      </span>
      <Icon name="next" size={16} className="shrink-0 text-muted" />
    </button>
  );
}

function ColorDot({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="relative flex min-h-10 cursor-pointer items-center gap-2 rounded-full bg-panel2 py-1 pr-3 pl-1 text-sm">
      <span className="relative h-8 w-8 overflow-hidden rounded-full ring-2 ring-line" style={{ background: value }}>
        <input type="color" aria-label={label} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={value} onChange={(e) => onChange(e.target.value)} />
      </span>
      {label}
    </label>
  );
}

export function SettingsPage() {
  const s = useSettings();
  const user = useAuth((x) => x.user);
  const [sheet, setSheet] = useState<SheetKey | null>(null);
  const recovery = useAuth((x) => x.recovery);
  useEffect(() => {
    if (recovery) setSheet('account');
  }, [recovery]);
  const [push, setPush] = useState<PushState | null>(null);
  useEffect(() => {
    void pushState().then(setPush);
  }, [user, sheet]);
  const quietOn = !!(s.quietStart && s.quietEnd);
  const defaultColors = s.upColor === '#2fbf87' && s.downColor === '#f2626f';

  return (
    <Page title="ตั้งค่า">
      <AccountCard onOpen={() => setSheet('account')} />

      {/* computer: groups flow into two columns */}
      <div className="lg:columns-2 lg:gap-8">
        <Group title="การแจ้งเตือน">
          <Row icon="bell" label="แจ้งเตือนมือถือ" value={push ? PUSH_LABEL[push] : '…'} tone={push === 'on' ? 'ok' : push === 'off' || push === 'signed-out' ? 'warn' : undefined} onClick={() => setSheet('push')} />
          <div className="py-1">
            <Toggle
              label="ช่วงห้ามรบกวน"
              hint={quietOn ? `${s.quietStart}–${s.quietEnd} น. ไม่เด้ง แต่ยังเก็บในประวัติ` : 'เช่น ตอนนอน'}
              on={quietOn}
              set={(v) => s.set(v ? { quietStart: '22:00', quietEnd: '07:00' } : { quietStart: '', quietEnd: '' })}
            />
            {quietOn && (
              <div className="grid grid-cols-2 gap-2 pb-3">
                <label className="min-w-0">
                  <span className="label">ตั้งแต่</span>
                  <input type="time" className="field" value={s.quietStart} onChange={(e) => e.target.value && s.set({ quietStart: e.target.value })} />
                </label>
                <label className="min-w-0">
                  <span className="label">ถึง</span>
                  <input type="time" className="field" value={s.quietEnd} onChange={(e) => e.target.value && s.set({ quietEnd: e.target.value })} />
                </label>
              </div>
            )}
          </div>
          <div className="py-1">
            <Toggle label="เสียงตอนเปิดแอปอยู่" on={s.sound} set={(v) => s.set({ sound: v })} />
          </div>
        </Group>

        <Group title="พอร์ต">
          <Field label="แสดงเงินเป็น">
            <div className="w-32">
              <Segmented
                small
                value={s.displayCcy}
                onChange={(v) => s.set({ displayCcy: v })}
                items={[
                  ['USD', '$'],
                  ['THB', '฿ บาท'],
                ]}
              />
            </div>
          </Field>
          <Field label="คิดทุนตอนขาย">
            <div className="w-40">
              <Segmented
                small
                value={s.costMethod}
                onChange={(v) => s.set({ costMethod: v })}
                items={[
                  ['avg', 'เฉลี่ย'],
                  ['fifo', 'FIFO'],
                ]}
              />
            </div>
          </Field>
          <p className="-mt-1 pb-2 text-xs text-muted">
            {s.costMethod === 'fifo'
              ? 'FIFO: ขายหุ้นที่ซื้อก่อนออกก่อน กำไรแต่ละครั้งและทุนที่เหลือคิดจากล็อตจริง (ใช้บ่อยตอนคิดภาษี)'
              : 'เฉลี่ย: ทุนต่อหุ้นเท่ากันทุกหุ้น เหมือนแอปโบรกส่วนใหญ่'}{' '}
            · แจ้งเตือนจากทุนใช้ทุนเฉลี่ยเสมอ
          </p>
          <div className="py-1">
            <Toggle label="ซ่อนตัวเลขเงิน" hint="เช่น ตอนเปิดแอปต่อหน้าคนอื่น" on={s.hideAmounts} set={(v) => s.set({ hideAmounts: v })} />
          </div>
          <div className="py-1">
            <Toggle label="หุ้นที่ถือในหน้าตลาด" on={s.holdingsInWatchlist} set={(v) => s.set({ holdingsInWatchlist: v })} />
          </div>
        </Group>

        <Group title="กราฟและหน้าตา">
          <Field label="ธีม">
            <div className="w-36">
              <Segmented
                small
                value={s.theme}
                onChange={(t) => s.set({ theme: t })}
                items={[
                  ['dark', 'มืด'],
                  ['light', 'สว่าง'],
                ]}
              />
            </div>
          </Field>
          <div className="py-1">
            <Toggle label="จุดซื้อ/ขายบนกราฟ" on={s.showTradeMarkers} set={(v) => s.set({ showTradeMarkers: v })} />
          </div>
          <div className="py-1">
            <Toggle label="หน้าต่าง Fear & Greed บนกราฟ" on={s.showMood} set={(v) => s.set({ showMood: v })} />
          </div>
          <div className="py-1">
            <Toggle label="เส้นราคาทุนบนกราฟ" on={s.showAvgCostLine} set={(v) => s.set({ showAvgCostLine: v })} />
          </div>
          <div className="py-3">
            <div className="mb-2 flex items-center justify-between">
              <span>สีแท่งเทียน</span>
              {!defaultColors && (
                <button className="min-h-8 text-sm font-medium text-accent-ink" onClick={() => s.set({ upColor: '#2fbf87', downColor: '#f2626f' })}>
                  ใช้สีเริ่มต้น
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <ColorDot label="ขึ้น" value={s.upColor} onChange={(v) => s.set({ upColor: v })} />
              <ColorDot label="ลง" value={s.downColor} onChange={(v) => s.set({ downColor: v })} />
            </div>
          </div>
          <Field label="เขตเวลา">
            <select className="field w-auto max-w-[55%] py-1.5 text-sm" value={s.timezone} onChange={(e) => s.set({ timezone: e.target.value })}>
              {TIMEZONES.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </Field>
        </Group>

        <Group title="ข้อมูลราคา" note="ใช้ได้ทันทีทั้งคริปโตและหุ้น US · ใส่ key Alpaca (ฟรี) ถ้าอยากได้ราคาหุ้น US แบบเรียลไทม์">
          <Row icon="market" label="หุ้น US เรียลไทม์ (Alpaca)" value={s.alpacaKey ? 'เรียลไทม์' : 'ไม่ใส่ก็ได้'} tone={s.alpacaKey ? 'ok' : undefined} onClick={() => setSheet('us')} />
          <Row icon="database" label="แหล่งข้อมูลคริปโต" value={s.binanceRest === DEFAULT_BINANCE_REST ? 'ค่าเริ่มต้น' : 'กำหนดเอง'} onClick={() => setSheet('crypto')} />
        </Group>

        <Group title="ข้อมูลของฉัน" note="สำรองรายการซื้อขายเป็นไฟล์ หรือนำเข้าจากแอปโบรกเกอร์">
          <Row icon="download" label="นำเข้า / ส่งออก CSV" onClick={() => setSheet('csv')} />
          <Row icon="wallet" label="เชื่อม Bitkub (ดึงประวัติซื้อขาย)" value={localStorage.getItem('cp-bitkub') ? 'มี key ในเครื่อง' : undefined} onClick={() => setSheet('bitkub')} />
        </Group>

        <Group title="แอป">
          <Row icon="refresh" label="ตรวจหาเวอร์ชันใหม่" value={`อัปเดตล่าสุด ${BUILT}`} onClick={() => void checkForUpdate(true)} />
          <Row icon="info" label="เกี่ยวกับแอป" value={`เวอร์ชัน ${__APP_VERSION__}`} onClick={() => setSheet('about')} />
        </Group>
      </div>

      {sheet && (
        <BottomSheet title={SHEET_TITLE[sheet]} onClose={() => setSheet(null)}>
          {sheet === 'account' && <Account />}
          {sheet === 'push' && <PushControls />}
          {sheet === 'us' && <UsStocks />}
          {sheet === 'csv' && <CsvTools />}
          {sheet === 'bitkub' && <BitkubSync />}
          {sheet === 'crypto' && (
            <div className="space-y-3">
              <p className="text-sm text-muted">เปลี่ยนเฉพาะเมื่อโหลดราคาคริปโตไม่ได้ เช่น เครือข่ายบล็อก ลองใช้ https://api.binance.com และ wss://stream.binance.com:9443/ws</p>
              <label className="block">
                <span className="label">REST URL</span>
                <input className="field" value={s.binanceRest} onChange={(e) => s.set({ binanceRest: e.target.value.trim() })} />
              </label>
              <label className="block">
                <span className="label">WebSocket URL</span>
                <input className="field" value={s.binanceWs} onChange={(e) => s.set({ binanceWs: e.target.value.trim() })} />
              </label>
              <button className="btn-ghost w-full" onClick={() => s.set({ binanceRest: DEFAULT_BINANCE_REST, binanceWs: DEFAULT_BINANCE_WS })}>
                ใช้ค่าเริ่มต้น
              </button>
            </div>
          )}
          {sheet === 'about' && (
            <div className="space-y-3">
              <p className="text-sm">
                <b>ChartPocket</b> เป็นเครื่องมือดูกราฟ ไม่ใช่คำแนะนำการลงทุน ราคาอาจล่าช้าหรือไม่ครบ ควรตรวจกับโบรกเกอร์ก่อนซื้อขายทุกครั้ง
              </p>
              <p className="text-xs text-muted">
                Charts by TradingView Lightweight Charts™ (Apache-2.0). ข้อมูลคริปโต: Binance public API · หุ้น US / หุ้นไทย: Yahoo Finance / Alpaca Market Data · อัตราแลกเปลี่ยน: ECB ผ่าน frankfurter.app
              </p>
              <ScreenInfo />
            </div>
          )}
        </BottomSheet>
      )}
    </Page>
  );
}

/** Screen measurements, for checking layout problems on a phone. */
function ScreenInfo() {
  const [info, setInfo] = useState('');
  useEffect(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    setInfo(
      `จอ ${screen.width}×${screen.height} · หน้าแอป ${innerWidth}×${innerHeight} · ขอบบน ${parseFloat(cs.paddingTop)} ล่าง ${parseFloat(cs.paddingBottom)} · ${standalone ? 'แอปหน้าจอโฮม' : 'เบราว์เซอร์'}`,
    );
    probe.remove();
  }, []);
  return <p className="num text-[11px] text-muted">{info}</p>;
}
