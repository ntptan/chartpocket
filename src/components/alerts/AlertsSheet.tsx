import { useEffect, useMemo, useState } from 'react';
import type { Alert, AlertParams, AlertType, Timeframe } from '../../types';
import { useAlerts } from '../../store/alertStore';
import { useUi, toast } from '../../store/uiStore';
import { useChart } from '../../store/chartStore';
import { useDrawings } from '../../store/drawingStore';
import { usePortfolio } from '../../store/portfolioStore';
import { useSettings } from '../../store/settingsStore';
import { useAuth } from '../../store/authStore';
import { useLast } from '../chart/ChartView';
import { computePortfolio } from '../../lib/portfolio';
import { enablePush, isIos, pushState, type PushState } from '../../lib/push';
import { fmtDateTime, fmtPrice } from '../../lib/format';
import { isUS, shortName } from '../../lib/data/symbols';
import { supabase } from '../../lib/supabase';
import { BottomSheet, Confirm, Tabs } from '../layout/BottomSheet';
import { SymbolPicker } from '../search/SymbolSearch';
import { Icon } from '../common/Icon';

const TYPE_LABEL: Record<AlertType, string> = {
  price: 'Price',
  hline: 'Line touch',
  avg_cost: 'From avg cost',
  day_change: 'Daily % move',
  trailing: 'Trailing stop',
  indicator: 'Indicator',
  portfolio: 'Portfolio P/L',
  market: 'Market open',
};
const SERVER_ONLY: AlertType[] = ['indicator'];

export function describe(a: Alert): string {
  const p = a.params;
  const s = shortName(a.symbol);
  switch (a.type) {
    case 'price':
    case 'hline':
      return `${s} ${p.direction === 'down' ? '≤' : '≥'} ${fmtPrice(p.price)}${a.type === 'hline' ? ' (line)' : ''}`;
    case 'avg_cost':
      return `${s} ${p.pct! > 0 ? '+' : ''}${p.pct}% from avg cost`;
    case 'day_change':
      return `${s} moves ±${p.pct}% today`;
    case 'trailing':
      return `${s} drops ${p.pct}% from high`;
    case 'indicator':
      return p.indicator === 'rsi'
        ? `${s} RSI(${p.period ?? 14}) ${p.below !== undefined ? `< ${p.below}` : `> ${p.above}`} · ${p.tf}`
        : `${s} EMA ${p.fast}/${p.slow} cross · ${p.tf}`;
    case 'portfolio':
      return p.amount !== undefined ? `Portfolio P/L ${p.amount >= 0 ? '≥' : '≤'} $${p.amount}` : `Portfolio P/L ${p.pct}%`;
    case 'market':
      return p.minutesBefore ? `US market opens in ${p.minutesBefore} min` : 'US market opens';
  }
}

interface Draft {
  type: AlertType;
  symbol: string | null;
  params: AlertParams;
  repeat: 'once' | 'every';
  cooldownMin: number;
  marketHoursOnly: boolean;
  expires: string;
  note: string;
  drawingId?: string;
}

