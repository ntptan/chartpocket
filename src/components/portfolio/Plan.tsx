import { useMemo, useState } from 'react';
import { useSettings } from '../../store/settingsStore';
import { useDca } from '../../store/dcaStore';
import { useMoney, usePortfolioView, useUsdThb } from '../../lib/hooks/usePortfolioView';
import { monthsToGoal, projectDividends, requiredMonthly, symbolYear } from '../../lib/portfolio/plan';
import { fmtDateTh, fmtMoney, fmtMonthTh, pnlClass, todayIso } from '../../lib/format';
import { shortName } from '../../lib/data/symbols';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';
import { rebalance } from '../../lib/portfolio/rebalance';
import { useUpcomingEvents } from '../../lib/data/events';

const monthsUntil = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date();
  return (y - d.getFullYear()) * 12 + (m - 1 - d.getMonth());
};
const yearsText = (m: number) => (m < 12 ? `${m} เดือน` : `${Math.floor(m / 12)} ปี${m % 12 ? ` ${m % 12} เดือน` : ''}`);

/** DCA plans as dollars a month */
function useDcaMonthlyUsd(): number {
  const plans = useDca((s) => s.plans);
  const thb = useUsdThb();
  return useMemo(
    () =>
      plans
        .filter((p) => p.active && !p.deletedAt)
        .reduce((a, p) => {
          const usd = p.currency === 'USD' ? p.amount : thb ? p.amount / thb : 0;
          return a + (p.frequency === 'weekly' ? (usd * 52) / 12 : usd);
        }, 0),
    [plans, thb],
  );
}

