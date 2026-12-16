import { useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_BINANCE_REST, DEFAULT_BINANCE_WS, useSettings } from '../../store/settingsStore';
import { toast } from '../../store/uiStore';
import { signInWithEmail, signInWithGoogle, signOut, useAuth } from '../../store/authStore';
import { supabase } from '../../lib/supabase';
import { pullAll } from '../../lib/sync';
import { alpacaStream, testAlpaca } from '../../lib/data/alpaca';
import { disablePush, enablePush, isIos, pushState, testPush, type PushState } from '../../lib/push';
import { fmtDateTimeTh } from '../../lib/format';
import { Segmented, Switch } from '../layout/BottomSheet';
import { Page } from '../layout/Page';
import { Icon } from '../common/Icon';

const TIMEZONES = ['Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Hong_Kong', 'Europe/London', 'America/New_York', 'UTC'];

/** A settings group: icon + title, then its controls on one panel. Tap the title to fold it. */
function Section({ title, icon, desc, children, open = true }: { title: string; icon: string; desc?: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="group mb-3 rounded-[20px] bg-panel" open={open}>
      <summary className="flex min-h-[60px] cursor-pointer list-none items-center gap-3 px-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-panel2">
          <Icon name={icon} size={19} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{title}</span>
          {desc && <span className="block truncate text-xs text-muted">{desc}</span>}
        </span>
        <Icon name="chevron" size={18} className="text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-line px-4 pt-3 pb-4">{children}</div>
    </details>
  );
}

const Toggle = Switch;

function Account() {
  const user = useAuth((s) => s.user);
  const syncing = useAuth((s) => s.syncing);
  const lastSync = useAuth((s) => s.lastSync);
  const tz = useSettings((s) => s.timezone);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!supabase)
    return <p className="text-sm text-muted">เวอร์ชันนี้ยังไม่ได้ตั้งค่าการซิงก์ ข้อมูลจะอยู่ในเครื่องนี้เท่านั้น — ส่งออก CSV ในหน้าพอร์ตเพื่อสำรองข้อมูล</p>;

  if (user)
    return (
      <>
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
      </>
    );

  return (
    <>
      <p className="text-sm text-muted">เข้าสู่ระบบเพื่อซิงก์รายการติดตาม เส้นที่วาด การเตือน และพอร์ตข้ามเครื่อง และรับแจ้งเตือนแม้ปิดแอป</p>
      {sent ? (
        <p className="text-sm text-up">ส่งลิงก์ไปที่อีเมลแล้ว — เปิดลิงก์บนเครื่องนี้เพื่อเข้าสู่ระบบ</p>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await signInWithEmail(email.trim());
              setSent(true);
            } catch (err) {
              toast((err as Error).message, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          <input className="field" type="email" required placeholder="อีเมลของคุณ" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn-primary shrink-0" disabled={busy}>
            ส่งลิงก์
          </button>
        </form>
      )}
      <button className="btn-ghost w-full" onClick={() => signInWithGoogle().catch((e) => toast((e as Error).message, 'error'))}>
        เข้าสู่ระบบด้วย Google
      </button>
    </>
  );
}

function Notifications() {
  const user = useAuth((s) => s.user);
  const quietStart = useSettings((s) => s.quietStart);
  const quietEnd = useSettings((s) => s.quietEnd);
  const sound = useSettings((s) => s.sound);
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
    <>
      {st === 'needs-install' && (
        <p className="text-sm">
          บน iPhone ต้องเพิ่มแอปไว้ที่หน้าจอโฮมก่อน (iOS 16.4 ขึ้นไป): กด <b>แชร์</b> → <b>เพิ่มไปยังหน้าจอโฮม</b> แล้วเปิดจากไอคอน
        </p>
      )}
      {st === 'unsupported' && <p className="text-sm text-muted">เบราว์เซอร์นี้รับการแจ้งเตือนไม่ได้</p>}
      {st === 'not-configured' && <p className="text-sm text-muted">เวอร์ชันนี้ยังไม่ได้ตั้งค่าการแจ้งเตือน</p>}
      {st === 'signed-out' && <p className="text-sm text-muted">เข้าสู่ระบบ (ด้านบน) เพื่อรับแจ้งเตือนตอนปิดแอป</p>}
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
                ทดสอบ
              </button>
              <button className="btn-ghost" disabled={busy} onClick={() => run(disablePush, 'ปิดการแจ้งเตือนในเครื่องนี้แล้ว')}>
                ปิด
              </button>
            </>
          )}
        </div>
      )}
      <div>
        <Toggle
          label="ช่วงห้ามรบกวน"
          hint={quietStart && quietEnd ? `${quietStart}–${quietEnd} น. ไม่เด้งแจ้งเตือน แต่ยังเก็บในประวัติ` : 'เช่น ตอนนอน ไม่ให้เด้งแจ้งเตือน'}
          on={!!(quietStart && quietEnd)}
          set={(v) => useSettings.getState().set(v ? { quietStart: '22:00', quietEnd: '07:00' } : { quietStart: '', quietEnd: '' })}
        />
        {quietStart && quietEnd && (
          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="min-w-0">
              <span className="label">ตั้งแต่</span>
              <input type="time" className="field" value={quietStart} onChange={(e) => e.target.value && useSettings.getState().set({ quietStart: e.target.value })} />
            </label>
            <label className="min-w-0">
              <span className="label">ถึง</span>
              <input type="time" className="field" value={quietEnd} onChange={(e) => e.target.value && useSettings.getState().set({ quietEnd: e.target.value })} />
            </label>
          </div>
        )}
      </div>
      <Toggle label="เสียงเตือนในแอป" on={sound} set={(v) => useSettings.getState().set({ sound: v })} />
    </>
  );
}

