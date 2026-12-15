import { useEffect, useMemo, useRef, useState } from 'react';
import type { Trade, TradeType } from '../../types';
import { usePortfolio } from '../../store/portfolioStore';
import { useUi, toast } from '../../store/uiStore';
import { useChart } from '../../store/chartStore';
import { useSettings } from '../../store/settingsStore';
import { computePortfolio, unrealized, yearlySummary, type PHolding } from '../../lib/portfolio';
import { fx } from '../../lib/fx';
import { fmtMoney, fmtPct, fmtPrice, fmtQty, pnlClass } from '../../lib/format';
import { isUS, shortName } from '../../lib/data/symbols';
import { guessMapping, mapRows, parseCsv, tradeKey, tradesToCsv, TRADE_FIELDS, type TradeField } from '../../lib/csv';
import { BottomSheet, Confirm, Tabs } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';
import { TradeForm, type TradeMode } from './TradeForm';

type Tab = 'holdings' | 'history' | 'year' | 'alloc' | 'data';
type FormState = { mode: TradeMode; initial?: Partial<Trade>; editId?: string };

const TYPE_STYLE: Record<TradeType, string> = {
  buy: 'bg-up/15 text-up',
  sell: 'bg-down/15 text-down',
  dividend: 'bg-accent/15 text-accent',
  split: 'bg-purple-500/15 text-purple-400',
  fee: 'bg-panel2 text-muted',
};

function useUsdThb(): number | null {
  const [r, setR] = useState<number | null>(null);
  useEffect(() => {
    fx.latest().then(setR);
  }, []);
  return r;
}

function Summary({ holdings, realized, dividends, thb }: { holdings: PHolding[]; realized: number; dividends: number; thb: number | null }) {
  const quotes = useUi((s) => s.quotes);
  let value = 0;
  let cost = 0;
  let today = 0;
  let missing = 0;
  for (const h of holdings) {
    const q = quotes[h.symbol];
    if (!q) {
      missing++;
      continue;
    }
    value += h.qty * q.price;
    cost += h.totalCost;
    today += h.qty * (q.price - q.ref);
  }
  const unreal = value - cost;
  const total = unreal + realized + dividends;
  return (
    <div className="mb-3 rounded-2xl bg-panel2 p-4">
      <div className="text-xs text-muted">Market value{missing ? ` (${missing} without price)` : ''}</div>
      <div className="num text-2xl font-bold">{fmtMoney(value)}</div>
      {thb && <div className="num text-xs text-muted">≈ {fmtMoney(value * thb, 'THB')}</div>}
      <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <div>
          <div className="text-[11px] text-muted">Today</div>
          <div className={`num font-semibold ${pnlClass(today)}`}>{fmtMoney(today)}</div>
        </div>
        <div>
          <div className="text-[11px] text-muted">Unrealized</div>
          <div className={`num font-semibold ${pnlClass(unreal)}`}>{fmtMoney(unreal)}</div>
          <div className={`num text-[11px] ${pnlClass(unreal)}`}>{cost ? fmtPct((unreal / cost) * 100) : ''}</div>
        </div>
        <div>
          <div className="text-[11px] text-muted">Total P/L</div>
          <div className={`num font-semibold ${pnlClass(total)}`}>{fmtMoney(total)}</div>
          <div className="text-[11px] text-muted">incl. realized + div.</div>
        </div>
      </div>
    </div>
  );
}

function HoldingRow({ h, onOpen }: { h: PHolding; onOpen: () => void }) {
  const q = useUi((s) => s.quotes[h.symbol]);
  const u = q ? unrealized(h, q.price) : null;
  return (
    <button className="flex min-h-16 w-full items-center gap-2 border-b border-line py-2 text-left" onClick={onOpen}>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{shortName(h.symbol)}</div>
        <div className="num text-xs text-muted">
          {fmtQty(h.qty)} @ {fmtPrice(h.avgCost)}
        </div>
      </div>
      <div className="num text-right">
        <div className="font-medium">{u ? fmtMoney(u.value) : '—'}</div>
        <div className={`text-xs ${pnlClass(u?.pnl)}`}>{u ? `${fmtMoney(u.pnl)} (${fmtPct(u.pct)})` : 'no price'}</div>
      </div>
    </button>
  );
}