function AlertForm({ initial, editId, onDone }: { initial: Draft; editId?: string; onDone: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [picking, setPicking] = useState(false);
  const set = (p: Partial<Draft>) => setD({ ...d, ...p });
  const sp = (p: Partial<AlertParams>) => setD({ ...d, params: { ...d.params, ...p } });
  const num = (v: string) => (v === '' ? undefined : Number(v));
  const needsSymbol = d.type !== 'portfolio' && d.type !== 'market';
  const trades = usePortfolio((s) => s.trades);
  const avg = d.symbol ? computePortfolio(trades).holdings[d.symbol] : undefined;

  const valid = (() => {
    if (needsSymbol && !d.symbol) return false;
    const p = d.params;
    switch (d.type) {
      case 'price':
      case 'hline':
        return !!p.price && p.price > 0;
      case 'avg_cost':
        return p.pct !== undefined && p.pct !== 0 && !!avg?.qty;
      case 'day_change':
      case 'trailing':
        return !!p.pct && p.pct > 0;
      case 'indicator':
        return p.indicator === 'rsi' ? p.below !== undefined || p.above !== undefined : !!p.fast && !!p.slow;
      case 'portfolio':
        return p.amount !== undefined || p.pct !== undefined;
      case 'market':
        return true;
    }
  })();

  const save = () => {
    const st = useAlerts.getState();
    const base = {
      type: d.type,
      symbol: needsSymbol ? d.symbol : null,
      params: d.params,
      repeat: d.type === 'market' ? 'every' : d.repeat,
      cooldownMin: d.type === 'market' ? 600 : d.cooldownMin,
      marketHoursOnly: d.marketHoursOnly,
      expiresAt: d.expires ? Date.parse(d.expires + 'T23:59:59') : undefined,
      note: d.note.trim() || undefined,
      drawingId: d.drawingId,
    } as const;
    if (editId) st.update(editId, { ...base, active: true, lastTriggeredAt: undefined, lastPrice: undefined, peakPrice: undefined });
    else st.add(base);
    toast(editId ? 'Alert updated' : 'Alert created', 'success', 1800);
    onDone();
  };

  if (picking)
    return (
      <SymbolPicker
        onPick={(s) => {
          set({ symbol: s.id });
          setPicking(false);
        }}
      />
    );

  return (
    <div className="space-y-4">
      <div>
        <span className="label">Type</span>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(TYPE_LABEL) as AlertType[])
            .filter((t) => t !== 'hline' || d.type === 'hline')
            .map((t) => (
              <button key={t} className={`chip ${d.type === t ? 'chip-on' : ''}`} onClick={() => set({ type: t, params: defaultsFor(t) })}>
                {TYPE_LABEL[t]}
              </button>
            ))}
        </div>
      </div>

      {needsSymbol && (
        <div>
          <span className="label">Symbol</span>
          <button className="field flex items-center justify-between text-left" onClick={() => setPicking(true)} disabled={d.type === 'hline'}>
            {d.symbol ? shortName(d.symbol) : 'Choose…'} <Icon name="chevron" size={18} className="text-muted" />
          </button>
        </div>
      )}

      {(d.type === 'price' || d.type === 'hline') && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">When price</span>
            <select className="field" value={d.params.direction} onChange={(e) => sp({ direction: e.target.value as 'up' | 'down' })}>
              <option value="up">rises to / above</option>
              <option value="down">falls to / below</option>
            </select>
          </label>
          <label>
            <span className="label">Price</span>
            <input className="field num" inputMode="decimal" value={d.params.price ?? ''} onChange={(e) => sp({ price: num(e.target.value) })} />
          </label>
        </div>
      )}

      {d.type === 'avg_cost' && (
        <div>
          <span className="label">% from your average cost {avg?.qty ? `(${fmtPrice(avg.avgCost)})` : ''}</span>
          <div className="mb-2 flex flex-wrap gap-2">
            {[-15, -10, -5, 10, 20, 50].map((v) => (
              <button key={v} className={`chip ${d.params.pct === v ? 'chip-on' : ''}`} onClick={() => sp({ pct: v })}>
                {v > 0 ? '+' : ''}
                {v}%
              </button>
            ))}
          </div>
          <input className="field num" inputMode="decimal" value={d.params.pct ?? ''} onChange={(e) => sp({ pct: num(e.target.value) })} />
          {!avg?.qty && d.symbol && <p className="mt-1 text-xs text-down">You don't hold {shortName(d.symbol)} — add a trade in Portfolio first.</p>}
          {avg?.qty && d.params.pct ? (
            <p className="mt-1 text-xs text-muted">Triggers at {fmtPrice(avg.avgCost * (1 + d.params.pct / 100))}</p>
          ) : null}
        </div>
      )}

      {(d.type === 'day_change' || d.type === 'trailing') && (
        <label className="block">
          <span className="label">{d.type === 'day_change' ? 'Move today (±%)' : 'Drop from the high since now (%)'}</span>
          <input className="field num" inputMode="decimal" value={d.params.pct ?? ''} onChange={(e) => sp({ pct: num(e.target.value) })} />
        </label>
      )}

      {d.type === 'indicator' && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <button className={`chip ${d.params.indicator === 'rsi' ? 'chip-on' : ''}`} onClick={() => sp({ indicator: 'rsi', fast: undefined, slow: undefined })}>
              RSI level
            </button>
            <button
              className={`chip ${d.params.indicator === 'ema_cross' ? 'chip-on' : ''}`}
              onClick={() => sp({ indicator: 'ema_cross', fast: 50, slow: 200, below: undefined, above: undefined })}
            >
              EMA cross
            </button>
          </div>
          <label className="block">
            <span className="label">Timeframe (checked when each bar closes)</span>
            <select className="field" value={d.params.tf} onChange={(e) => sp({ tf: e.target.value as Timeframe })}>
              {(['15m', '30m', '1h', '4h', '1d'] as Timeframe[]).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          {d.params.indicator === 'rsi' ? (
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="label">Falls below</span>
                <input className="field num" inputMode="decimal" value={d.params.below ?? ''} onChange={(e) => sp({ below: num(e.target.value) })} />
              </label>
              <label>
                <span className="label">Rises above</span>
                <input className="field num" inputMode="decimal" value={d.params.above ?? ''} onChange={(e) => sp({ above: num(e.target.value) })} />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="label">Fast EMA</span>
                <input className="field num" inputMode="decimal" value={d.params.fast ?? ''} onChange={(e) => sp({ fast: num(e.target.value) })} />
              </label>
              <label>
                <span className="label">Slow EMA</span>
                <input className="field num" inputMode="decimal" value={d.params.slow ?? ''} onChange={(e) => sp({ slow: num(e.target.value) })} />
              </label>
            </div>
          )}
          <p className="text-xs text-muted">Indicator alerts run on the server — sign in (Settings) for them to work.</p>
        </div>
      )}

      {d.type === 'portfolio' && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">Total P/L reaches ($)</span>
            <input
              className="field num"
              inputMode="decimal"
              placeholder="-500"
              value={d.params.amount ?? ''}
              onChange={(e) => sp({ amount: num(e.target.value), pct: undefined })}
            />
          </label>
          <label>
            <span className="label">or P/L reaches (%)</span>
            <input
              className="field num"
              inputMode="decimal"
              placeholder="-10"
              value={d.params.pct ?? ''}
              onChange={(e) => sp({ pct: num(e.target.value), amount: undefined })}
            />
          </label>
        </div>
      )}

      {d.type === 'market' && (
        <label className="block">
          <span className="label">Remind me before the US open (minutes)</span>
          <input className="field num" inputMode="decimal" value={d.params.minutesBefore ?? 0} onChange={(e) => sp({ minutesBefore: num(e.target.value) ?? 0 })} />
        </label>
      )}

      {d.type !== 'market' && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">Repeat</span>
            <select className="field" value={d.repeat} onChange={(e) => set({ repeat: e.target.value as 'once' | 'every' })}>
              <option value="once">Once, then turn off</option>
              <option value="every">Every time</option>
            </select>
          </label>
          {d.repeat === 'every' && (
            <label>
              <span className="label">Wait between (min)</span>
              <input className="field num" inputMode="decimal" value={d.cooldownMin} onChange={(e) => set({ cooldownMin: Number(e.target.value) || 0 })} />
            </label>
          )}
        </div>
      )}

      {d.symbol && isUS(d.symbol) && needsSymbol && (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="h-5 w-5" checked={d.marketHoursOnly} onChange={(e) => set({ marketHoursOnly: e.target.checked })} />
          <span className="text-sm">Regular market hours only (skip pre/after-hours)</span>
        </label>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="label">Expires (optional)</span>
          <input type="date" className="field" value={d.expires} onChange={(e) => set({ expires: e.target.value })} />
        </label>
        <label>
          <span className="label">Note</span>
          <input className="field" placeholder="e.g. sell half" value={d.note} onChange={(e) => set({ note: e.target.value })} />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button className="btn-ghost" onClick={onDone}>
          Cancel
        </button>
        <button className="btn-primary" disabled={!valid} onClick={save}>
          {editId ? 'Save' : 'Create alert'}
        </button>
      </div>
    </div>
  );
}

