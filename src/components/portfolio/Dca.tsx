import { useEffect, useMemo, useState } from 'react';
import type { DcaPlan } from '../../types';
import { useDca } from '../../store/dcaStore';
import { usePortfolio } from '../../store/portfolioStore';
import { useSettings } from '../../store/settingsStore';
import { useUi, toast } from '../../store/uiStore';
import { coveredRound, daysLate, historicalCagr, nextDue, pendingRound, projectDca } from '../../lib/dca';
import { fmtDateTh, fmtPct, fmtQty, todayIso } from '../../lib/format';
import { shortName } from '../../lib/data/symbols';
import { usePortfolioView, useUsdThb } from '../../lib/hooks/usePortfolioView';
import { useDailyCloses } from '../../lib/hooks/usePortfolioHistory';
import { BottomSheet, Confirm, Segmented, Switch } from '../layout/BottomSheet';
import { SectionHead } from '../layout/Page';
import { SymbolPicker } from '../search/SymbolSearch';
import { GrowthChart } from '../common/GrowthChart';
import { Icon } from '../common/Icon';

export const WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const RETURNS = [4, 6, 8, 10, 12];
const HORIZONS: [number, string][] = [
  [1, '1 ปี'],
  [3, '3 ปี'],
  [5, '5 ปี'],
  [10, '10 ปี'],
];
const SPREAD = 4; // ± % a year for the low / high scenario