function TradeRow({ t, onEdit }: { t: Trade; onEdit: () => void }) {
  const amount = t.type === 'dividend' ? (t.qty > 0 ? t.qty * t.price : t.price) : t.qty * t.price;
  return (
    <button className="flex min-h-14 w-full items-center gap-2 border-b border-line py-2 text-left" onClick={onEdit}>
      <span className={`w-16 shrink-0 rounded px-1.5 py-0.5 text-center text-[11px] font-bold uppercase ${TYPE_STYLE[t.type]}`}>{t.type}</span>
      <div className="min-w-0 flex-1">
        <div className="font-medium">
          {shortName(t.symbol)} {t.source === 'opening' && <span className="text-[10px] text-muted">opening</span>}
        </div>
        <div className="truncate text-xs text-muted">
          {t.date}
          {t.time ? ` ${t.time}` : ''}
          {t.account ? ` · ${t.account}` : ''}
          {t.note ? ` · ${t.note}` : ''}
        </div>
      </div>
      <div className="num text-right text-sm">
        {t.type === 'split' ? (
          <span>{t.qty}:1</span>
        ) : t.type === 'fee' ? (
          <span>{fmtMoney(-t.fee)}</span>
        ) : (
          <>
            <div>{t.type === 'dividend' ? fmtMoney(amount) : `${fmtQty(t.qty)} @ ${fmtPrice(t.price)}`}</div>
            {t.type !== 'dividend' && <div className="text-xs text-muted">{fmtMoney(amount)}</div>}
          </>
        )}
      </div>
    </button>
  );
}