function GoalEditor({ onClose }: { onClose: () => void }) {
  const goal = useSettings((s) => s.goal);
  const ccy = useSettings((s) => s.displayCcy);
  const [amount, setAmount] = useState(goal ? String(goal.amount) : '');
  const [currency, setCurrency] = useState<'USD' | 'THB'>(goal?.currency ?? ccy);
  const [date, setDate] = useState(goal?.date ?? `${new Date().getFullYear() + 5}-12`);
  const [ret, setRet] = useState(String(goal?.returnPct ?? 7));
  const ok = Number(amount) > 0 && /^\d{4}-\d{2}$/.test(date) && monthsUntil(date) > 0;
  return (
    <BottomSheet title="เป้าหมายพอร์ต" onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label>
            <span className="label">อยากให้พอร์ตมีมูลค่า</span>
            <input className="field num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="เช่น 1000000" />
          </label>
          <label>
            <span className="label">สกุลเงิน</span>
            <select className="field" value={currency} onChange={(e) => setCurrency(e.target.value as 'USD' | 'THB')}>
              <option value="THB">บาท</option>
              <option value="USD">ดอลลาร์</option>
            </select>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">ภายในเดือน</span>
            <input className="field" type="month" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            <span className="label">ผลตอบแทนที่คาด %/ปี</span>
            <input className="field num" inputMode="decimal" value={ret} onChange={(e) => setRet(e.target.value)} />
          </label>
        </div>
        <p className="text-xs text-muted">ใช้คำนวณว่าต้องลงเงินเดือนละเท่าไร — เป็นการประมาณ ผลตอบแทนจริงขึ้นลงได้</p>
        <div className="grid grid-cols-2 gap-2 pt-1">
          {goal ? (
            <button
              className="btn-ghost"
              onClick={() => {
                useSettings.getState().set({ goal: null });
                onClose();
              }}
            >
              ลบเป้าหมาย
            </button>
          ) : (
            <button className="btn-ghost" onClick={onClose}>
              ยกเลิก
            </button>
          )}
          <button
            className="btn-primary disabled:opacity-40"
            disabled={!ok}
            onClick={() => {
              useSettings.getState().set({ goal: { amount: Number(amount), currency, date, returnPct: Number(ret) || 0 } });
              onClose();
            }}
          >
            บันทึก
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

/** Progress to the goal, the saving it needs a month, and where the DCA plans get you. */
export function GoalCard({ compact = false }: { compact?: boolean }) {
  const goal = useSettings((s) => s.goal);
  const hide = useSettings((s) => s.hideAmounts);
  const { totals } = usePortfolioView();
  const thb = useUsdThb();
  const dcaUsd = useDcaMonthlyUsd();
  const [edit, setEdit] = useState(false);
  if (!goal)
    return compact ? null : (
      <>
        <button className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-dashed border-line px-4 text-left text-sm text-muted" onClick={() => setEdit(true)}>
          <Icon name="target" size={18} /> ตั้งเป้าหมายพอร์ต เช่น มี 1 ล้านบาทภายในปี {new Date().getFullYear() + 5}
        </button>
        {edit && <GoalEditor onClose={() => setEdit(false)} />}
      </>
    );
  // everything in the goal's currency
  const rate = goal.currency === 'THB' ? thb : 1;
  if (!rate) return null;
  const now = totals.value * rate;
  const left = monthsUntil(goal.date);
  const need = requiredMonthly(now, goal.amount, left, goal.returnPct);
  const dca = dcaUsd * rate;
  const eta = dca > 0 ? monthsToGoal(now, dca, goal.amount, goal.returnPct) : null;
  const pct = Math.min(100, (now / goal.amount) * 100);
  const m = (v: number) => (hide ? '••••' : fmtMoney(v, goal.currency));
  return (
    <section className={`rounded-[22px] bg-panel p-4 ${compact ? 'mt-3' : ''}`}>
      <button className="flex w-full items-center gap-2 text-left" onClick={() => setEdit(true)} aria-label="แก้เป้าหมายพอร์ต">
        <Icon name="target" size={18} className="text-accent-ink" />
        <span className="flex-1 font-semibold">
          เป้า {m(goal.amount)} <span className="font-normal text-muted">ภายใน {fmtMonthTh(goal.date)}</span>
        </span>
        <Icon name="pencil" size={15} className="text-muted" />
      </button>
      <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-panel2">
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <div className="num mt-1.5 flex justify-between text-xs text-muted">
        <span>
          ตอนนี้ {m(now)} · {pct.toFixed(1)}%
        </span>
        <span>{left > 0 ? `เหลือ ${yearsText(left)}` : 'ถึงกำหนดแล้ว'}</span>
      </div>
      {now >= goal.amount ? (
        <p className="mt-2 text-sm font-semibold text-up">ถึงเป้าแล้ว 🎉</p>
      ) : left > 0 ? (
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-xl bg-panel2 p-2.5">
            <div className="text-xs text-muted">ต้องลงเพิ่มเดือนละ</div>
            <div className="num font-semibold">{m(need)}</div>
          </div>
          <div className="rounded-xl bg-panel2 p-2.5">
            <div className="text-xs text-muted">ตามแผน DCA ตอนนี้</div>
            <div className="num font-semibold">{dca > 0 ? `${m(dca)}/เดือน` : 'ยังไม่มีแผน'}</div>
            {dca > 0 && (
              <div className={`text-[11px] ${eta != null && eta <= left ? 'text-up' : 'text-down'}`}>
                {eta == null ? 'ไม่ถึงเป้า' : eta <= left ? `ถึงเป้าใน ~${yearsText(eta)}` : `ถึงใน ~${yearsText(eta)} (ช้ากว่าเป้า)`}
              </div>
            )}
          </div>
        </div>
      ) : null}
      {edit && <GoalEditor onClose={() => setEdit(false)} />}
    </section>
  );
}

/** Dividends expected in the next 12 months, from the ones recorded, month by month. */
export function DividendCalendar() {
  const { res, usdTrades } = usePortfolioView();
  const money = useMoney();
  const tz = useSettings((s) => s.timezone);
  const list = useMemo(() => {
    const held: Record<string, number> = {};
    for (const [s, h] of Object.entries(res.holdings)) held[s] = h.qty;
    return projectDividends(usdTrades, held, todayIso(tz), 12);
  }, [usdTrades, res, tz]);
  if (!list.length)
    return <p className="rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">บันทึกปันผลของหุ้นที่ถืออย่างน้อย 2 ครั้ง แอปจะคาดรอบจ่ายครั้งถัดไปให้</p>;
  const months = new Map<string, typeof list>();
  for (const d of list) months.set(d.date.slice(0, 7), [...(months.get(d.date.slice(0, 7)) ?? []), d]);
  const total = list.reduce((a, d) => a + d.amount, 0);
  return (
    <div>
      <p className="mb-2 text-sm">
        คาดว่าจะได้ปันผลอีก <b className="num">{money(total)}</b> ใน 12 เดือน <span className="text-xs text-muted">(ก่อนหักภาษี · คาดจากรอบที่บันทึกไว้)</span>
      </p>
      <ul className="space-y-2">
        {[...months.entries()].map(([ym, ds]) => (
          <li key={ym} className="rounded-xl bg-panel p-3">
            <div className="mb-1 flex justify-between text-xs text-muted">
              <span className="font-semibold text-fg">{fmtMonthTh(ym)}</span>
              <span className="num">{money(ds.reduce((a, d) => a + d.amount, 0))}</span>
            </div>
            {ds.map((d) => (
              <div key={d.symbol + d.date} className="num flex min-h-8 items-center gap-2 text-sm">
                <span className="w-16 text-xs text-muted">{fmtDateTh(d.date)}</span>
                <span className="flex-1 font-medium">{shortName(d.symbol)}</span>
                <span className="text-xs text-muted">${d.perShare.toFixed(d.perShare < 1 ? 4 : 2)}/หุ้น</span>
                <span className="w-20 text-right font-semibold">{money(d.amount)}</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One year symbol by symbol, with a CSV for the tax notes. */
export function YearDetail({ year }: { year: string }) {
  const { res } = usePortfolioView();
  const rows = useMemo(() => symbolYear(res, year), [res, year]);
  const download = () => {
    const head = ['symbol', 'sells', 'realized_pnl_usd', 'realized_pnl_thb', 'dividends_usd', 'dividend_tax_usd'];
    const lines = [head.join(','), ...rows.map((r) => [shortName(r.symbol), r.sells, r.pnl.toFixed(2), r.pnlThb == null ? '' : r.pnlThb.toFixed(2), r.dividends.toFixed(2), r.dividendTax.toFixed(2)].join(','))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
    a.download = `chartpocket-${year}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  if (!rows.length) return null;
  return (
    <div className="mt-3 border-t border-line pt-2">
      <ul>
        {rows.map((r) => (
          <li key={r.symbol} className="num flex min-h-9 items-center gap-2 text-sm">
            <span className="flex-1 font-medium">{shortName(r.symbol)}</span>
            {r.sells > 0 && (
              <span className={pnlClass(r.pnl)}>
                {r.pnl >= 0 ? '+' : ''}
                {fmtMoney(r.pnl)}
              </span>
            )}
            {r.dividends > 0 && <span className="text-xs text-muted">ปันผล {fmtMoney(r.dividends)}</span>}
          </li>
        ))}
      </ul>
      <button className="mt-1 flex min-h-10 items-center gap-1.5 text-sm font-medium text-accent-ink" onClick={download}>
        <Icon name="download" size={16} /> ดาวน์โหลด CSV ปี {year}
      </button>
    </div>
  );
}

const pctIn = (v: string) => {
  const n = Number(v);
  return v.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};

function TargetEditor({ onClose }: { onClose: () => void }) {
  const { rows } = usePortfolioView();
  const plans = useDca((s) => s.plans);
  const saved = useSettings((s) => s.targets);
  const savedDrift = useSettings((s) => s.targetDrift);
  // holdings, DCA plans and earlier targets, biggest holding first
  const symbols = useMemo(
    () => [...new Set([...rows.map((r) => r.symbol), ...plans.filter((p) => !p.deletedAt && p.active).map((p) => p.symbol), ...Object.keys(saved)])],
    [rows, plans, saved],
  );
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(symbols.map((s) => [s, saved[s] != null ? String(saved[s]) : ''])));
  const [drift, setDrift] = useState(String(savedDrift));
  const sum = symbols.reduce((a, s) => a + (pctIn(vals[s] ?? '') ?? 0), 0);
  const bad = symbols.some((s) => (vals[s] ?? '').trim() !== '' && pctIn(vals[s]) == null);
  const driftN = Number(drift);
  const ok = !bad && Math.abs(sum - 100) < 0.05 && driftN > 0 && driftN <= 50;
  const fill = (f: (s: string) => number) => setVals(Object.fromEntries(symbols.map((s) => [s, String(+f(s).toFixed(1))])));
  return (
    <BottomSheet title="สัดส่วนเป้าหมาย" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-muted">ตั้งว่าแต่ละตัวควรเป็นกี่ % ของพอร์ต แอปจะบอกว่าเงินรอบหน้าควรลงตัวไหน (ไม่ต้องขาย) และเตือนบนหน้าพอร์ตเมื่อเพี้ยน</p>
        <div className="flex flex-wrap gap-1.5">
          <button className="min-h-9 rounded-full bg-panel2 px-3 text-xs font-medium" onClick={() => fill((s) => rows.find((r) => r.symbol === s)?.weight ?? 0)}>
            ตามสัดส่วนตอนนี้
          </button>
          <button className="min-h-9 rounded-full bg-panel2 px-3 text-xs font-medium" onClick={() => fill(() => 100 / symbols.length)}>
            เท่ากันทุกตัว
          </button>
          <button className="min-h-9 rounded-full bg-panel2 px-3 text-xs font-medium" onClick={() => setVals({})}>
            ล้าง
          </button>
        </div>
        {symbols.length === 0 && <p className="text-sm text-muted">ยังไม่มีหุ้นในพอร์ต / แผน DCA</p>}
        <div className="divide-y divide-line rounded-xl bg-panel2 px-3">
          {symbols.map((s) => (
            <label key={s} className="flex min-h-12 items-center gap-3">
              <span className="flex-1 font-medium">{shortName(s)}</span>
              <span className="num w-16 text-right text-xs text-muted">ตอนนี้ {(rows.find((r) => r.symbol === s)?.weight ?? 0).toFixed(0)}%</span>
              <input
                className="field num w-20! text-right"
                inputMode="decimal"
                aria-label={`เป้า ${shortName(s)} %`}
                placeholder="0"
                value={vals[s] ?? ''}
                onChange={(e) => setVals({ ...vals, [s]: e.target.value.replace(',', '.') })}
              />
              <span className="text-sm text-muted">%</span>
            </label>
          ))}
        </div>
        <p className={`num text-sm ${ok || bad ? '' : 'text-accent-ink'}`}>
          {bad ? <span className="text-down">ใส่ตัวเลข 0–100</span> : Math.abs(sum - 100) < 0.05 ? 'รวม 100% พอดี' : sum < 100 ? `รวม ${+sum.toFixed(1)}% · เหลืออีก ${+(100 - sum).toFixed(1)}%` : `รวม ${+sum.toFixed(1)}% · เกิน ${+(sum - 100).toFixed(1)}%`}
        </p>
        <label className="flex items-center gap-3">
          <span className="flex-1 text-sm">เตือนเมื่อเพี้ยนเกิน</span>
          <input className="field num w-20! text-right" inputMode="decimal" value={drift} onChange={(e) => setDrift(e.target.value)} aria-label="เตือนเมื่อเพี้ยนเกิน %" />
          <span className="text-sm text-muted">%</span>
        </label>
        <div className="grid grid-cols-2 gap-2 pt-1">
          {Object.keys(saved).length ? (
            <button
              className="btn-ghost"
              onClick={() => {
                useSettings.getState().set({ targets: {} });
                onClose();
              }}
            >
              ลบเป้าสัดส่วน
            </button>
          ) : (
            <button className="btn-ghost" onClick={onClose}>
              ยกเลิก
            </button>
          )}
          <button
            className="btn-primary disabled:opacity-40"
            disabled={!ok}
            onClick={() => {
              const targets: Record<string, number> = {};
              for (const s of symbols) {
                const v = pctIn(vals[s] ?? '');
                if (v) targets[s] = v;
              }
              useSettings.getState().set({ targets, targetDrift: driftN });
              onClose();
            }}
          >
            บันทึก
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

/** Now vs target per holding, and how to split the next money so the mix moves back (buy only). */
export function TargetCard({ compact = false }: { compact?: boolean }) {
  const targets = useSettings((s) => s.targets);
  const limit = useSettings((s) => s.targetDrift);
  const ccy = useSettings((s) => s.displayCcy);
  const { rows } = usePortfolioView();
  const money = useMoney();
  const thb = useUsdThb();
  const dcaUsd = useDcaMonthlyUsd();
  const [edit, setEdit] = useState(false);
  const [open, setOpen] = useState(false);
  const useThb = ccy === 'THB' && !!thb;
  const [cash, setCash] = useState<string | null>(null);
  const cashDefault = dcaUsd > 0 ? String(Math.round(useThb ? dcaUsd * thb! : dcaUsd)) : '';
  const cashText = cash ?? cashDefault;
  const cashUsd = (Number(cashText) || 0) / (useThb ? thb! : 1);
  const has = Object.keys(targets).length > 0;
  const plan = useMemo(() => rebalance(rows, targets, cashUsd), [rows, targets, cashUsd]);

  if (compact) {
    if (!has || plan.drift < limit) return null;
    return (
      <>
        <button className="mt-3 flex min-h-12 w-full items-center gap-2 rounded-2xl bg-accent/10 px-4 text-left text-sm" onClick={() => setOpen(true)}>
          <Icon name="target" size={18} className="text-accent-ink" />
          <span className="flex-1">
            สัดส่วนเพี้ยนจากเป้า <b className="num">{plan.drift.toFixed(1)}%</b> · ดูว่าควรซื้ออะไร
          </span>
          <Icon name="next" size={16} className="text-muted" />
        </button>
        {open && (
          <BottomSheet title="สัดส่วนเป้าหมาย" onClose={() => setOpen(false)}>
            <TargetCard />
          </BottomSheet>
        )}
      </>
    );
  }
  if (!has)
    return (
      <>
        <button className="flex min-h-12 w-full items-center gap-2 rounded-2xl border border-dashed border-line px-4 text-left text-sm text-muted" onClick={() => setEdit(true)}>
          <Icon name="target" size={18} /> ตั้งสัดส่วนเป้าหมาย เช่น หุ้น US 60% · คริปโต 40%
        </button>
        {edit && <TargetEditor onClose={() => setEdit(false)} />}
      </>
    );
  const shown = plan.rows.filter((r) => r.target > 0 || r.value > 0);
  return (
    <section className="rounded-[22px] bg-panel p-4">
      <button className="flex w-full items-center gap-2 text-left" onClick={() => setEdit(true)} aria-label="แก้สัดส่วนเป้าหมาย">
        <span className="flex-1 text-sm">
          เพี้ยนสูงสุด <b className={`num ${plan.drift >= limit ? 'text-accent-ink' : ''}`}>{plan.drift.toFixed(1)}%</b> <span className="text-muted">(เตือนเมื่อเกิน {limit}%)</span>
        </span>
        <Icon name="pencil" size={15} className="text-muted" />
      </button>
      <ul className="mt-3 space-y-2.5">
        {shown.map((r) => (
          <li key={r.symbol}>
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium">{shortName(r.symbol)}</span>
              <span className="num text-xs text-muted">
                ตอนนี้ <b className={Math.abs(r.now - r.target) >= limit ? 'text-accent-ink' : 'text-fg'}>{r.now.toFixed(1)}%</b> · เป้า {r.target}%
              </span>
            </div>
            <div className="relative mt-1 h-2 rounded-full bg-panel2">
              <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.min(100, r.now)}%` }} />
              <div className="absolute -top-1 h-4 w-0.5 rounded bg-fg" style={{ left: `calc(${Math.min(100, r.target)}% - 1px)` }} aria-hidden />
            </div>
          </li>
        ))}
      </ul>
      <label className="mt-4 flex items-center gap-2">
        <span className="flex-1 text-sm">เงินที่จะลงรอบนี้ ({useThb ? '฿' : '$'})</span>
        <input className="field num w-32! text-right" inputMode="decimal" placeholder="0" value={cashText} onChange={(e) => setCash(e.target.value.replace(/,/g, ''))} aria-label="เงินที่จะลงรอบนี้" />
      </label>
      {dcaUsd > 0 && cash == null && <p className="mt-1 text-xs text-muted">ค่าเริ่มต้น = แผน DCA ต่อเดือน</p>}
      {cashUsd > 0 && (
        <div className="mt-2 rounded-xl bg-panel2 p-3">
          <div className="mb-1 text-xs text-muted">แนะนำให้ซื้อ (ไม่ต้องขาย)</div>
          {plan.rows.filter((r) => r.buy > 0.005).length ? (
            plan.rows
              .filter((r) => r.buy > 0.005)
              .map((r) => (
                <div key={r.symbol} className="num flex justify-between py-0.5 text-sm">
                  <span>{shortName(r.symbol)}</span>
                  <b>{money(r.buy)}</b>
                </div>
              ))
          ) : (
            <p className="text-sm text-muted">ทุกตัวอยู่ที่เป้าหรือเกินแล้ว</p>
          )}
        </div>
      )}
      {edit && <TargetEditor onClose={() => setEdit(false)} />}
    </section>
  );
}

/** Next earnings and ex-dividend dates of the stocks held (Yahoo), 90 days ahead. */
export function EventsCalendar() {
  const { rows } = usePortfolioView();
  const tz = useSettings((s) => s.timezone);
  const money = useMoney();
  const today = todayIso(tz);
  const stocks = useMemo(() => rows.filter((r) => r.category !== 'crypto').map((r) => r.symbol).sort(), [rows]);
  const { list, loading } = useUpcomingEvents(stocks, today);
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + 90 * 86_400_000).toISOString().slice(0, 10);
  const soon = list.filter((e) => e.date <= until);
  if (!stocks.length) return <p className="rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">ถือหุ้น US / หุ้นไทย แล้วแอปจะบอกวันประกาศงบและวันขึ้น XD ให้</p>;
  if (!soon.length) return <p className="rounded-xl bg-panel px-3 py-3 text-sm text-muted">{loading ? 'กำลังโหลด…' : 'ไม่มีงบ / XD ใน 90 วันข้างหน้า'}</p>;
  return (
    <div>
      <ul className="divide-y divide-line rounded-xl bg-panel px-3">
        {soon.map((e) => {
          const r = rows.find((x) => x.symbol === e.symbol);
          const get = e.kind === 'exdiv' && e.amount && r ? e.amount * r.h.qty * r.fx : null;
          return (
            <li key={`${e.symbol}${e.kind}`} className="flex min-h-12 items-center gap-3 py-2">
              <span className="num w-16 shrink-0 text-sm text-muted">{fmtDateTh(e.date).replace(/ \d+$/, '')}</span>
              <span className="min-w-0 flex-1">
                <b>{shortName(e.symbol)}</b> {e.kind === 'earnings' ? 'ประกาศงบ' : 'ขึ้น XD'}
                {e.est && <span className="text-xs text-muted"> (ประมาณ)</span>}
              </span>
              {get != null && <span className="num text-sm text-muted">≈ {money(get)}</span>}
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-xs text-muted">ต้องถือหุ้นก่อนวัน XD จึงได้ปันผลรอบนั้น · ยอดปันผลคาดจากรอบล่าสุด ก่อนหักภาษี · เปิดแจ้งเตือน "สรุปพอร์ตทุกเช้า" แล้วจะบอกล่วงหน้า 1 วัน</p>
    </div>
  );
}