function defaultsFor(t: AlertType): AlertParams {
  const price = useLast.getState().price ?? undefined;
  switch (t) {
    case 'price':
    case 'hline':
      return { direction: 'up', price };
    case 'avg_cost':
      return { pct: -10 };
    case 'day_change':
      return { pct: 5 };
    case 'trailing':
      return { pct: 8 };
    case 'indicator':
      return { indicator: 'rsi', tf: '1h', below: 30, period: 14 };
    case 'portfolio':
      return { amount: -500 };
    case 'market':
      return { minutesBefore: 5 };
  }
}

function draftFrom(a: Alert): Draft {
  return {
    type: a.type,
    symbol: a.symbol,
    params: a.params,
    repeat: a.repeat,
    cooldownMin: a.cooldownMin ?? 30,
    marketHoursOnly: a.marketHoursOnly ?? true,
    expires: a.expiresAt ? new Date(a.expiresAt).toISOString().slice(0, 10) : '',
    note: a.note ?? '',
    drawingId: a.drawingId,
  };
}

function newDraft(p: Partial<Draft>): Draft {
  const type = p.type ?? 'price';
  return {
    type,
    symbol: useChart.getState().symbol,
    params: defaultsFor(type),
    repeat: 'once',
    cooldownMin: 30,
    marketHoursOnly: true,
    expires: '',
    note: '',
    ...p,
  };
}

