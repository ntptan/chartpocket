import { useMemo, useState } from 'react';
import { useSettings } from '../../store/settingsStore';
import { usePortfolio } from '../../store/portfolioStore';
import { useDca } from '../../store/dcaStore';
import { useMoney, usePortfolioView, useUsdThb } from '../../lib/hooks/usePortfolioView';
import { monthsToGoal, projectDividends, requiredMonthly, symbolYear } from '../../lib/portfolio/plan';
import { fmtDateTh, fmtMoney, fmtMonthTh, pnlClass } from '../../lib/format';
import { shortName } from '../../lib/data/symbols';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';

const today = () => new Date().toISOString().slice(0, 10);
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
                {eta == null ? 'ไม่ถึงเป้า' : eta <= left ? `ถึงเป้าใน ~${yearsText(eta)} ✓` : `ถึงใน ~${yearsText(eta)} (ช้ากว่าเป้า)`}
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
  const trades = usePortfolio((s) => s.trades);
  const { res } = usePortfolioView();
  const money = useMoney();
  const list = useMemo(() => {
    const held: Record<string, number> = {};
    for (const [s, h] of Object.entries(res.holdings)) held[s] = h.qty;
    return projectDividends(trades, held, today(), 12);
  }, [trades, res]);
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