/** "฿60k", "$2.7k", "฿1.25M" — for chart axes. */
export function shortMoney(v: number, sym: string): string {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k` : a.toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 0 : 2 });
  return `${v < 0 ? '−' : ''}${sym}${s.replace(/\.0([kM])$/, '$1')}`;
}

/** A buy of the plan's symbol on or after its pending round counts as that round (bought outside the DCA card too). */
export function useAutoDcaDone() {
  const plans = useDca((s) => s.plans);
  const trades = usePortfolio((s) => s.trades);
  const tz = useSettings((s) => s.timezone);
  useEffect(() => {
    const today = todayIso(tz);
    const live = trades.filter((t) => !t.deletedAt);
    for (const p of plans) {
      if (p.deletedAt) continue;
      const round = pendingRound(p, today);
      if (round && coveredRound(p.symbol, round, live)) useDca.getState().markDone(p.id, round);
    }
  }, [plans, trades, tz]);
}

export const BUY_TAG = (id: string) => `dca:${id}`;

/** "฿5,000" / "$200.00" — or dots when amounts are hidden. */
export function useCcy() {
  const hide = useSettings((s) => s.hideAmounts);
  return (v: number, ccy: 'THB' | 'USD', force = false) => {
    if (hide && !force) return '••••';
    const a = Math.abs(v);
    const s = a.toLocaleString('en-US', { maximumFractionDigits: ccy === 'THB' || a >= 10000 ? 0 : 2, minimumFractionDigits: ccy === 'THB' || a >= 10000 ? 0 : 2 });
    return `${v < 0 ? '−' : ''}${ccy === 'THB' ? '฿' : '$'}${s}`;
  };
}

export function scheduleText(p: Pick<DcaPlan, 'frequency' | 'day'>): string {
  if (p.frequency === 'weekly') return `ทุกวัน${WEEKDAYS[p.day]}`;
  return p.day >= 31 ? 'ทุกวันสุดท้ายของเดือน' : `ทุกวันที่ ${p.day}`;
}

const perYear = (p: Pick<DcaPlan, 'frequency'>) => (p.frequency === 'weekly' ? 52 : 12);
/** Contribution per month, in the plan's currency. */
export const monthlyOf = (p: DcaPlan) => (p.frequency === 'weekly' ? (p.amount * 52) / 12 : p.amount);

function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  d.setMonth(d.getMonth() + n);
  return d.getTime();
}

/** x positions (ms) for each forecast period. */
export function periodTimes(freq: DcaPlan['frequency'], periods: number, start = Date.now()): number[] {
  return Array.from({ length: periods + 1 }, (_, i) => (freq === 'weekly' ? start + i * 7 * 86_400_000 : addMonths(start, i)));
}

const fmtMonthShort = (t: number) => new Date(t).toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });

/* ───────────── forecast ───────────── */

/** Forecast chart + scenario table for one plan (or a draft). */
export function DcaForecast({ plan, startValue = 0, startInvested = 0 }: { plan: Pick<DcaPlan, 'amount' | 'currency' | 'frequency' | 'expectedReturn'>; startValue?: number; startInvested?: number }) {
  const [years, setYears] = useState(1);
  const ccy = useCcy();
  const periods = years * perYear(plan);
  const r = plan.expectedReturn;
  const run = (rate: number) => projectDca({ amount: plan.amount, periods, perYear: perYear(plan), annualReturnPct: rate, start: startValue, startInvested });
  const mid = run(r);
  const low = run(r - SPREAD);
  const high = run(r + SPREAD);
  const xs = periodTimes(plan.frequency, periods);
  const end = mid[mid.length - 1];
  const hide = useSettings((st) => st.hideAmounts);
  const fmtAxis = (v: number) => (hide ? '••••' : shortMoney(v, plan.currency === 'THB' ? '฿' : '$'));

  return (
    <div>
      <div className="mb-2">
        <Segmented small value={String(years)} onChange={(v) => setYears(Number(v))} items={HORIZONS.map(([y, l]) => [String(y), l])} />
      </div>
      <GrowthChart
        xs={xs}
        zeroBase
        height={200}
        fmt={fmtAxis}
        fmtX={fmtMonthShort}
        band={{ lo: low.map((p) => p.value), hi: high.map((p) => p.value), color: 'var(--accent)' }}
        lines={[
          { label: 'คาดการณ์', color: 'var(--accent)', values: mid.map((p) => p.value), area: true, width: 2.5 },
          { label: 'เงินที่ลง', color: 'var(--muted)', values: mid.map((p) => p.invested), dash: true, width: 1.5 },
        ]}
      />
      <div className="mt-3 rounded-2xl bg-panel2 p-3">
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-muted">ลงเงินรวม {years} ปี</span>
          <b className="num">{ccy(end.invested, plan.currency)}</b>
        </div>
        {(
          [
            ['แบบระวัง', low, r - SPREAD],
            ['คาดการณ์', mid, r],
            ['แบบดี', high, r + SPREAD],
          ] as const
        ).map(([label, s, rate]) => {
          const v = s[s.length - 1].value;
          const gain = v - s[s.length - 1].invested;
          return (
            <div key={label} className={`num mt-1.5 flex items-baseline justify-between text-sm ${label === 'คาดการณ์' ? 'font-semibold' : ''}`}>
              <span className={label === 'คาดการณ์' ? '' : 'text-muted'}>
                {label} <span className="text-xs font-normal text-muted">{rate.toFixed(0)}%/ปี</span>
              </span>
              <span>
                {ccy(v, plan.currency)} <span className={`text-xs ${gain >= 0 ? 'text-up' : 'text-down'}`}>({ccy(gain, plan.currency).replace(/^(?!−)/, '+')})</span>
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-muted">
        เป็นการคำนวณจากอัตราผลตอบแทนที่สมมติให้คงที่ทุกปี ของจริงขึ้นลงไม่เท่ากันและอาจขาดทุนได้ — ใช้ดูภาพคร่าว ๆ เท่านั้น
      </p>
    </div>
  );
}

/** Return-rate chips, plus the symbol's own history when there is enough data. */
function ReturnPicker({ symbol, value, onChange }: { symbol: string; value: number; onChange: (v: number) => void }) {
  const closes = useDailyCloses(symbol || null, 1000);
  const hist = useMemo(() => {
    if (!closes || closes.length < 60) return null;
    const v = historicalCagr(closes.map((c) => ({ time: Date.parse(c.date) / 1000, close: c.close })));
    return v == null ? null : Math.round(Math.max(-30, Math.min(60, v)) * 10) / 10;
  }, [closes]);
  const years = closes && closes.length > 1 ? (Date.parse(closes[closes.length - 1].date) - Date.parse(closes[0].date)) / (365.25 * 86_400_000) : 0;
  return (
    <div>
      <span className="label">คาดว่าโตปีละ</span>
      <div className="flex flex-wrap gap-1.5">
        {RETURNS.map((r) => (
          <button key={r} className={`min-h-9 rounded-full px-3 text-sm font-medium ${value === r ? 'bg-fg text-bg' : 'bg-panel2 text-muted'}`} onClick={() => onChange(r)}>
            {r}%
          </button>
        ))}
        {hist != null && (
          <button className={`min-h-9 rounded-full px-3 text-sm font-medium ${value === hist ? 'bg-fg text-bg' : 'bg-panel2 text-muted'}`} onClick={() => onChange(hist)}>
            ตามอดีต {hist}%
          </button>
        )}
      </div>
      {hist != null && <p className="mt-1 text-[11px] text-muted">"ตามอดีต" = ผลตอบแทนเฉลี่ยต่อปีของ {shortName(symbol)} ช่วง {years.toFixed(1)} ปีที่ผ่านมา ไม่ได้รับประกันอนาคต</p>}
    </div>
  );
}

/* ───────────── form ───────────── */

export function DcaForm({ initial, onDone }: { initial?: DcaPlan; onDone: () => void }) {
  const tz = useSettings((s) => s.timezone);
  const today = todayIso(tz);
  const [symbol, setSymbol] = useState(initial?.symbol ?? '');
  const [picking, setPicking] = useState(!initial);
  const [amount, setAmount] = useState(String(initial?.amount ?? 5000));
  const [currency, setCurrency] = useState<'THB' | 'USD'>(initial?.currency ?? 'THB');
  const [frequency, setFrequency] = useState<'monthly' | 'weekly'>(initial?.frequency ?? 'monthly');
  const [day, setDay] = useState(initial?.day ?? Math.min(28, Number(today.slice(8, 10))));
  const [remindTime, setRemindTime] = useState(initial?.remindTime ?? '09:00');
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [expectedReturn, setExpectedReturn] = useState(initial?.expectedReturn ?? 8);
  const amt = Number(amount.replace(/,/g, ''));

  if (picking)
    return (
      <SymbolPicker
        onPick={(s) => {
          setSymbol(s.id);
          setPicking(false);
        }}
      />
    );

  const valid = !!symbol && amt > 0;
  const save = () => {
    const base = { symbol, amount: amt, currency, frequency, day, remindTime, startDate, expectedReturn, active: true };
    if (initial) useDca.getState().update(initial.id, base);
    else useDca.getState().add(base);
    toast(initial ? 'แก้ไขแผน DCA แล้ว' : `ตั้งแผน DCA แล้ว — รอบแรก ${fmtDateTh(nextDue({ ...base, lastDoneOn: null }, today))}`, 'success', 3000);
    onDone();
  };

  return (
    <div className="space-y-4">
      <div>
        <span className="label">ซื้อตัวไหน</span>
        <button className="field flex items-center justify-between text-left font-semibold" onClick={() => setPicking(true)}>
          {symbol ? shortName(symbol) : <span className="font-normal text-muted">แตะเพื่อเลือก…</span>}
          <Icon name="chevron" size={18} className="text-muted" />
        </button>
      </div>
      <div>
        <span className="label">ครั้งละ</span>
        <div className="flex gap-2">
          <input className="field num flex-1 text-lg font-semibold" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <div className="w-32">
            <Segmented
              value={currency}
              onChange={setCurrency}
              items={[
                ['THB', '฿ บาท'],
                ['USD', '$'],
              ]}
            />
          </div>
        </div>
        <div className="mt-1.5 flex gap-1.5">
          {(currency === 'THB' ? [1000, 3000, 5000, 10000] : [50, 100, 200, 500]).map((v) => (
            <button key={v} className="min-h-8 flex-1 rounded-lg bg-panel2 text-xs font-medium" onClick={() => setAmount(String(v))}>
              {v.toLocaleString('en-US')}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className="label">ความถี่</span>
        <Segmented
          value={frequency}
          onChange={(f) => {
            setFrequency(f);
            setDay(f === 'weekly' ? 1 : Math.min(28, Number(today.slice(8, 10))));
          }}
          items={[
            ['monthly', 'ทุกเดือน'],
            ['weekly', 'ทุกสัปดาห์'],
          ]}
        />
        <div className="mt-2">
          {frequency === 'monthly' ? (
            <select className="field" value={day} onChange={(e) => setDay(Number(e.target.value))} aria-label="วันที่">
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  วันที่ {d} ของทุกเดือน
                </option>
              ))}
              <option value={31}>วันสุดท้ายของเดือน</option>
            </select>
          ) : (
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAYS.map((w, i) => (
                <button key={w} className={`min-h-10 rounded-lg text-xs font-semibold ${day === i ? 'bg-fg text-bg' : 'bg-panel2 text-muted'}`} onClick={() => setDay(i)}>
                  {w.slice(0, w === 'พฤหัสบดี' ? 3 : 2)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0">
          <span className="label">เตือนตอน</span>
          <input type="time" className="field" value={remindTime} onChange={(e) => setRemindTime(e.target.value || '09:00')} />
        </label>
        <label className="min-w-0">
          <span className="label">เริ่มวันที่</span>
          <input type="date" className="field" value={startDate} onChange={(e) => setStartDate(e.target.value || today)} />
        </label>
      </div>
      <p className="-mt-2 text-xs text-muted">ถึงวันแล้วยังไม่ได้ซื้อ จะเตือนซ้ำทุกวันเวลานี้ จนกว่าจะบันทึกการซื้อหรือกดข้ามรอบ</p>
      {symbol && <ReturnPicker symbol={symbol} value={expectedReturn} onChange={setExpectedReturn} />}
      {valid && (
        <div>
          <SectionHead>ถ้าทำตามแผนนี้</SectionHead>
          <DcaForecast plan={{ amount: amt, currency, frequency, expectedReturn }} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-ghost" onClick={onDone}>
          ยกเลิก
        </button>
        <button className="btn-primary" disabled={!valid} onClick={save}>
          {initial ? 'บันทึก' : 'เริ่มแผน DCA'}
        </button>
      </div>
    </div>
  );
}

/* ───────────── plan detail ───────────── */

function useDcaProgress(plan: DcaPlan) {
  const trades = usePortfolio((s) => s.trades);
  const quotes = useUi((s) => s.quotes);
  return useMemo(() => {
    const mine = trades.filter((t) => !t.deletedAt && t.type === 'buy' && t.tags?.includes(BUY_TAG(plan.id)));
    const qty = mine.reduce((a, t) => a + t.qty, 0);
    const cost = mine.reduce((a, t) => a + t.qty * t.price + t.fee, 0);
    const price = quotes[plan.symbol]?.price;
    return { rounds: mine.length, qty, cost, value: price != null ? qty * price : null };
  }, [trades, quotes, plan.id, plan.symbol]);
}

export function DcaPlanSheet({ plan, onClose, onEdit, onBuy }: { plan: DcaPlan; onClose: () => void; onEdit: () => void; onBuy: (round: string) => void }) {
  const tz = useSettings((s) => s.timezone);
  const today = todayIso(tz);
  const ccy = useCcy();
  const thb = useUsdThb();
  const { rows } = usePortfolioView();
  const prog = useDcaProgress(plan);
  const [del, setDel] = useState(false);
  const pending = pendingRound(plan, today);
  const holding = rows.find((r) => r.symbol === plan.symbol);
  const rate = plan.currency === 'THB' ? (thb ?? 0) : 1;
  const usd = (v: number) => ccy(v, 'USD');

  return (
    <BottomSheet title={`DCA ${shortName(plan.symbol)}`} onClose={onClose} tall>
      <div className="flex items-end justify-between">
        <div>
          <div className="num text-[26px] leading-tight font-bold">{ccy(plan.amount, plan.currency, true)}</div>
          <div className="text-sm text-muted">{scheduleText(plan)} · เตือน {plan.remindTime} น. ทุกวันจนกว่าจะซื้อ</div>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${plan.active ? 'bg-up/15 text-up' : 'bg-panel2 text-muted'}`}>{plan.active ? 'กำลังทำ' : 'พักไว้'}</span>
      </div>

      {pending ? (
        <div className="mt-3 flex items-center gap-2 rounded-2xl bg-accent/15 p-3">
          <span className="flex-1 text-sm">
            ถึงรอบ <b>{fmtDateTh(pending)}</b> แล้ว
          </span>
          <button className="btn-primary min-h-10 px-3 text-sm" onClick={() => onBuy(pending)}>
            บันทึกการซื้อ
          </button>
        </div>
      ) : (
        plan.active && <div className="mt-3 rounded-2xl bg-panel2 p-3 text-sm">รอบถัดไป {fmtDateTh(nextDue(plan, today))}</div>
      )}

      <div className="mt-3 grid grid-cols-3 gap-2 rounded-2xl bg-panel2 p-3">
        <div>
          <div className="text-xs text-muted">ซื้อแล้ว</div>
          <div className="num font-semibold">{prog.rounds} รอบ</div>
        </div>
        <div>
          <div className="text-xs text-muted">ลงไป</div>
          <div className="num font-semibold">{usd(prog.cost)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">มูลค่าตอนนี้</div>
          <div className={`num font-semibold ${!prog.rounds || prog.value == null ? '' : prog.value >= prog.cost ? 'text-up' : 'text-down'}`}>
            {prog.value == null || !prog.rounds ? '—' : usd(prog.value)}
            {prog.value != null && prog.cost > 0 && <span className="block text-[11px]">{fmtPct((prog.value / prog.cost - 1) * 100)}</span>}
          </div>
        </div>
      </div>
      {prog.rounds > 0 && <p className="mt-1 text-[11px] text-muted">มี {fmtQty(+prog.qty.toFixed(6))} หน่วยจากแผนนี้</p>}

      <SectionHead>คาดการณ์ถ้าทำต่อ</SectionHead>
      <ReturnPicker symbol={plan.symbol} value={plan.expectedReturn} onChange={(v) => useDca.getState().update(plan.id, { expectedReturn: v })} />
      <div className="mt-3">
        <DcaForecast plan={plan} startValue={holding && rate ? holding.value * rate : 0} startInvested={holding && rate ? holding.cost * rate : 0} />
      </div>
      {holding && <p className="mt-1 text-[11px] text-muted">เริ่มจาก {shortName(plan.symbol)} ที่ถืออยู่ตอนนี้ แล้วซื้อเพิ่มตามแผน</p>}

      <div className="mt-4 rounded-2xl bg-panel2 px-3">
        <Switch label="เปิดใช้แผนนี้" hint="ปิด = พักไว้ ไม่เตือน" on={plan.active} set={(v) => useDca.getState().update(plan.id, { active: v })} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button className="btn-ghost" onClick={onEdit}>
          <Icon name="pencil" size={18} /> แก้ไข
        </button>
        <button className="btn-danger" onClick={() => setDel(true)}>
          <Icon name="trash" size={18} /> ลบแผน
        </button>
      </div>
      {del && (
        <Confirm
          text="ลบแผน DCA นี้? รายการซื้อที่บันทึกไว้ยังอยู่"
          onNo={() => setDel(false)}
          onYes={() => {
            useDca.getState().remove(plan.id);
            setDel(false);
            onClose();
          }}
        />
      )}
    </BottomSheet>
  );
}