function PushPrompt() {
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const user = useAuth((s) => s.user);
  useEffect(() => {
    pushState().then(setSt);
  }, [user]);
  if (!st || st === 'on' || st === 'unsupported' || st === 'not-configured') return null;
  const box = 'mb-3 rounded-xl bg-accent/10 p-3 text-sm';
  if (st === 'needs-install')
    return (
      <div className={box}>
        To get alerts when ChartPocket is closed, add it to your Home Screen first: tap <b>Share</b> → <b>Add to Home Screen</b>, then open it from there.
      </div>
    );
  if (st === 'signed-out')
    return (
      <div className={box}>
        Alerts only fire while the app is open.{' '}
        <button className="font-semibold text-accent underline" onClick={() => useUi.getState().open('settings')}>
          Sign in
        </button>{' '}
        to get them when it's closed.
      </div>
    );
  if (st === 'denied') return <div className={box}>Notifications are blocked. Allow them for this app in your {isIos() ? 'iPhone' : 'browser'} settings.</div>;
  return (
    <div className={`${box} flex items-center gap-2`}>
      <span className="flex-1">Get alerts even when the app is closed or the screen is locked.</span>
      <button
        className="btn-primary shrink-0"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await enablePush();
            toast('Notifications on', 'success');
            setSt('on');
          } catch (e) {
            toast((e as Error).message, 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        Turn on
      </button>
    </div>
  );
}

export function AlertsSheet() {
  const close = useUi((s) => s.close);
  const arg = useUi((s) => s.sheetArg);
  const all = useAlerts((s) => s.alerts);
  const events = useAlerts((s) => s.events);
  const tz = useSettings((s) => s.timezone);
  const [tab, setTab] = useState<'active' | 'done' | 'history'>('active');
  const [form, setForm] = useState<{ draft: Draft; id?: string } | null>(null);
  const [del, setDel] = useState<string | null>(null);

  // open the form directly when launched from the chart / a drawing / the portfolio
  useEffect(() => {
    if (!arg) return;
    if (typeof arg.createPrice === 'number') {
      const last = useLast.getState().price ?? 0;
      setForm({ draft: newDraft({ type: 'price', params: { price: +(arg.createPrice as number).toPrecision(8), direction: arg.createPrice >= last ? 'up' : 'down' } }) });
    } else if (typeof arg.createFromDrawing === 'string') {
      const dr = useDrawings.getState().drawings.find((x) => x.id === arg.createFromDrawing);
      const existing = useAlerts.getState().alerts.find((a) => a.drawingId === arg.createFromDrawing && !a.deletedAt);
      if (existing) setForm({ draft: draftFrom(existing), id: existing.id });
      else if (dr) {
        const last = useLast.getState().price ?? 0;
        const price = dr.points[0].price;
        setForm({ draft: newDraft({ type: 'hline', symbol: dr.symbol, drawingId: dr.id, params: { price, direction: price >= last ? 'up' : 'down' } }) });
      }
    } else if (typeof arg.createAvgCost === 'string') {
      setForm({ draft: newDraft({ type: 'avg_cost', symbol: arg.createAvgCost as string, params: { pct: -10 } }) });
    }
  }, [arg]);

  const live = useMemo(() => all.filter((a) => !a.deletedAt), [all]);
  const active = live.filter((a) => a.active);
  const done = live.filter((a) => !a.active);
  const st = useAlerts.getState();

  const list = tab === 'active' ? active : done;

  return (
    <BottomSheet
      title={form ? (form.id ? 'Edit alert' : 'New alert') : 'Alerts'}
      onClose={close}
      tall
      right={
        !form && (
          <button className="tap flex items-center justify-center text-accent" onClick={() => setForm({ draft: newDraft({}) })} aria-label="New alert">
            <Icon name="plus" />
          </button>
        )
      }
    >
      {form ? (
        <AlertForm initial={form.draft} editId={form.id} onDone={() => setForm(null)} />
      ) : (
        <>
          {live.length > 0 && <PushPrompt />}
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              ['active', `Active (${active.length})`],
              ['done', `Triggered / off (${done.length})`],
              ['history', 'History'],
            ]}
          />
          {tab !== 'history' && (
            <>
              {!list.length && (
                <div className="py-8 text-center text-sm text-muted">
                  {tab === 'active' ? (
                    <>
                      No active alerts.
                      <br />
                      Tap + or long-press the chart and tap the 🔔 price.
                    </>
                  ) : (
                    'Nothing here yet.'
                  )}
                </div>
              )}
              <ul>
                {list.map((a) => (
                  <li key={a.id} className="flex items-center gap-1 border-b border-line">
                    <button className="min-h-14 min-w-0 flex-1 py-2 text-left" onClick={() => setForm({ draft: draftFrom(a), id: a.id })}>
                      <span className="block truncate font-medium">{describe(a)}</span>
                      <span className="block truncate text-xs text-muted">
                        {TYPE_LABEL[a.type]} · {a.repeat === 'every' ? `repeats (${a.cooldownMin ?? 30}m)` : 'once'}
                        {a.lastTriggeredAt ? ` · fired ${fmtDateTime(a.lastTriggeredAt, tz)}` : ''}
                        {a.note ? ` · ${a.note}` : ''}
                        {SERVER_ONLY.includes(a.type) && !supabase ? ' · needs sync' : ''}
                      </span>
                    </button>
                    <label className="tap flex items-center justify-center" aria-label="Active">
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        checked={a.active}
                        onChange={(e) => st.update(a.id, { active: e.target.checked, ...(e.target.checked ? { lastTriggeredAt: undefined, lastPrice: undefined } : {}) })}
                      />
                    </label>
                    <button className="tap flex items-center justify-center text-down" onClick={() => setDel(a.id)} aria-label="Delete">
                      <Icon name="trash" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {tab === 'history' && (
            <ul>
              {!events.length && <p className="py-8 text-center text-sm text-muted">No alerts have fired yet.</p>}
              {events.map((e) => (
                <li key={e.id} className="border-b border-line py-2">
                  <div className="text-sm">{e.message}</div>
                  <div className="text-xs text-muted">
                    {fmtDateTime(e.createdAt, tz)} · {e.source === 'server' ? 'push' : 'in app'}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-muted">
            While the app is open alerts fire instantly. When it's closed the server checks every minute, so a very brief spike can be missed.
          </p>
        </>
      )}
      {del && (
        <Confirm
          text="Delete this alert?"
          onNo={() => setDel(null)}
          onYes={() => {
            st.remove(del);
            setDel(null);
          }}
        />
      )}
    </BottomSheet>
  );
}