function UsStocks() {
  const s = useSettings();
  const [key, setKey] = useState(s.alpacaKey);
  const [secret, setSecret] = useState(s.alpacaSecret);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <p className="text-sm text-muted">
        ราคาหุ้น US มาจาก Alpaca (ฟรี) — สมัครบัญชี <b>Paper Trading</b> ที่ alpaca.markets แล้วสร้าง API key มาใส่ที่นี่ key จะเก็บไว้ในเครื่องนี้เท่านั้น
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
    </>
  );
}

export function SettingsPage() {
  const s = useSettings();
  const user = useAuth((x) => x.user);
  return (
    <Page title="ตั้งค่า">
      <Section title="บัญชีและการซิงก์" icon="user" desc={user ? user.email ?? 'เข้าสู่ระบบแล้ว' : 'ยังไม่ได้เข้าสู่ระบบ'} open={!user}>
        <Account />
      </Section>
      <Section title="การแจ้งเตือน" icon="bell" desc="แจ้งเตือนมือถือ ช่วงห้ามรบกวน เสียง" open={false}>
        <Notifications />
      </Section>
      <Section title="หุ้น US" icon="market" desc={s.alpacaKey ? 'ใส่ Alpaca key แล้ว' : 'ต้องใส่ Alpaca key เพื่อดูหุ้น US'} open={false}>
        <UsStocks />
      </Section>
      <Section title="หน้าตา" icon="palette" desc="ธีม เขตเวลา สีแท่งเทียน" open={false}>
        <div>
          <span className="label">ธีม</span>
          <Segmented
            value={s.theme}
            onChange={(t) => s.set({ theme: t })}
            items={[
              ['dark', 'มืด'],
              ['light', 'สว่าง'],
            ]}
          />
        </div>
        <label className="block">
          <span className="label">เขตเวลา</span>
          <select className="field" value={s.timezone} onChange={(e) => s.set({ timezone: e.target.value })}>
            {TIMEZONES.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-panel2 px-3">
            <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full ring-2 ring-line" style={{ background: s.upColor }}>
              <input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={s.upColor} onChange={(e) => s.set({ upColor: e.target.value })} />
            </span>
            <span className="text-sm">แท่งขึ้น</span>
          </label>
          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-panel2 px-3">
            <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full ring-2 ring-line" style={{ background: s.downColor }}>
              <input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={s.downColor} onChange={(e) => s.set({ downColor: e.target.value })} />
            </span>
            <span className="text-sm">แท่งลง</span>
          </label>
        </div>
        <button className="min-h-9 text-sm font-medium text-accent-ink" onClick={() => s.set({ upColor: '#2fbf87', downColor: '#f2626f' })}>
          ใช้สีเริ่มต้น
        </button>
        <Toggle label="แสดงหุ้นที่ถือในหน้าตลาด" on={s.holdingsInWatchlist} set={(v) => s.set({ holdingsInWatchlist: v })} />
      </Section>
      <Section title="แหล่งข้อมูลคริปโต" icon="database" desc="ขั้นสูง — เปลี่ยนเมื่อโหลดราคาคริปโตไม่ได้" open={false}>
        <p className="text-xs text-muted">ถ้าเครือข่ายบล็อก Binance ลองใช้ https://api.binance.com และ wss://stream.binance.com:9443/ws</p>
        <label className="block">
          <span className="label">REST URL</span>
          <input className="field" value={s.binanceRest} onChange={(e) => s.set({ binanceRest: e.target.value.trim() })} />
        </label>
        <label className="block">
          <span className="label">WebSocket URL</span>
          <input className="field" value={s.binanceWs} onChange={(e) => s.set({ binanceWs: e.target.value.trim() })} />
        </label>
        <button className="min-h-9 text-sm font-medium text-accent-ink" onClick={() => s.set({ binanceRest: DEFAULT_BINANCE_REST, binanceWs: DEFAULT_BINANCE_WS })}>
          ใช้ค่าเริ่มต้น
        </button>
      </Section>
      <Section title="เกี่ยวกับแอป" icon="info" desc={`เวอร์ชัน ${__APP_VERSION__}`} open={false}>
        <p className="text-sm">
          <b>ChartPocket</b> เป็นเครื่องมือดูกราฟ ไม่ใช่คำแนะนำการลงทุน ราคาอาจล่าช้าหรือไม่ครบ ควรตรวจกับโบรกเกอร์ก่อนซื้อขายทุกครั้ง
        </p>
        <p className="text-xs text-muted">
          Charts by TradingView Lightweight Charts™ (Apache-2.0). ข้อมูลคริปโต: Binance public API · หุ้น US: Alpaca Market Data · อัตราแลกเปลี่ยน: ECB ผ่าน frankfurter.app
        </p>
        <ScreenInfo />
      </Section>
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
