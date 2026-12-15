import { useEffect, useState } from 'react';
import type { Trade, TradeType } from '../../types';
import { usePortfolio } from '../../store/portfolioStore';
import { useSettings } from '../../store/settingsStore';
import { useUi, toast } from '../../store/uiStore';
import { qtyHeldAt } from '../../lib/portfolio';
import { providerFor } from '../../lib/data/providers';
import { isUS, shortName } from '../../lib/data/symbols';
import { fx } from '../../lib/fx';
import { zonedToUtc } from '../../lib/time';
import { fmtQty, todayIso } from '../../lib/format';
import { SymbolPicker } from '../search/SymbolSearch';
import { Icon } from '../common/Icon';

export type TradeMode = 'trade' | 'opening';

const TYPES: [TradeType, string][] = [
  ['buy', 'Buy'],
  ['sell', 'Sell'],
  ['dividend', 'Dividend'],
  ['split', 'Split'],
  ['fee', 'Fee'],
];

interface Props {
  mode: TradeMode;
  initial?: Partial<Trade>;
  editId?: string;
  onDone: () => void;
}

const str = (n: number | undefined) => (n === undefined || n === null ? '' : String(n));

export function TradeForm({ mode, initial, editId, onDone }: Props) {
  const tz = useSettings((s) => s.timezone);
  const trades = usePortfolio((s) => s.trades);
  const [symbol, setSymbol] = useState(initial?.symbol ?? '');
  const [type, setType] = useState<TradeType>(initial?.type ?? 'buy');
  const [date, setDate] = useState(initial?.date ?? todayIso(tz));
  const [time, setTime] = useState(initial?.time ?? '');
  const [qty, setQty] = useState(str(initial?.qty));
  const [price, setPrice] = useState(str(initial?.price));
  const [fee, setFee] = useState(str(initial?.fee ?? 0));
  const [tax, setTax] = useState(str(initial?.tax));
  const [fxRate, setFxRate] = useState(str(initial?.fxRate));
  const [account, setAccount] = useState(initial?.account ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [tags, setTags] = useState((initial?.tags ?? []).join(', '));
  const [picking, setPicking] = useState(!initial?.symbol);
  const [priceHint, setPriceHint] = useState('');
  const [fxTouched, setFxTouched] = useState(!!initial?.fxRate);

  // prefill price: latest for today, the day's close for past dates
  useEffect(() => {
    if (!symbol || editId || (type !== 'buy' && type !== 'sell')) return;
    let cancelled = false;
    const p = providerFor(symbol);
    const isToday = date === todayIso(tz);
    const job = isToday
      ? p.getQuotes([symbol]).then((q) => q[0]?.price)
      : p
          .getCandles(symbol, '1d', { endTime: Math.floor(zonedToUtc(date, '23:59', tz) / 1000) + 1, limit: 1 })
          .then((c) => c[c.length - 1]?.close);
    job
      .then((v) => {
        if (cancelled || v == null) return;
        setPrice((cur) => (cur === '' || priceHint !== '' ? String(+v.toPrecision(8)) : cur));
        setPriceHint(isToday ? 'latest price' : `close on ${date}`);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, date, type]);

  // THB/USD reference rate of that day (US stocks)
  useEffect(() => {
    if (!symbol || !isUS(symbol) || fxTouched) return;
    let cancelled = false;
    fx.rateOn(date).then((r) => !cancelled && r && setFxRate(String(r)));
    return () => {
      cancelled = true;
    };
  }, [symbol, date, fxTouched]);

  if (picking)
    return (
      <SymbolPicker
        onPick={(s) => {
          setSymbol(s.id);
          setPicking(false);
        }}
      />
    );

  const n = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(/,/g, '')));
  const q = n(qty) ?? 0;
  const pr = n(price) ?? 0;
  const held = symbol ? qtyHeldAt(trades, symbol, date, editId) : 0;
  let error = '';
  if (!symbol) error = 'Choose a symbol';
  else if ((type === 'buy' || type === 'sell') && !(q > 0)) error = 'Quantity must be greater than 0';
  else if ((type === 'buy' || type === 'sell') && !(pr > 0)) error = 'Price must be greater than 0';
  else if (type === 'sell' && q > held + 1e-9) error = `You only held ${fmtQty(held)} on ${date}`;
  else if (type === 'split' && !(q > 0)) error = 'Enter the split ratio, e.g. 10 for 10-for-1';
  else if (type === 'dividend' && !(pr > 0)) error = 'Enter the dividend amount';
  else if (type === 'fee' && !((n(fee) ?? 0) > 0)) error = 'Enter the fee';

  const save = (copy = false) => {
    const t: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'> = {
      symbol,
      type,
      date,
      time: time || undefined,
      qty: type === 'fee' ? 0 : q,
      price: type === 'split' || type === 'fee' ? 0 : pr,
      fee: n(fee) ?? 0,
      tax: type === 'dividend' ? n(tax) : undefined,
      fxRate: n(fxRate),
      account: account.trim() || undefined,
      note: note.trim() || undefined,
      tags: tags
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      source: mode === 'opening' ? 'opening' : (initial?.source ?? 'manual'),
    };
    const st = usePortfolio.getState();
    if (editId && !copy) st.update(editId, t);
    else st.add(t);
    toast(editId && !copy ? 'Trade updated' : 'Trade saved', 'success', 1800);
    onDone();
  };

  const total = type === 'dividend' ? (q > 0 ? q * pr : pr) : q * pr;

  return (
    <div className="space-y-4">
      {mode === 'opening' ? (
        <p className="rounded-xl bg-panel2 p-3 text-sm text-muted">
          Enter what you hold today and your average cost. It's saved as one opening buy — record new buys and sells as they happen.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {TYPES.map(([k, l]) => (
            <button key={k} className={`chip ${type === k ? 'chip-on' : ''}`} onClick={() => setType(k)}>
              {l}
            </button>
          ))}
        </div>
      )}

      <div>
        <span className="label">Symbol</span>
        <button className="field flex items-center justify-between text-left" onClick={() => setPicking(true)}>
          {symbol ? shortName(symbol) : 'Choose…'}
          <Icon name="chevron" size={18} className="text-muted" />
        </button>
        {type === 'sell' && symbol && <p className="mt-1 text-xs text-muted">Held on that date: {fmtQty(held)}</p>}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="label">{mode === 'opening' ? 'As of' : 'Date'}</span>
          <input type="date" className="field" value={date} max={todayIso(tz)} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          <span className="label">Time (optional)</span>
          <input type="time" className="field" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>

      {type !== 'fee' && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">{type === 'split' ? 'Ratio (new per old)' : type === 'dividend' ? 'Shares (optional)' : 'Quantity'}</span>
            <input className="field num" inputMode="decimal" placeholder={type === 'split' ? '10' : '0'} value={qty} onChange={(e) => setQty(e.target.value)} />
          </label>
          {type !== 'split' && (
            <label>
              <span className="label">
                {mode === 'opening' ? 'Average cost' : type === 'dividend' ? (q > 0 ? 'Per share' : 'Total amount') : 'Price'} (
                {isUS(symbol) ? 'USD' : 'quote'})
              </span>
              <input
                className="field num"
                inputMode="decimal"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  setPriceHint('');
                }}
              />
              {priceHint && <span className="mt-1 block text-[11px] text-muted">Filled with {priceHint}</span>}
            </label>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="label">{type === 'fee' ? 'Fee amount' : 'Fee'}</span>
          <input className="field num" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
        </label>
        {type === 'dividend' ? (
          <label>
            <span className="label">Withholding tax</span>
            <input className="field num" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} />
            {total > 0 && (
              <button type="button" className="mt-1 text-[11px] text-accent" onClick={() => setTax((total * 0.15).toFixed(2))}>
                Use 15% ({(total * 0.15).toFixed(2)})
              </button>
            )}
          </label>
        ) : (
          isUS(symbol) && (
            <label>
              <span className="label">THB per USD</span>
              <input
                className="field num"
                inputMode="decimal"
                value={fxRate}
                onChange={(e) => {
                  setFxRate(e.target.value);
                  setFxTouched(true);
                }}
              />
            </label>
          )
        )}
      </div>

      <details className="rounded-xl bg-panel2 px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">More: account, note, tags</summary>
        <div className="mt-2 space-y-3 pb-2">
          <label className="block">
            <span className="label">Account / broker</span>
            <input className="field" value={account} onChange={(e) => setAccount(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">Note</span>
            <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why did you trade?" />
          </label>
          <label className="block">
            <span className="label">Tags (comma separated)</span>
            <input className="field" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="swing, dip" />
          </label>
        </div>
      </details>

      {(type === 'buy' || type === 'sell') && q > 0 && pr > 0 && (
        <p className="num text-sm text-muted">
          Total: {(q * pr + (type === 'buy' ? 1 : -1) * (n(fee) ?? 0)).toLocaleString('en-US', { maximumFractionDigits: 2 })}
          {n(fxRate) ? ` ≈ ฿${(((q * pr + (type === 'buy' ? 1 : -1) * (n(fee) ?? 0)) * n(fxRate)!) as number).toLocaleString('en-US', { maximumFractionDigits: 0 })}` : ''}
        </p>
      )}
      {error && symbol && <p className="text-sm text-down">{error}</p>}

      <div className={`grid gap-2 ${editId ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <button className="btn-ghost" onClick={onDone}>
          Cancel
        </button>
        {editId && (
          <button className="btn-ghost" disabled={!!error} onClick={() => save(true)}>
            <Icon name="copy" size={18} /> Copy
          </button>
        )}
        <button className="btn-primary" disabled={!!error} onClick={() => save()}>
          Save
        </button>
      </div>
    </div>
  );
}

export function openTradeSheet(p: { mode?: TradeMode; initial?: Partial<Trade>; editId?: string }) {
  useUi.getState().open('portfolio', { form: p });
}