function Donut({ items }: { items: { label: string; value: number }[] }) {
  const total = items.reduce((a, b) => a + b.value, 0);
  const colors = ['#3b82f6', '#22c55e', '#eab308', '#a855f7', '#f97316', '#ef4444', '#14b8a6', '#ec4899', '#64748b'];
  let acc = 0;
  const R = 70;
  const C = 2 * Math.PI * R;
  return (
    <div className="flex flex-col items-center gap-4">
      <svg viewBox="0 0 200 200" className="h-48 w-48 -rotate-90">
        {items.map((it, i) => {
          const frac = total ? it.value / total : 0;
          const el = (
            <circle
              key={it.label}
              cx={100}
              cy={100}
              r={R}
              fill="none"
              stroke={colors[i % colors.length]}
              strokeWidth={34}
              strokeDasharray={`${frac * C} ${C}`}
              strokeDashoffset={-acc * C}
            />
          );
          acc += frac;
          return el;
        })}
      </svg>
      <ul className="w-full">
        {items.map((it, i) => (
          <li key={it.label} className="flex min-h-10 items-center gap-2 border-b border-line text-sm">
            <span className="h-3 w-3 rounded-full" style={{ background: colors[i % colors.length] }} />
            <span className="flex-1">{it.label}</span>
            <span className="num text-muted">{fmtMoney(it.value)}</span>
            <span className="num w-14 text-right font-medium">{total ? ((it.value / total) * 100).toFixed(1) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CsvTools() {
  const trades = usePortfolio((s) => s.trades);
  const savedMap = usePortfolio((s) => s.csvMapping);
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Partial<Record<TradeField, number>>>({});
  const [market, setMarket] = useState<'US' | 'BINANCE'>('US');

  const exportCsv = () => {
    const blob = new Blob([tradesToCsv(trades)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chartpocket-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const onFile = async (f: File) => {
    const parsed = parseCsv(await f.text());
    if (parsed.length < 2) return toast('The file has no data rows', 'error');
    setRows(parsed);
    const header = parsed[0];
    const sig = header.join('|');
    const remembered = savedMap[sig] ? (JSON.parse(savedMap[sig]) as Partial<Record<TradeField, number>>) : null;
    setMap(remembered ?? guessMapping(header));
  };

  const mapped = useMemo(() => (rows ? mapRows(rows.slice(1), map, market) : []), [rows, map, market]);
  const existing = useMemo(() => new Set(trades.filter((t) => !t.deletedAt).map(tradeKey)), [trades]);
  const good = mapped.filter((r) => r.trade && !existing.has(tradeKey(r.trade)));
  const dupes = mapped.filter((r) => r.trade && existing.has(tradeKey(r.trade))).length;
  const bad = mapped.filter((r) => r.error);

  const doImport = () => {
    const n = usePortfolio.getState().addMany(good.map((r) => r.trade!));
    usePortfolio.getState().setCsvMapping({ ...savedMap, [rows![0].join('|')]: JSON.stringify(map) });
    toast(`Imported ${n} trades`, 'success');
    setRows(null);
  };

  if (!rows)
    return (
      <div className="space-y-3">
        <button className="btn-ghost w-full" onClick={exportCsv} disabled={!trades.some((t) => !t.deletedAt)}>
          <Icon name="download" /> Export trades (CSV)
        </button>
        <button className="btn-ghost w-full" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" /> Import from CSV
        </button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        <p className="text-xs text-muted">Export regularly as a backup. Import works with any CSV — you choose which column is which, and it remembers your choice.</p>
      </div>
    );

  const header = rows[0];
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="label">Symbols without a prefix are</span>
        <select className="field" value={market} onChange={(e) => setMarket(e.target.value as 'US' | 'BINANCE')}>
          <option value="US">US stocks</option>
          <option value="BINANCE">Crypto (Binance)</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        {TRADE_FIELDS.map((f) => (
          <label key={f}>
            <span className="label">
              {f}
              {['symbol', 'date', 'qty', 'price'].includes(f) ? ' *' : ''}
            </span>
            <select
              className="field"
              value={map[f] ?? ''}
              onChange={(e) => setMap({ ...map, [f]: e.target.value === '' ? undefined : Number(e.target.value) })}
            >
              <option value="">—</option>
              {header.map((h, i) => (
                <option key={i} value={i}>
                  {h || `Column ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="rounded-xl bg-panel2 p-3 text-sm">
        <div>
          <b className="text-up">{good.length}</b> new · <b>{dupes}</b> duplicates skipped · <b className="text-down">{bad.length}</b> with errors
        </div>
        <ul className="mt-2 space-y-1 text-xs">
          {good.slice(0, 5).map((r) => (
            <li key={r.line} className="num">
              {r.trade!.date} {r.trade!.type} {shortName(r.trade!.symbol)} {fmtQty(r.trade!.qty)} @ {fmtPrice(r.trade!.price)}
            </li>
          ))}
          {bad.slice(0, 5).map((r) => (
            <li key={r.line} className="text-down">
              Line {r.line}: {r.error}
            </li>
          ))}
        </ul>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-ghost" onClick={() => setRows(null)}>
          Cancel
        </button>
        <button className="btn-primary" disabled={!good.length} onClick={doImport}>
          Import {good.length}
        </button>
      </div>
    </div>
  );
}

function Detail({ symbol, onBack, onForm }: { symbol: string; onBack: () => void; onForm: (f: FormState) => void }) {
  const trades = usePortfolio((s) => s.trades);
  const q = useUi((s) => s.quotes[symbol]);
  const res = useMemo(() => computePortfolio(trades), [trades]);
  const h = res.holdings[symbol];
  const own = trades.filter((t) => t.symbol === symbol && !t.deletedAt).sort((a, b) => (a.date < b.date ? 1 : -1));
  const u = h && q ? unrealized(h, q.price) : null;
  return (
    <div>
      <button className="mb-2 flex min-h-11 items-center gap-1 text-sm text-accent" onClick={onBack}>
        ← All holdings
      </button>
      <div className="mb-3 grid grid-cols-2 gap-3 rounded-2xl bg-panel2 p-4 text-sm">
        <Stat label="Shares" value={fmtQty(h?.qty ?? 0)} />
        <Stat label="Avg cost" value={fmtPrice(h?.avgCost)} />
        <Stat label="Last price" value={fmtPrice(q?.price)} />
        <Stat label="Market value" value={u ? fmtMoney(u.value) : '—'} />
        <Stat label="Unrealized" value={u ? `${fmtMoney(u.pnl)} (${fmtPct(u.pct)})` : '—'} cls={pnlClass(u?.pnl)} />
        <Stat label="Realized" value={fmtMoney(h?.realizedPnl ?? 0)} cls={pnlClass(h?.realizedPnl)} />
        <Stat label="Dividends (net)" value={fmtMoney((h?.dividends ?? 0) - (h?.dividendTax ?? 0))} />
        <Stat label="Fees" value={fmtMoney(h?.fees ?? 0)} />
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2">
        <button className="btn-primary" onClick={() => onForm({ mode: 'trade', initial: { symbol, type: 'buy' } })}>
          Buy
        </button>
        <button className="btn-ghost" disabled={!h?.qty} onClick={() => onForm({ mode: 'trade', initial: { symbol, type: 'sell', qty: h?.qty } })}>
          Sell
        </button>
        <button
          className="btn-ghost"
          onClick={() => {
            useChart.getState().setSymbol(symbol);
            useUi.getState().close();
          }}
        >
          <Icon name="chart" size={18} /> Chart
        </button>
        <button className="btn-ghost" disabled={!h?.qty} onClick={() => useUi.getState().open('alerts', { createAvgCost: symbol })}>
          <Icon name="bell" size={18} /> Stop / target
        </button>
      </div>
      <h3 className="label">Transactions</h3>
      {own.map((t) => (
        <TradeRow key={t.id} t={t} onEdit={() => onForm({ mode: 'trade', initial: t, editId: t.id })} />
      ))}
    </div>
  );
}

function Stat({ label, value, cls = '' }: { label: string; value: string; cls?: string }) {
  return (
    <div>
      <div className="text-[11px] text-muted">{label}</div>
      <div className={`num font-semibold ${cls}`}>{value}</div>
    </div>
  );
}

export function PortfolioSheet() {
  const close = useUi((s) => s.close);
  const arg = useUi((s) => s.sheetArg);
  const trades = usePortfolio((s) => s.trades);
  const quotes = useUi((s) => s.quotes);
  const showAvg = useSettings((s) => s.showAvgCostLine);
  const showMarkers = useSettings((s) => s.showTradeMarkers);
  const [tab, setTab] = useState<Tab>('holdings');
  const [form, setForm] = useState<FormState | null>((arg?.form as FormState) ?? null);
  const [detail, setDetail] = useState<string | null>(null);
  const [filter, setFilter] = useState({ symbol: '', type: '', account: '', from: '', to: '' });
  const [del, setDel] = useState<string | null>(null);
  const thb = useUsdThb();

  const res = useMemo(() => computePortfolio(trades), [trades]);
  const holdings = Object.values(res.holdings)
    .filter((h) => h.qty > 1e-9)
    .sort((a, b) => (quotes[b.symbol]?.price ?? 0) * b.qty - (quotes[a.symbol]?.price ?? 0) * a.qty);
  const realized = Object.values(res.holdings).reduce((a, h) => a + h.realizedPnl, 0);
  const dividends = Object.values(res.holdings).reduce((a, h) => a + h.dividends - h.dividendTax, 0);
  const live = trades.filter((t) => !t.deletedAt);
  const accounts = [...new Set(live.map((t) => t.account).filter(Boolean))] as string[];
  const symbols = [...new Set(live.map((t) => t.symbol))];
  const history = live
    .filter(
      (t) =>
        (!filter.symbol || t.symbol === filter.symbol) &&
        (!filter.type || t.type === filter.type) &&
        (!filter.account || t.account === filter.account) &&
        (!filter.from || t.date >= filter.from) &&
        (!filter.to || t.date <= filter.to),
    )
    .sort((a, b) => (a.date + (a.time ?? '') < b.date + (b.time ?? '') ? 1 : -1));
  const years = yearlySummary(res);

  if (form)
    return (
      <BottomSheet title={form.editId ? 'Edit trade' : form.mode === 'opening' ? 'Add a holding' : 'New trade'} onClose={close} tall
        right={
          form.editId && (
            <button className="tap flex items-center justify-center text-down" onClick={() => setDel(form.editId!)} aria-label="Delete trade">
              <Icon name="trash" />
            </button>
          )
        }
      >
        <TradeForm mode={form.mode} initial={form.initial} editId={form.editId} onDone={() => setForm(null)} />
        {del && (
          <Confirm
            text="Delete this trade? Your holdings will be recalculated."
            onNo={() => setDel(null)}
            onYes={() => {
              const id = del;
              usePortfolio.getState().remove(id);
              setDel(null);
              setForm(null);
              toast('Trade deleted', 'info', 5000);
            }}
          />
        )}
      </BottomSheet>
    );

  return (
    <BottomSheet title="Portfolio" onClose={close} tall>
      {detail ? (
        <Detail symbol={detail} onBack={() => setDetail(null)} onForm={setForm} />
      ) : (
        <>
          <Summary holdings={holdings} realized={realized} dividends={dividends} thb={thb} />
          <div className="mb-3 grid grid-cols-3 gap-2">
            <button className="btn-ghost px-2 text-sm" onClick={() => setForm({ mode: 'opening', initial: { type: 'buy' } })}>
              + Holding
            </button>
            <button className="btn-primary px-2 text-sm" onClick={() => setForm({ mode: 'trade', initial: { type: 'buy' } })}>
              Buy
            </button>
            <button className="btn-ghost px-2 text-sm" onClick={() => setForm({ mode: 'trade', initial: { type: 'sell' } })}>
              Sell
            </button>
          </div>
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              ['holdings', `Holdings (${holdings.length})`],
              ['history', 'History'],
              ['year', 'By year'],
              ['alloc', 'Allocation'],
              ['data', 'CSV'],
            ]}
          />
          {res.errors.length > 0 && (
            <div className="mb-3 rounded-xl bg-down/10 p-3 text-xs text-down">
              {res.errors.length} trade(s) were skipped: {res.errors[0].message}. Check the History tab.
            </div>
          )}
          {tab === 'holdings' && (
            <>
              {!holdings.length && (
                <p className="py-8 text-center text-sm text-muted">
                  No holdings yet.
                  <br />
                  Tap <b>+ Holding</b> to add what you own today.
                </p>
              )}
              {holdings.map((h) => (
                <HoldingRow key={h.symbol} h={h} onOpen={() => setDetail(h.symbol)} />
              ))}
              <div className="mt-4 space-y-1">
                <Toggle label="Show buy/sell markers on chart" on={showMarkers} set={(v) => useSettings.getState().set({ showTradeMarkers: v })} />
                <Toggle label="Show average-cost line on chart" on={showAvg} set={(v) => useSettings.getState().set({ showAvgCostLine: v })} />
              </div>
            </>
          )}
          {tab === 'history' && (
            <>
              <div className="mb-3 grid grid-cols-2 gap-2">
                <select className="field" value={filter.symbol} onChange={(e) => setFilter({ ...filter, symbol: e.target.value })}>
                  <option value="">All symbols</option>
                  {symbols.map((s) => (
                    <option key={s} value={s}>
                      {shortName(s)}
                    </option>
                  ))}
                </select>
                <select className="field" value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value })}>
                  <option value="">All types</option>
                  {['buy', 'sell', 'dividend', 'split', 'fee'].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
                <input type="date" className="field" value={filter.from} onChange={(e) => setFilter({ ...filter, from: e.target.value })} aria-label="From" />
                <input type="date" className="field" value={filter.to} onChange={(e) => setFilter({ ...filter, to: e.target.value })} aria-label="To" />
                {accounts.length > 0 && (
                  <select className="field col-span-2" value={filter.account} onChange={(e) => setFilter({ ...filter, account: e.target.value })}>
                    <option value="">All accounts</option>
                    {accounts.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                )}
              </div>
              {!history.length && <p className="py-6 text-center text-sm text-muted">No trades match.</p>}
              {history.map((t) => (
                <TradeRow key={t.id} t={t} onEdit={() => setForm({ mode: 'trade', initial: t, editId: t.id })} />
              ))}
              <RecentlyDeleted />
            </>
          )}
          {tab === 'year' && (
            <>
              {!years.length && <p className="py-6 text-center text-sm text-muted">Nothing realized yet.</p>}
              {years.map((y) => (
                <div key={y.year} className="mb-2 rounded-xl bg-panel2 p-3 text-sm">
                  <div className="mb-2 font-semibold">{y.year}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <Stat label="Realized P/L" value={fmtMoney(y.realizedPnl)} cls={pnlClass(y.realizedPnl)} />
                    <Stat label="Realized (THB)" value={y.realizedPnlThb == null ? 'needs FX rates' : fmtMoney(y.realizedPnlThb, 'THB')} />
                    <Stat label="Dividends (gross)" value={fmtMoney(y.dividends)} />
                    <Stat label="Tax withheld" value={fmtMoney(y.dividendTax)} />
                  </div>
                </div>
              ))}
              <p className="mt-3 text-xs text-muted">
                For your own records only — not tax advice. Thai residents may owe tax on foreign income brought into Thailand; check with a tax professional.
              </p>
            </>
          )}
          {tab === 'alloc' &&
            (holdings.length ? (
              <Donut
                items={holdings
                  .map((h) => ({ label: shortName(h.symbol) + (isUS(h.symbol) ? '' : ' (crypto)'), value: h.qty * (quotes[h.symbol]?.price ?? h.avgCost) }))
                  .sort((a, b) => b.value - a.value)}
              />
            ) : (
              <p className="py-6 text-center text-sm text-muted">No holdings.</p>
            ))}
          {tab === 'data' && <CsvTools />}
        </>
      )}
    </BottomSheet>
  );
}

function RecentlyDeleted() {
  const trades = usePortfolio((s) => s.trades);
  const deleted = useMemo(() => trades.filter((t) => t.deletedAt).sort((a, b) => b.deletedAt! - a.deletedAt!).slice(0, 10), [trades]);
  if (!deleted.length) return null;
  return (
    <details className="mt-4">
      <summary className="min-h-10 cursor-pointer text-sm text-muted">Recently deleted ({deleted.length})</summary>
      {deleted.map((t) => (
        <div key={t.id} className="flex items-center border-b border-line text-sm">
          <span className="flex-1 py-2 text-muted">
            {t.date} {t.type} {shortName(t.symbol)} {fmtQty(t.qty)}
          </span>
          <button className="tap px-3 text-accent" onClick={() => usePortfolio.getState().restore(t.id)}>
            Restore
          </button>
        </div>
      ))}
    </details>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input type="checkbox" className="h-5 w-5" checked={on} onChange={(e) => set(e.target.checked)} />
      <span className="text-sm">{label}</span>
    </label>
  );
}
