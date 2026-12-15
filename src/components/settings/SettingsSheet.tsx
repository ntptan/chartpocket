import { useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_BINANCE_REST, DEFAULT_BINANCE_WS, useSettings } from '../../store/settingsStore';
import { useUi, toast } from '../../store/uiStore';
import { signInWithEmail, signInWithGoogle, signOut, useAuth } from '../../store/authStore';
import { supabase } from '../../lib/supabase';
import { pullAll } from '../../lib/sync';
import { alpacaStream, testAlpaca } from '../../lib/data/alpaca';
import { disablePush, enablePush, isIos, pushState, testPush, type PushState } from '../../lib/push';
import { fmtDateTime } from '../../lib/format';
import { BottomSheet } from '../layout/BottomSheet';

const TIMEZONES = ['Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Hong_Kong', 'Europe/London', 'America/New_York', 'UTC'];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <div className="space-y-3 rounded-2xl bg-panel2 p-3">{children}</div>
    </section>
  );
}

function Toggle({ label, on, set, hint }: { label: string; on: boolean; set: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input type="checkbox" className="h-5 w-5" checked={on} onChange={(e) => set(e.target.checked)} />
      <span className="flex-1 text-sm">
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

function Account() {
  const user = useAuth((s) => s.user);
  const syncing = useAuth((s) => s.syncing);
  const lastSync = useAuth((s) => s.lastSync);
  const tz = useSettings((s) => s.timezone);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!supabase)
    return <p className="text-sm text-muted">Sync isn't set up in this build, so your data stays on this device. Export your trades as CSV to back them up.</p>;

  if (user)
    return (
      <>
        <p className="text-sm">
          Signed in as <b>{user.email}</b>
        </p>
        <p className="text-xs text-muted">{syncing ? 'Syncing…' : lastSync ? `Last synced ${fmtDateTime(lastSync, tz)}` : 'Not synced yet'}</p>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" disabled={syncing} onClick={() => pullAll()}>
            Sync now
          </button>
          <button className="btn-ghost" onClick={() => signOut()}>
            Sign out
          </button>
        </div>
      </>
    );

  return (
    <>
      <p className="text-sm text-muted">Sign in to sync your watchlist, drawings, alerts and trades across devices, and to get alerts when the app is closed.</p>
      {sent ? (
        <p className="text-sm text-up">Check your email for the sign-in link, then open it on this device.</p>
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
          <input className="field" type="email" required placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn-primary shrink-0" disabled={busy}>
            Send link
          </button>
        </form>
      )}
      <button className="btn-ghost w-full" onClick={() => signInWithGoogle().catch((e) => toast((e as Error).message, 'error'))}>
        Continue with Google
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
          On iPhone, push alerts need the app on your Home Screen (iOS 16.4+). Tap <b>Share</b> → <b>Add to Home Screen</b>, then open ChartPocket from the icon.
        </p>
      )}
      {st === 'unsupported' && <p className="text-sm text-muted">This browser can't receive push notifications.</p>}
      {st === 'not-configured' && <p className="text-sm text-muted">Push isn't set up in this build.</p>}
      {st === 'signed-out' && <p className="text-sm text-muted">Sign in above to get alerts when the app is closed.</p>}
      {st === 'denied' && <p className="text-sm text-down">Notifications are blocked — allow them in your {isIos() ? 'iPhone' : 'browser'} settings.</p>}
      {(st === 'off' || st === 'on') && (
        <div className="grid grid-cols-2 gap-2">
          {st === 'off' ? (
            <button className="btn-primary col-span-2" disabled={busy} onClick={() => run(enablePush, 'Notifications on')}>
              Turn on push alerts
            </button>
          ) : (
            <>
              <button className="btn-ghost" disabled={busy} onClick={() => run(testPush, 'Test sent — check your notifications')}>
                Send test
              </button>
              <button className="btn-ghost" disabled={busy} onClick={() => run(disablePush, 'Notifications off on this device')}>
                Turn off
              </button>
            </>
          )}
        </div>
      )}
      <div>
        <span className="label">Quiet hours — no push, still saved in history</span>
        <div className="grid grid-cols-2 gap-2">
          <input type="time" className="field" value={quietStart} onChange={(e) => useSettings.getState().set({ quietStart: e.target.value })} aria-label="Quiet from" />
          <input type="time" className="field" value={quietEnd} onChange={(e) => useSettings.getState().set({ quietEnd: e.target.value })} aria-label="Quiet until" />
        </div>
      </div>
      <Toggle label="Sound for in-app alerts" on={sound} set={(v) => useSettings.getState().set({ sound: v })} />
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
        US stock prices come from Alpaca's free market-data plan. Create a free <b>paper trading</b> account at alpaca.markets, then generate an API key. Your key stays on
        this device only.
      </p>
      <label className="block">
        <span className="label">API key ID</span>
        <input className="field" value={key} autoComplete="off" spellCheck={false} onChange={(e) => setKey(e.target.value.trim())} />
      </label>
      <label className="block">
        <span className="label">Secret key</span>
        <input className="field" type="password" value={secret} autoComplete="off" onChange={(e) => setSecret(e.target.value.trim())} />
      </label>
      <label className="block">
        <span className="label">Feed</span>
        <select className="field" value={s.alpacaFeed} onChange={(e) => s.set({ alpacaFeed: e.target.value as 'iex' | 'sip' })}>
          <option value="iex">IEX (free, real-time, partial volume)</option>
          <option value="sip">SIP (all exchanges — paid plan)</option>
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
          Save & test
        </button>
        <button
          className="btn-ghost"
          onClick={() => {
            setKey('');
            setSecret('');
            s.set({ alpacaKey: '', alpacaSecret: '' });
            alpacaStream.reset();
            setMsg('Key removed');
          }}
        >
          Remove
        </button>
      </div>
      {msg && <p className="text-sm">{msg}</p>}
    </>
  );
}

export function SettingsSheet() {
  const close = useUi((s) => s.close);
  const s = useSettings();
  return (
    <BottomSheet title="Settings" onClose={close} tall>
      <Section title="Account & sync">
        <Account />
      </Section>
      <Section title="Alerts & notifications">
        <Notifications />
      </Section>
      <Section title="US stocks">
        <UsStocks />
      </Section>
      <Section title="Display">
        <div className="grid grid-cols-2 gap-2">
          {(['dark', 'light'] as const).map((t) => (
            <button key={t} className={`btn-ghost ${s.theme === t ? 'ring-2 ring-accent' : ''}`} onClick={() => s.set({ theme: t })}>
              {t === 'dark' ? 'Dark' : 'Light'}
            </button>
          ))}
        </div>
        <label className="block">
          <span className="label">Time zone</span>
          <select className="field" value={s.timezone} onChange={(e) => s.set({ timezone: e.target.value })}>
            {TIMEZONES.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex min-h-11 items-center gap-2">
            <input type="color" className="h-9 w-12 rounded" value={s.upColor} onChange={(e) => s.set({ upColor: e.target.value })} />
            <span className="text-sm">Up candles</span>
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="color" className="h-9 w-12 rounded" value={s.downColor} onChange={(e) => s.set({ downColor: e.target.value })} />
            <span className="text-sm">Down candles</span>
          </label>
        </div>
        <button className="text-sm text-accent" onClick={() => s.set({ upColor: '#22c55e', downColor: '#ef4444' })}>
          Reset colors
        </button>
        <Toggle label="Show holdings in watchlist" on={s.holdingsInWatchlist} set={(v) => s.set({ holdingsInWatchlist: v })} />
      </Section>
      <Section title="Crypto data source">
        <p className="text-xs text-muted">If Binance is blocked on your network, try https://api.binance.com and wss://stream.binance.com:9443/ws</p>
        <label className="block">
          <span className="label">REST base URL</span>
          <input className="field" value={s.binanceRest} onChange={(e) => s.set({ binanceRest: e.target.value.trim() })} />
        </label>
        <label className="block">
          <span className="label">WebSocket base URL</span>
          <input className="field" value={s.binanceWs} onChange={(e) => s.set({ binanceWs: e.target.value.trim() })} />
        </label>
        <button className="text-sm text-accent" onClick={() => s.set({ binanceRest: DEFAULT_BINANCE_REST, binanceWs: DEFAULT_BINANCE_WS })}>
          Reset to defaults
        </button>
      </Section>
      <Section title="About">
        <p className="text-sm">
          <b>ChartPocket</b> is a charting tool, not investment advice. Prices can be delayed or incomplete — always confirm with your broker before trading.
        </p>
        <p className="text-xs text-muted">
          Charts by TradingView Lightweight Charts™ (Apache-2.0). Crypto data: Binance public API. US stocks: Alpaca Market Data. FX: European Central Bank via
          frankfurter.app.
        </p>
        <p className="text-xs text-muted">Version {__APP_VERSION__}</p>
      </Section>
    </BottomSheet>
  );
}