/* ───────────── list + due cards ───────────── */

/** "ถึงรอบ DCA" cards at the top of the portfolio. */
export function DcaDueCards({ onBuy }: { onBuy: (plan: DcaPlan, round: string) => void }) {
  const plans = useDca((s) => s.plans);
  const tz = useSettings((s) => s.timezone);
  const ccy = useCcy();
  const today = todayIso(tz);
  const due = plans.filter((p) => !p.deletedAt).map((p) => [p, pendingRound(p, today)] as const).filter(([, r]) => r);
  if (!due.length) return null;
  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-accent/50 bg-accent/10">
      {due.map(([p, round], i) => (
        <div key={p.id} className={`flex items-center gap-3 px-3 py-2.5 ${i ? 'border-t border-accent/25' : ''}`}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent">
            <Icon name="calc" size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold">
              DCA {shortName(p.symbol)}
            </div>
            <div className="num truncate text-xs text-muted">
              {ccy(p.amount, p.currency, true)} ·{' '}
              {daysLate(round!, today) > 0 ? <span className="text-accent-ink">เลยมา {daysLate(round!, today)} วัน</span> : 'ถึงรอบวันนี้'}
            </div>
          </div>
          <button
            className="tap shrink-0 px-1 text-xs text-muted"
            onClick={() => {
              useDca.getState().markDone(p.id, round!);
              toast('ข้ามรอบนี้แล้ว', 'info', 1800);
            }}
          >
            ข้าม
          </button>
          <button className="btn-primary min-h-10 shrink-0 px-3 text-sm" onClick={() => onBuy(p, round!)}>
            บันทึกซื้อ
          </button>
        </div>
      ))}
    </div>
  );
}

