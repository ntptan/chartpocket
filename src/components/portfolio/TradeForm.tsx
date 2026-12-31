import { useEffect, useRef, useState } from 'react';
import type { Trade, TradeType } from '../../types';
import { usePortfolio } from '../../store/portfolioStore';
import { useSettings } from '../../store/settingsStore';
import { useUi, toast } from '../../store/uiStore';
import { computePortfolio, qtyHeldAt } from '../../lib/portfolio';
import { sellPnl } from '../../lib/portfolio/calc';
import { providerFor } from '../../lib/data/providers';
import { isGold, isSET, isStock, isThb, isUS, shortName } from '../../lib/data/symbols';
import { fx } from '../../lib/fx';
import { zonedToUtc } from '../../lib/time';
import { fmtDateTh, fmtPct, fmtPrice, fmtQty, pnlClass, todayIso } from '../../lib/format';
import { SymbolPicker } from '../search/SymbolSearch';
import { Icon } from '../common/Icon';

export type TradeMode = 'trade' | 'opening';

const TYPES: [TradeType, string][] = [
  ['buy', 'ซื้อ'],
  ['sell', 'ขาย'],
  ['dividend', 'ปันผล'],
  ['split', 'แตกหุ้น'],
  ['fee', 'ค่าฟี'],
];

interface Props {
  mode: TradeMode;
  initial?: Partial<Trade>;
  editId?: string;
  onDone: () => void;
  /** called after a successful save (before onDone) */
  onSaved?: () => void;
  /** DCA: fill the quantity from this budget once the price is known */
  budget?: { amount: number; currency: 'THB' | 'USD' };
  /** editing: show a delete button */
  onDelete?: () => void;
}

const CCY_KEY = 'cp-trade-ccy';
const BY_KEY = 'cp-trade-by';

const str = (n: number | undefined) => (n === undefined || n === null ? '' : String(n));
// number fields: shown with thousands commas, kept as plain digits (n() strips commas anyway)
const clean = (v: string) => {
  const d = v.replace(/[^\d.]/g, '');
  const i = d.indexOf('.');
  return i < 0 ? d : d.slice(0, i + 1) + d.slice(i + 1).replace(/\./g, '');
};
const group = (v: string) => {
  const [i, d] = clean(v).split('.');
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d !== undefined ? '.' + d : '');
};
/** baht amounts and the rate: 2 decimals; USD prices keep 8 significant digits (small coins) */
const fix = (v: number, baht: boolean) => String(baht ? +v.toFixed(2) : +v.toPrecision(8));

// journal chips: stored as plain tags, so reasonStats() can group sales by them
const BUY_REASONS = ['ย่อเข้าแนวรับ', 'เบรกแนวต้าน', 'RSI ต่ำ', 'ตามข่าว / งบ', 'ถือยาว'];
const SELL_REASONS = ['ถึงเป้ากำไร', 'ตัดขาดทุน', 'หลุดแนวรับ', 'ปรับพอร์ต', 'ต้องใช้เงิน'];
const MOODS = ['มั่นใจ', 'ลังเล', 'กลัวตกรถ', 'ใจร้อน'];