function PlanCard({ plan, onOpen }: { plan: DcaPlan; onOpen: () => void }) {
  const tz = useSettings((s) => s.timezone);
  const ccy = useCcy();
  const today = todayIso(tz);
  const prog = useDcaProgress(plan);
  const pending = pendingRound(plan, today);
  const yearEnd = projectDca({ amount: plan.amount, periods: perYear(plan), perYear: perYear(plan), annualReturnPct: plan.expectedReturn });
  return (
    <button className="w-full rounded-2xl bg-panel p-4 text-left" onClick={onOpen}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[17px] font-bold">{shortName(plan.symbol)}</div>
          <div className="text-sm text-muted">
            {ccy(plan.amount, plan.currency, true)} · {scheduleText(plan)}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
            !plan.active ? 'bg-panel2 text-muted' : pending ? 'bg-accent text-on-accent' : 'bg-panel2 text-fg'
          }`}
        >
          {!plan.active ? 'พักไว้' : pending ? 'ถึงรอบแล้ว' : `รอบถัดไป ${fmtDateTh(nextDue(plan, today))}`}
        </span>
      </div>
      <div className="num mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-sm">
        <div>
          <div className="text-xs text-muted">ซื้อไปแล้ว</div>
          {prog.rounds} รอบ
        </div>
        <div>
          <div className="text-xs text-muted">ครบ 1 ปีคาดว่าได้ ({plan.expectedReturn}%)</div>
          {ccy(yearEnd[yearEnd.length - 1].value, plan.currency)}
          <span className="text-xs text-muted"> จาก {ccy(yearEnd[yearEnd.length - 1].invested, plan.currency)}</span>
        </div>
      </div>
    </button>
  );
}

export function DcaTab({ onBuy, openId, onOpened }: { onBuy: (plan: DcaPlan, round: string) => void; openId?: string | null; onOpened?: () => void }) {
  const plans = useDca((s) => s.plans);
  const live = useMemo(() => plans.filter((p) => !p.deletedAt), [plans]);
  const ccy = useCcy();
  const [form, setForm] = useState<{ plan?: DcaPlan } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  // opened from a reminder notification
  useEffect(() => {
    if (openId) {
      setOpen(openId);
      onOpened?.();
    }
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  const openPlan = live.find((p) => p.id === open);
  const thbMonthly = live.filter((p) => p.active && p.currency === 'THB').reduce((a, p) => a + monthlyOf(p), 0);
  const usdMonthly = live.filter((p) => p.active && p.currency === 'USD').reduce((a, p) => a + monthlyOf(p), 0);

  return (
    <div>
      {!live.length ? (
        <div className="rounded-[20px] bg-panel p-5">
          <div className="text-lg font-bold">ลงทุนสม่ำเสมอด้วย DCA</div>
          <p className="mt-1 text-sm text-muted">ตั้งว่าจะซื้อตัวไหน ครั้งละเท่าไหร่ ทุกเดือนหรือทุกสัปดาห์ แอปจะเตือนเมื่อถึงวัน คำนวณจำนวนหุ้นให้ และแสดงภาพคาดการณ์ว่าอีก 1–10 ปีจะโตไปแค่ไหน</p>
          <button className="btn-primary mt-4 w-full" onClick={() => setForm({})}>
            <Icon name="plus" size={18} /> ตั้งแผน DCA แรก
          </button>
        </div>
      ) : (
        <>
          <div className="mb-3 flex items-center gap-2">
            <div className="flex-1 text-sm text-muted">
              ลงเฉลี่ยเดือนละ{' '}
              <b className="num text-fg">
                {[thbMonthly ? ccy(thbMonthly, 'THB') : '', usdMonthly ? ccy(usdMonthly, 'USD') : ''].filter(Boolean).join(' + ') || '—'}
              </b>
            </div>
            <button className="btn-primary min-h-10 px-3 text-sm" onClick={() => setForm({})}>
              <Icon name="plus" size={16} /> เพิ่มแผน
            </button>
          </div>
          <div className="space-y-2">
            {live.map((p) => (
              <PlanCard key={p.id} plan={p} onOpen={() => setOpen(p.id)} />
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">เตือนเข้ามือถือได้เมื่อเข้าสู่ระบบและเปิดการแจ้งเตือนในหน้าตั้งค่า</p>
        </>
      )}
      {openPlan && !form && (
        <DcaPlanSheet
          plan={openPlan}
          onClose={() => setOpen(null)}
          onEdit={() => setForm({ plan: openPlan })}
          onBuy={(round) => {
            setOpen(null);
            onBuy(openPlan, round);
          }}
        />
      )}
      {form && (
        <BottomSheet title={form.plan ? 'แก้ไขแผน DCA' : 'ตั้งแผน DCA'} onClose={() => setForm(null)} tall>
          <DcaForm initial={form.plan} onDone={() => setForm(null)} />
        </BottomSheet>
      )}
    </div>
  );
}

/** DCA reminders, listed on the Alerts page next to price alerts. Tap → the plan in พอร์ต. */
export function DcaReminderList() {
  const plans = useDca((s) => s.plans);
  const tz = useSettings((s) => s.timezone);
  const ccy = useCcy();
  const today = todayIso(tz);
  const live = plans.filter((p) => !p.deletedAt && p.active);
  if (!live.length) return null;
  return (
    <div className="mb-4">
      <SectionHead>เตือนรอบ DCA</SectionHead>
      <div className="divide-y divide-line rounded-2xl bg-panel px-3">
        {live.map((p) => {
          const round = pendingRound(p, today);
          const late = round ? daysLate(round, today) : 0;
          return (
            <button key={p.id} className="flex min-h-[58px] w-full items-center gap-3 text-left" onClick={() => useUi.getState().open('portfolio', { dca: p.id })}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-panel2">
                <Icon name="calc" size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {shortName(p.symbol)} <span className="num font-normal text-muted">{ccy(p.amount, p.currency, true)}</span>
                </span>
                <span className="block truncate text-xs text-muted">
                  {scheduleText(p)} · {p.remindTime} น.
                </span>
              </span>
              <span className={`shrink-0 text-xs font-medium ${round ? 'text-accent-ink' : 'text-muted'}`}>
                {round ? (late ? `ค้าง ${late} วัน` : 'วันนี้') : `ถัดไป ${fmtDateTh(nextDue(p, today))}`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