export function TradeForm({ mode, initial, editId, onDone, onSaved, budget, onDelete }: Props) {
  const tz = useSettings((s) => s.timezone);
  const trades = usePortfolio((s) => s.trades);
  const [symbol, setSymbol] = useState(initial?.symbol ?? '');
  const [type, setType] = useState<TradeType>(initial?.type ?? 'buy');
  const [date, setDate] = useState(initial?.date ?? todayIso(tz));
  // new entry: the current time (usually logged right after the trade)
  const [time, setTime] = useState(() => initial?.time ?? (initial?.date ? '' : new Date().toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false })));
  const [qty, setQty] = useState(str(initial?.qty));
  const [price, setPrice] = useState(str(initial?.price));
  const [fee, setFee] = useState(str(initial?.fee ?? 0));
  const [tax, setTax] = useState(str(initial?.tax));
  const [fxRate, setFxRate] = useState(str(initial?.fxRate));
  const [account, setAccount] = useState(initial?.account ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [tags, setTags] = useState((initial?.tags ?? []).join(', '));
  const tagList = tags
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const [picking, setPicking] = useState(!initial?.symbol);
  const [priceHint, setPriceHint] = useState('');
  const [fxTouched, setFxTouched] = useState(!!initial?.fxRate);
  const [qtyTouched, setQtyTouched] = useState(initial?.qty != null);
  const [thbNow, setThbNow] = useState<number | null>(null);
  // buy/sell: type the cash instead of the quantity · opening: type the total cost instead of the average
  const [byAmt, setByAmt] = useState(() => !editId && !budget && localStorage.getItem(BY_KEY) === 'amt');
  const [amount, setAmount] = useState('');
  // crypto / US prices can be typed in baht (e.g. bought on a Thai exchange): saved as USD ÷ the rate, rate kept on the trade
  const [inThb, setInThb] = useState(() => !editId && localStorage.getItem(CCY_KEY) === 'THB');
  const thb = inThb && !!symbol && !isThb(symbol);
  useEffect(() => {
    if ((budget && (budget.currency === 'THB') !== isThb(symbol)) || thb) fx.latest().then(setThbNow);
  }, [budget?.currency, symbol, thb]); // eslint-disable-line react-hooks/exhaustive-deps
  // DCA budget → quantity (fractional shares / coins)
  useEffect(() => {
    if (!budget || qtyTouched) return;
    const rateNow = Number(fxRate) || thbNow;
    const p = Number(price.replace(/,/g, '')) / (thb ? rateNow || NaN : 1);
    const thbRate = rateNow;
    // the budget in the symbol's own currency (Thai stocks are priced in baht)
    const own = isThb(symbol) ? 'THB' : 'USD';
    const rate = budget.currency === own ? 1 : thbRate ? (own === 'THB' ? thbRate : 1 / thbRate) : 0;
    if (!(p > 0) || !rate) return;
    setQty(String(+((budget.amount * rate) / p).toFixed(isStock(symbol) ? 4 : 6)));
  }, [budget, price, fxRate, thbNow, qtyTouched, symbol, thb]);

  // price at the trade's date/time: latest quote for "now", the bar at that minute when a time is set, else the day's close
  const priceReq = useRef(0);
  const [priceBusy, setPriceBusy] = useState(false);
  const loadPrice = (force: boolean) => {
    if (!symbol || (type !== 'buy' && type !== 'sell')) return;
    const req = ++priceReq.current;
    const p = providerFor(symbol);
    const at = time ? Math.floor(zonedToUtc(date, time, tz) / 1000) : 0;
    // within the last 5 minutes counts as now: the live price, not a bar that may not exist yet
    const isNow = date === todayIso(tz) && (!time || at >= Date.now() / 1000 - 300);
    const daily = () =>
      p
        .getCandles(symbol, '1d', { endTime: Math.floor(zonedToUtc(date, '23:59', tz) / 1000) + 1, limit: 1 })
        .then((c) => (c.length ? { v: c[c.length - 1].close, hint: `ราคาปิดวันที่ ${fmtDateTh(date)}` } : null));
    const job: Promise<{ v: number; hint: string } | null> = isNow
      ? p.getQuotes([symbol]).then((q) => (q[0]?.price != null ? { v: q[0].price, hint: 'ราคาล่าสุด' } : null))
      : !time
        ? daily()
        : p
            .getCandles(symbol, isStock(symbol) ? '5m' : isGold(symbol) ? '1h' : '1m', { endTime: at + 1, limit: 1 })
            .then((c) => {
              const b = c[c.length - 1];
              // no intraday bar near that moment (old date, market closed) → the day's close
              if (!b || at - b.time > 4 * 86400) return daily();
              const hm = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(b.time * 1000);
              return { v: b.close, hint: `ราคาเวลา ${hm} วันที่ ${fmtDateTh(date)}` };
            })
            .catch(daily);
    setPriceBusy(true);
    Promise.all([job, thb ? fx.rateOn(date).then((r) => r ?? fx.latest()) : 1])
      .then(([got, r]) => {
        if (req !== priceReq.current) return;
        if (!got || !r) {
          if (force) toast('ดึงราคาเวลานั้นไม่ได้');
          return;
        }
        setPrice((cur) => (force || cur === '' || priceHint !== '' ? fix(got.v * r, thb || isThb(symbol)) : cur));
        if (force || price === '' || priceHint !== '') setPriceHint(got.hint);
      })
      .catch(() => force && req === priceReq.current && toast('ดึงราคาเวลานั้นไม่ได้'))
      .finally(() => req === priceReq.current && setPriceBusy(false));
  };
  useEffect(() => {
    if (!editId) loadPrice(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, date, time, type, thb]);

  // THB/USD reference rate of that day (US stocks, or a price typed in baht)
  useEffect(() => {
    if (!symbol || !(isUS(symbol) || thb) || fxTouched) return;
    let cancelled = false;
    // no rate published yet (today / weekend) → the latest one
    fx.rateOn(date)
      .then((r) => r ?? fx.latest())
      .then((r) => !cancelled && r && setFxRate(fix(r, true)));
    return () => {
      cancelled = true;
    };
  }, [symbol, date, fxTouched, thb]);
  // every hook must run before the early return below (else picking a stock crashes the form)
  const method = useSettings((s) => s.costMethod);

  if (picking) {
    const held = type === 'sell' || type === 'dividend' || type === 'split' ? Object.entries(computePortfolio(trades).holdings).filter(([, h]) => h.qty > 0).map(([id]) => id) : undefined;
    return (
      <SymbolPicker
        only={type === 'sell' ? held : undefined}
        first={type === 'sell' ? undefined : held}
        onPick={(s) => {
          setSymbol(s.id);
          setPicking(false);
        }}
      />
    );
  }

  const n = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(/,/g, '')));
  const opening = mode === 'opening';
  const trade = type === 'buy' || type === 'sell';
  const useAmt = byAmt && trade;
  const amtN = n(amount) ?? 0;
  const prT = n(price) ?? 0; // in the typed currency, like amount and fee
  // amount = the cash that moved, as in "จ่ายรวม / ได้รับรวม": buy includes the fee, sell is after it
  const sideFee = (type === 'sell' ? -1 : 1) * (n(fee) ?? 0);
  const q = useAmt && !opening ? (prT > 0 && amtN > sideFee ? +((amtN - sideFee) / prT).toPrecision(10) : 0) : (n(qty) ?? 0);
  const rateN = n(fxRate) ?? 0;
  // typed amounts → the symbol's own currency (USD/USDT)
  const own = (v: number | undefined) => (v === undefined || !thb ? v : rateN > 0 ? v / rateN : undefined);
  const prTyped = useAmt && opening ? (q > 0 && amtN > 0 ? amtN / q : undefined) : n(price);
  const pr = own(prTyped) ?? 0;
  const cur = isThb(symbol) || thb ? 'บาท' : isUS(symbol) ? 'USD' : 'USDT';
  const unit = !symbol ? '' : isGold(symbol) ? 'บาททอง' : isStock(symbol) ? 'หุ้น' : shortName(symbol).replace(/(USDT|USDC|FDUSD|BUSD)$/, '');
  const money = (v: number) => String(+v.toFixed(2));
  const switchBy = (b: boolean) => {
    if (b === byAmt) return;
    setByAmt(b);
    localStorage.setItem(BY_KEY, b ? 'amt' : 'qty');
    // carry over what's typed so far
    if (b) setAmount(q > 0 && (opening ? (prTyped ?? 0) : prT) > 0 ? money(opening ? q * (prTyped ?? 0) : q * prT + sideFee) : '');
    else if (opening) setPrice(prTyped ? fix(prTyped, thb || isThb(symbol)) : '');
    else {
      setQty(q > 0 ? String(q) : '');
      setQtyTouched(q > 0);
    }
  };
  const feeN = own(n(fee)) ?? 0;
  const held = symbol ? qtyHeldAt(trades, symbol, date, editId) : 0;
  const prior = symbol && type === 'sell' ? trades.filter((t) => t.id !== editId && t.date <= date) : [];
  const avg = symbol && type === 'sell' ? (computePortfolio(prior, method).holdings[symbol]?.avgCost ?? 0) : 0;
  let est: { pnl: number; pct: number } | null = null;
  if (type === 'sell' && avg > 0 && q > 0 && pr > 0) {
    if (method === 'fifo') {
      // FIFO: the cost depends on which lots this sell takes, so run it through the engine
      const r = computePortfolio(
        [...prior, { id: '_est', symbol, type: 'sell', date, time: '~', qty: q, price: pr, fee: feeN, createdAt: Number.MAX_SAFE_INTEGER }],
        'fifo',
      ).realized.find((x) => x.tradeId === '_est');
      if (r) est = { pnl: r.pnl, pct: r.cost ? (r.pnl / r.cost) * 100 : 0 };
    } else est = sellPnl(avg, q, pr, feeN);
  }
  let error = '';
  if (!symbol) error = 'เลือกหุ้นก่อน';
  else if (thb && !(rateN > 0)) error = 'ใส่เรตบาทต่อ 1 USD';
  else if (useAmt && !opening && !(prT > 0)) error = 'ใส่ราคาก่อน แอปจะคำนวณจำนวนให้';
  else if (useAmt && !opening && !(q > 0)) error = sideFee > 0 ? 'ใส่จำนวนเงินมากกว่าค่าธรรมเนียม' : 'ใส่จำนวนเงินมากกว่า 0';
  else if (useAmt && opening && !(amtN > 0) && q > 0) error = 'ใส่ทุนรวม';
  else if ((type === 'buy' || type === 'sell') && !(q > 0)) error = 'ใส่จำนวนมากกว่า 0';
  else if ((type === 'buy' || type === 'sell') && !(pr > 0)) error = 'ใส่ราคามากกว่า 0';
  else if (type === 'sell' && q > held + 1e-9) error = `วันที่ ${fmtDateTh(date)} คุณมีอยู่แค่ ${fmtQty(held)}`;
  else if (type === 'split' && !(q > 0)) error = 'ใส่อัตราแตกหุ้น เช่น 10 (1 หุ้นเป็น 10)';
  else if (type === 'dividend' && !(pr > 0)) error = 'ใส่ยอดปันผล';
  else if (type === 'fee' && !(feeN > 0)) error = 'ใส่ค่าธรรมเนียม';

  const save = (copy = false) => {
    const t: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'> = {
      symbol,
      type,
      date,
      time: time || undefined,
      qty: type === 'fee' ? 0 : q,
      price: type === 'split' || type === 'fee' ? 0 : pr,
      fee: feeN,
      tax: type === 'dividend' ? own(n(tax)) : undefined,
      fxRate: n(fxRate),
      account: account.trim() || undefined,
      note: note.trim() || undefined,
      tags: tagList,
      source: mode === 'opening' ? 'opening' : (initial?.source ?? 'manual'),
    };
    const st = usePortfolio.getState();
    if (editId && !copy) st.update(editId, t);
    else st.add(t);
    onSaved?.();
    toast(editId && !copy ? 'แก้ไขแล้ว' : type === 'sell' ? 'บันทึกการขายแล้ว' : type === 'buy' ? 'บันทึกการซื้อแล้ว' : 'บันทึกแล้ว', 'success', 1800);
    onDone();
  };

  const total = type === 'dividend' ? (q > 0 ? q * pr : pr) : q * pr;
  // dividend withholding: 15% for US stocks (with a W-8BEN), 10% for Thai ones
  const taxRate = isSET(symbol) ? 0.1 : 0.15;

  return (
    <div className="space-y-4">
      {mode === 'opening' ? (
        <p className="rounded-xl bg-panel2 p-3 text-sm text-muted">
          ใส่จำนวนที่ถืออยู่วันนี้กับราคาทุนเฉลี่ย (ดูได้ในแอปโบรกเกอร์) แอปจะเก็บเป็นยอดยกมา 1 รายการ — ครั้งต่อไปค่อยบันทึกเมื่อซื้อหรือขาย
        </p>
      ) : (
        <div className="grid grid-cols-5 gap-1 rounded-xl bg-panel2 p-1">
          {TYPES.map(([k, l]) => (
            <button
              key={k}
              className={`min-h-10 rounded-lg text-[13px] font-semibold ${
                type === k ? (k === 'buy' ? 'bg-up text-white' : k === 'sell' ? 'bg-down text-white' : 'bg-panel text-fg shadow-sm') : 'text-muted'
              }`}
              onClick={() => setType(k)}
            >
              {l}
            </button>
          ))}
        </div>
      )}

      <div>
        <span className="label">หุ้น</span>
        <button className="field flex items-center justify-between text-left font-semibold" onClick={() => setPicking(true)}>
          {symbol ? shortName(symbol) : <span className="font-normal text-muted">แตะเพื่อเลือก…</span>}
          <Icon name="chevron" size={18} className="text-muted" />
        </button>
        {type === 'sell' && symbol && (
          <div className="mt-2">
            <p className="text-xs text-muted">
              มีอยู่ {fmtQty(held)} หน่วย{avg ? ` · ทุน ${fmtPrice(avg)}` : ''}
            </p>
            {held > 0 && (
              <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                {[25, 50, 75, 100].map((pct) => (
                  <button key={pct} className="min-h-9 rounded-lg bg-panel2 text-xs font-semibold" onClick={() => {
                      setQty(String(+((held * pct) / 100).toPrecision(10)));
                      setQtyTouched(true);
                      setByAmt(false);
                    }}>
                    {pct === 100 ? 'ทั้งหมด' : `${pct}%`}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="label">{mode === 'opening' ? 'ณ วันที่' : 'วันที่'}</span>
          <input type="date" className="field" value={date} max={todayIso(tz)} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          <span className="label">เวลา (ไม่ใส่ก็ได้)</span>
          <input type="time" className="field" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>

      {symbol && !isThb(symbol) && type !== 'split' && (
        <div>
          <span className="label">กรอกราคาเป็น</span>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-panel2 p-1" role="group" aria-label="สกุลเงินที่กรอก">
            {([false, true] as const).map((b) => (
              <button
                key={String(b)}
                type="button"
                aria-pressed={inThb === b}
                className={`min-h-10 rounded-lg text-[13px] font-semibold ${inThb === b ? 'bg-panel text-fg shadow-sm' : 'text-muted'}`}
                onClick={async () => {
                  if (inThb === b) return;
                  setInThb(b);
                  localStorage.setItem(CCY_KEY, b ? 'THB' : 'USD');
                  // convert what's typed so far — never leave a dollar price labelled as baht
                  const rate = rateN > 0 ? rateN : await fx.rateOn(date).then((r) => r ?? fx.latest());
                  if (rate && !fxTouched) setFxRate(fix(rate, true));
                  const conv = (v: string) => {
                    const x = n(v);
                    if (x === undefined) return v;
                    return rate ? fix(b ? x * rate : x / rate, b) : '';
                  };
                  setPrice(conv(price));
                  setFee(conv(fee));
                  setTax(conv(tax));
                  setAmount(conv(amount));
                }}
              >
                {b ? 'บาท (฿)' : isUS(symbol) ? 'USD ($)' : 'USDT ($)'}
              </button>
            ))}
          </div>
        </div>
      )}

      {symbol && trade && (
        <div>
          <span className="label">{opening ? 'ใส่ทุนเป็น' : 'ใส่เป็น'}</span>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-panel2 p-1" role="group" aria-label={opening ? 'ใส่ทุนเป็น' : 'ใส่จำนวนหรือเงิน'}>
            {([false, true] as const).map((b) => (
              <button
                key={String(b)}
                type="button"
                aria-pressed={byAmt === b}
                className={`min-h-10 rounded-lg text-[13px] font-semibold ${byAmt === b ? 'bg-panel text-fg shadow-sm' : 'text-muted'}`}
                onClick={() => switchBy(b)}
              >
                {opening ? (b ? 'ทุนรวม' : 'ราคาทุนเฉลี่ย') : b ? `จำนวนเงิน (${cur})` : `จำนวน ${unit}`}
              </button>
            ))}
          </div>
        </div>
      )}

      {type !== 'fee' && (
        <div className="grid grid-cols-2 gap-2">
          {useAmt && !opening ? (
            <label>
              <span className="label">{type === 'sell' ? 'ได้รับรวม' : 'จ่ายรวม'} ({cur})</span>
              <input className="field num" inputMode="decimal" placeholder="0" value={group(amount)} onChange={(e) => setAmount(clean(e.target.value))} />
              <span className="mt-1 block text-[11px] text-muted">
                {q > 0 ? `≈ ${fmtQty(q)} ${unit}` : 'คำนวณจำนวนจากราคา'}
                {sideFee !== 0 && (type === 'sell' ? ' · หักค่าธรรมเนียมแล้ว' : ' · รวมค่าธรรมเนียมแล้ว')}
              </span>
            </label>
          ) : (
          <label>
            <span className="label">{type === 'split' ? '1 หุ้นเดิมเป็นกี่หุ้น' : type === 'dividend' ? 'จำนวนหุ้น (ไม่ใส่ก็ได้)' : `${isGold(symbol) ? 'น้ำหนัก (บาท)' : 'จำนวน'}${!symbol || isGold(symbol) ? '' : isStock(symbol) ? ' (หุ้น)' : ` (${shortName(symbol).replace(/(USDT|USDC|FDUSD|BUSD)$/, '')})`}`}</span>
            <input
              className="field num"
              inputMode="decimal"
              placeholder={type === 'split' ? '10' : '0'}
              value={group(qty)}
              onChange={(e) => {
                setQty(clean(e.target.value));
                setQtyTouched(true);
              }}
            />
            {budget && !qtyTouched && <span className="mt-1 block text-[11px] text-muted">คำนวณจากงบ {budget.amount.toLocaleString('en-US')} {budget.currency === 'THB' ? 'บาท' : 'USD'}</span>}
          </label>
          )}
          {useAmt && opening ? (
            <label>
              <span className="label">ทุนรวม ({cur})</span>
              <input className="field num" inputMode="decimal" placeholder="0" value={group(amount)} onChange={(e) => setAmount(clean(e.target.value))} />
              {prTyped ? <span className="mt-1 block text-[11px] text-muted">≈ ทุนเฉลี่ย {fmtPrice(prTyped)}</span> : null}
            </label>
          ) : type !== 'split' && (
            <label>
              <span className="label">
                {mode === 'opening' ? 'ราคาทุนเฉลี่ย' : type === 'dividend' ? (q > 0 ? 'ต่อหุ้น' : 'ยอดรวม') : 'ราคา'} ({cur})
              </span>
              <input
                className="field num"
                inputMode="decimal"
                value={group(price)}
                onChange={(e) => {
                  setPrice(clean(e.target.value));
                  setPriceHint('');
                }}
              />
              {priceHint && <span className="mt-1 block text-[11px] text-muted">ใส่ให้จาก{priceHint}</span>}
              {(type === 'buy' || type === 'sell') && mode !== 'opening' && (
                <button type="button" className="mt-1 flex min-h-11 items-center gap-1 text-[12px] font-semibold text-accent-ink disabled:opacity-50" disabled={priceBusy} onClick={() => loadPrice(true)}>
                  <Icon name="refresh" size={14} />
                  {priceBusy ? 'กำลังดึงราคา…' : time ? `ดึงราคาเวลา ${time}` : 'ดึงราคาวันนั้น'}
                </button>
              )}
            </label>
          )}
        </div>
      )}

      {est && !error && (
        <div className="num rounded-xl bg-panel2 p-3 text-sm">
          ขายครั้งนี้ {est.pnl >= 0 ? 'ได้กำไร' : 'ขาดทุน'}{' '}
          <b className={pnlClass(est.pnl)}>
            {fmtPrice(Math.abs(est.pnl))} ({fmtPct(est.pct)})
          </b>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="label">{type === 'fee' ? 'ยอดค่าธรรมเนียม' : 'ค่าธรรมเนียม'}{thb ? ' (บาท)' : ''}</span>
          <input className="field num" inputMode="decimal" value={group(fee)} onChange={(e) => setFee(clean(e.target.value))} />
        </label>
        {type === 'dividend' ? (
          <label>
            <span className="label">ภาษีหัก ณ ที่จ่าย</span>
            <input className="field num" inputMode="decimal" value={group(tax)} onChange={(e) => setTax(clean(e.target.value))} />
            {total > 0 && (
              <button type="button" className="mt-1 text-[11px] text-accent" onClick={() => setTax((total * taxRate).toFixed(2))}>
                ใช้ {taxRate * 100}% ({(total * taxRate).toFixed(2)})
              </button>
            )}
          </label>
        ) : (
          (isUS(symbol) || thb) && (
            <label>
              <span className="label">บาทต่อ 1 USD</span>
              <input
                className="field num"
                inputMode="decimal"
                value={group(fxRate)}
                onChange={(e) => {
                  setFxRate(clean(e.target.value));
                  setFxTouched(true);
                }}
              />
            </label>
          )
        )}
      </div>

      {(type === 'buy' || type === 'sell') && mode !== 'opening' && (
        <div className="rounded-xl bg-panel2 p-3">
          <span className="label">บันทึกการเทรด (เหตุผล / อารมณ์)</span>
          <div className="flex flex-wrap gap-1.5">
            {[...(type === 'buy' ? BUY_REASONS : SELL_REASONS), ...MOODS].map((t) => {
              const on = tagList.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  className={`min-h-9 rounded-full px-3 text-xs font-medium ${on ? 'bg-accent text-on-accent' : 'border border-line text-muted'}`}
                  onClick={() => setTags((on ? tagList.filter((x) => x !== t) : [...tagList, t]).join(', '))}
                >
                  {t}
                </button>
              );
            })}
          </div>
          <input className="field mt-2" value={note} onChange={(e) => setNote(e.target.value)} placeholder={type === 'buy' ? 'แผน: เป้าขาย / จุดตัดขาดทุน / ทำไมซื้อ' : 'ทำไมขาย / ได้บทเรียนอะไร'} aria-label="โน้ต" />
          <p className="mt-1 text-xs text-muted">ดูว่าเหตุผลไหนได้ผลที่ พอร์ต → สถิติ</p>
        </div>
      )}

      <details className="rounded-xl bg-panel2 px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 text-sm text-muted">เพิ่มเติม: บัญชี{type === 'buy' || type === 'sell' ? '' : ' โน้ต'} แท็ก</summary>
        <div className="mt-2 space-y-3 pb-2">
          <label className="block">
            <span className="label">บัญชี / โบรกเกอร์</span>
            <input className="field" value={account} onChange={(e) => setAccount(e.target.value)} />
          </label>
          {!((type === 'buy' || type === 'sell') && mode !== 'opening') && (
            <label className="block">
              <span className="label">โน้ต</span>
              <input className="field" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
          <label className="block">
            <span className="label">แท็ก (คั่นด้วย ,)</span>
            <input className="field" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="ระยะยาว, ช้อนตอนลง" />
          </label>
        </div>
      </details>

      {(type === 'buy' || type === 'sell') && q > 0 && pr > 0 && (() => {
        const sum = q * pr + (type === 'buy' ? 1 : -1) * feeN;
        const m2 = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const baht = thb && rateN > 0 ? `฿${m2(sum * rateN)} ≈ $${m2(sum)}` : isThb(symbol) ? `฿${m2(sum)}` : `$${m2(sum)}${rateN > 0 ? ` ≈ ฿${m2(sum * rateN)}` : ''}`;
        return (
          <p className="num text-sm text-muted">
            {type === 'buy' ? 'จ่ายรวม' : 'ได้รับรวม'}: {baht}
            {thb && ` · บันทึกเป็น ${fmtPrice(pr)} ${isUS(symbol) ? 'USD' : 'USDT'}/หน่วย`}
          </p>
        );
      })()}
      {error && symbol && <p className="text-sm text-down">{error}</p>}

      <div className={`grid gap-2 ${editId ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <button className="btn-ghost" onClick={onDone}>
          ยกเลิก
        </button>
        {editId && (
          <button className="btn-ghost" disabled={!!error} onClick={() => save(true)}>
            <Icon name="copy" size={18} /> ทำซ้ำ
          </button>
        )}
        <button className="btn-primary" disabled={!!error} onClick={() => save()}>
          บันทึก
        </button>
      </div>
      {editId && onDelete && (
        <button type="button" className="btn-ghost w-full text-down" onClick={onDelete}>
          <Icon name="trash" size={18} /> ลบรายการนี้
        </button>
      )}
    </div>
  );
}

export function openTradeSheet(p: { mode?: TradeMode; initial?: Partial<Trade>; editId?: string }) {
  useUi.getState().open('portfolio', { form: p });
}
