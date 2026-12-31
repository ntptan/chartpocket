import { useEffect, useMemo, useRef, useState } from 'react';
import { useDesktop } from '../../lib/hooks/useDesktop';
import { reasonStats } from '../../lib/portfolio/plan';
import type { Trade, TradeType } from '../../types';
import { usePortfolio } from '../../store/portfolioStore';
import { useUi, toast } from '../../store/uiStore';
import { useSettings } from '../../store/settingsStore';
import { useAlerts } from '../../store/alertStore';
import { tradeStats, yearlySummary } from '../../lib/portfolio';
import { averageIn, qtyToReachAvg } from '../../lib/portfolio/calc';
import { fmtDateTh, fmtMoney, fmtMonthTh, fmtPct, fmtPrice, fmtQty, pnlClass, todayIso } from '../../lib/format';
import { shortName } from '../../lib/data/symbols';
import { guessMapping, mapRows, parseCsv, tradeKey, tradesToCsv, TRADE_FIELDS, type TradeField } from '../../lib/csv';
import { ALLOC_COLORS, CATEGORY_LABEL, useMoney, usePortfolioView, useUsdThb, type Category, type HoldingView } from '../../lib/hooks/usePortfolioView';
import { BottomSheet, Confirm, Segmented, Tabs } from '../layout/BottomSheet';
import { HeadBtn, Page, SectionHead } from '../layout/Page';
import { Icon } from '../common/Icon';
import { TradeForm, type TradeMode } from './TradeForm';
import { BUY_TAG, DcaDueCards, DcaTab } from './Dca';
import { PortfolioGrowth, SymbolGrowth } from './Growth';
import { useDca } from '../../store/dcaStore';
import { DividendCalendar, EventsCalendar, GoalCard, TargetCard, YearDetail } from './Plan';

type Tab = 'holdings' | 'growth' | 'plan' | 'stats' | 'history';
type FormState = { mode: TradeMode; initial?: Partial<Trade>; editId?: string; dca?: { id: string; round: string; amount: number; currency: 'THB' | 'USD' } };

export const TYPE_TH: Record<TradeType, string> = { buy: 'ซื้อ', sell: 'ขาย', dividend: 'ปันผล', split: 'แตกหุ้น', fee: 'ค่าธรรมเนียม' };
const TYPE_STYLE: Record<TradeType, string> = {
  buy: 'bg-up/15 text-up',
  sell: 'bg-down/15 text-down',
  dividend: 'bg-accent/20 text-accent-ink',
  split: 'bg-[#9b7bea]/15 text-[#9b7bea]',
  fee: 'bg-panel2 text-muted',
};

/* ───────────── summary ───────────── */

function Hero() {
  const { totals } = usePortfolioView();
  const money = useMoney();
  const thb = useUsdThb();
  const ccy = useSettings((s) => s.displayCcy);
  const hide = useSettings((s) => s.hideAmounts);
  return (
    <section className="rounded-[22px] bg-panel p-4">
      <div className="text-sm text-muted">มูลค่าตอนนี้{totals.missing ? ` · ยังไม่มีราคา ${totals.missing} ตัว` : ''}</div>
      <div className="num text-[34px] leading-tight font-bold tracking-tight">{money(totals.value)}</div>
      <div className="num text-[13px] text-muted">
        ต้นทุน {money(totals.cost)}
        {ccy === 'USD' && thb ? ` · ≈ ${hide ? '••••' : fmtMoney(totals.value * thb, 'THB')}` : ''}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3">
        <Stat label="วันนี้" value={money(totals.today, { signed: true })} sub={fmtPct(totals.todayPct)} cls={pnlClass(totals.today)} />
        <Stat label="กำไรที่ยังไม่ขาย" value={money(totals.unreal, { signed: true })} sub={fmtPct(totals.unrealPct)} cls={pnlClass(totals.unreal)} />
        <Stat label="กำไรรวมทั้งหมด" value={money(totals.total, { signed: true })} sub="รวมขายแล้ว+ปันผล" cls={pnlClass(totals.total)} />
      </div>
    </section>
  );
}

function Stat({ label, value, sub, cls = '' }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[12px] text-muted">{label}</div>
      <div className={`num truncate font-semibold ${cls}`}>{value}</div>
      {sub && <div className={`num truncate text-[11px] ${cls || 'text-muted'}`}>{sub}</div>}
    </div>
  );
}

function QuickActions({ onForm, onDca }: { onForm: (f: FormState) => void; onDca: () => void }) {
  const items: [string, string, () => void][] = [
    ['plus', 'ซื้อ', () => onForm({ mode: 'trade', initial: { type: 'buy' } })],
    ['minus', 'ขาย', () => onForm({ mode: 'trade', initial: { type: 'sell' } })],
    ['calc', 'DCA', onDca],
    ['wallet', 'หุ้นที่มีอยู่', () => onForm({ mode: 'opening', initial: { type: 'buy' } })],
  ];
  return (
    <div className="mt-3 grid grid-cols-4 gap-2">
      {items.map(([icon, label, fn], i) => (
        <button key={label} className="flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-2xl bg-panel text-[13px] font-medium" onClick={fn}>
          <span className={`flex h-9 w-9 items-center justify-center rounded-full ${i === 0 ? 'bg-accent text-on-accent' : 'bg-panel2'}`}>
            <Icon name={icon} size={18} />
          </span>
          {label}
        </button>
      ))}
    </div>
  );
}

/* ───────────── holdings ───────────── */

const SORTS: [string, string][] = [
  ['value', 'มูลค่า'],
  ['pnl', 'กำไร $'],
  ['pct', 'กำไร %'],
  ['name', 'ชื่อ'],
];

function HoldingRow({ r, color, onOpen }: { r: HoldingView; color: string; onOpen: () => void }) {
  const money = useMoney();
  return (
    <button className="flex min-h-[68px] w-full items-center gap-3 border-b border-line py-2 text-left" onClick={onOpen}>
      <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-[16px] font-semibold">{shortName(r.symbol)}</span>
          <span className="num text-xs text-muted">{r.weight.toFixed(1)}%</span>
        </div>
        <div className="num truncate text-xs text-muted">
          {fmtQty(r.h.qty)} หน่วย · ทุน {fmtPrice(r.h.avgCost)}
        </div>
      </div>
      <div className="num shrink-0 text-right">
        <div className="font-semibold">{money(r.value)}</div>
        {r.price == null ? (
          <div className="text-xs text-muted">ไม่มีราคา</div>
        ) : (
          <div className={`mt-0.5 inline-block text-xs font-medium ${r.pnl >= 0 ? 'pill-up' : 'pill-down'}`}>
            {money(r.pnl, { signed: true })} · {fmtPct(r.pct)}
          </div>
        )}
      </div>
    </button>
  );
}

function Holdings({ onOpen }: { onOpen: (s: string) => void }) {
  const { rows, totals } = usePortfolioView();
  const money = useMoney();
  const sort = useSettings((s) => s.holdingSort);
  const colorOf = useMemo(() => Object.fromEntries(rows.map((r, i) => [r.symbol, ALLOC_COLORS[i % ALLOC_COLORS.length]])), [rows]);

  if (!rows.length)
    return (
      <div className="py-10 text-center">
        <p className="font-semibold">ยังไม่มีหุ้นในพอร์ต</p>
        <p className="mt-1 text-sm text-muted">กด "หุ้นที่มีอยู่" แล้วใส่จำนวนกับราคาเฉลี่ยจากแอปโบรกเกอร์</p>
      </div>
    );

  const sorted = [...rows].sort((a, b) =>
    sort === 'name' ? a.symbol.localeCompare(b.symbol) : sort === 'pnl' ? b.pnl - a.pnl : sort === 'pct' ? b.pct - a.pct : b.value - a.value,
  );
  const groups = (['us', 'th', 'gold', 'crypto'] as Category[]).map((c) => ({ c, list: sorted.filter((r) => r.category === c) })).filter((g) => g.list.length);

  return (
    <>
      <div className="mb-1 flex items-center gap-2">
        <Icon name="sort" size={16} className="shrink-0 text-muted" />
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {SORTS.map(([k, l]) => (
            <button
              key={k}
              className={`min-h-8 shrink-0 rounded-full px-3 text-xs font-medium ${sort === k ? 'bg-fg text-bg' : 'bg-panel2 text-muted'}`}
              onClick={() => useSettings.getState().set({ holdingSort: k as 'value' })}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className={groups.length > 1 ? 'lg:grid lg:grid-cols-2 lg:gap-x-8' : ''}>
        {groups.map(({ c, list }) => {
          const v = list.reduce((a, r) => a + r.value, 0);
          const pnl = list.reduce((a, r) => a + r.pnl, 0);
          return (
            <div key={c}>
              <SectionHead
                right={
                  <span className="num text-[13px] text-muted">
                    {money(v)} · <span className={pnlClass(pnl)}>{money(pnl, { signed: true })}</span> · {totals.value ? ((v / totals.value) * 100).toFixed(0) : 0}%
                  </span>
                }
              >
                {CATEGORY_LABEL[c]}
              </SectionHead>
              {/* one group on a wide screen: its rows in two columns */}
              <div className={groups.length === 1 ? 'lg:grid lg:grid-cols-2 lg:gap-x-8' : ''}>
                {list.map((r) => (
                  <HoldingRow key={r.symbol} r={r} color={colorOf[r.symbol]} onOpen={() => onOpen(r.symbol)} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ───────────── one holding ───────────── */

const TARGETS = [10, 20, 30];
const STOPS = [-5, -10, -15];

function QuickAlerts({ symbol, avg }: { symbol: string; avg: number }) {
  const alerts = useAlerts((s) => s.alerts);
  const mine = alerts.filter((a) => a.symbol === symbol && a.type === 'avg_cost' && !a.deletedAt && a.active);
  const has = (pct: number) => mine.find((a) => a.params.pct === pct);
  const toggle = (pct: number) => {
    const ex = has(pct);
    if (ex) {
      useAlerts.getState().remove(ex.id);
      toast('ยกเลิกการเตือนแล้ว', 'info', 1800);
      return;
    }
    useAlerts.getState().add({ type: 'avg_cost', symbol, params: { pct }, repeat: 'once', cooldownMin: 30, marketHoursOnly: true });
    toast(`จะเตือนเมื่อ ${shortName(symbol)} ถึง ${fmtPrice(avg * (1 + pct / 100))}`, 'success', 2500);
  };
  const chip = (pct: number) => {
    const on = !!has(pct);
    const good = pct > 0;
    return (
      <button
        key={pct}
        className={`flex min-h-12 flex-1 flex-col items-center justify-center rounded-xl border text-sm font-semibold ${
          on ? (good ? 'border-up bg-up text-white' : 'border-down bg-down text-white') : 'border-line'
        }`}
        onClick={() => toggle(pct)}
        aria-pressed={on}
      >
        <span className={on ? '' : good ? 'text-up' : 'text-down'}>
          {pct > 0 ? '+' : ''}
          {pct}%
        </span>
        <span className={`num text-[11px] font-normal ${on ? 'text-white/85' : 'text-muted'}`}>{fmtPrice(avg * (1 + pct / 100))}</span>
      </button>
    );
  };
  return (
    <div>
      <SectionHead>เตือนเมื่อถึงจุดขาย</SectionHead>
      <p className="mb-2 text-xs text-muted">แตะเพื่อเปิด/ปิด · คิดจากราคาทุน {fmtPrice(avg)}</p>
      <div className="mb-1 text-xs font-medium text-up">ขายทำกำไร</div>
      <div className="flex gap-2">{TARGETS.map(chip)}</div>
      <div className="mt-3 mb-1 text-xs font-medium text-down">ตัดขาดทุน</div>
      <div className="flex gap-2">{STOPS.map(chip)}</div>
    </div>
  );
}

function AvgCalc({ h, price, onBuy }: { h: HoldingView; price: number | null; onBuy: (qty: number, price: number) => void }) {
  const [mode, setMode] = useState<'qty' | 'target'>('qty');
  const [qty, setQty] = useState('');
  const [px, setPx] = useState(price ? String(+price.toPrecision(8)) : '');
  const [target, setTarget] = useState('');
  const p = Number(px.replace(/,/g, '')) || 0;
  const t = Number(target.replace(/,/g, '')) || 0;
  const need = mode === 'target' && t > 0 && p > 0 ? qtyToReachAvg(h.h.qty, h.h.avgCost, p, t) : null;
  const add = mode === 'qty' ? Number(qty.replace(/,/g, '')) || 0 : (need ?? 0);
  const res = add > 0 && p > 0 ? averageIn(h.h.qty, h.h.avgCost, add, p) : null;
  const impossible = mode === 'target' && t > 0 && p > 0 && need == null;
  return (
    <div>
      <SectionHead>คำนวณถัวเฉลี่ย</SectionHead>
      <Segmented
        small
        value={mode}
        onChange={setMode}
        items={[
          ['qty', 'ถ้าซื้อเพิ่ม…'],
          ['target', 'อยากได้ทุน…'],
        ]}
      />
      <div className="mt-2 grid grid-cols-2 gap-2">
        {mode === 'qty' ? (
          <label>
            <span className="label">ซื้อเพิ่ม (หน่วย)</span>
            <input className="field num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />
          </label>
        ) : (
          <label>
            <span className="label">ทุนเฉลี่ยที่ต้องการ</span>
            <input className="field num" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={fmtPrice(h.h.avgCost * 0.9)} />
          </label>
        )}
        <label>
          <span className="label">ที่ราคา</span>
          <input className="field num" inputMode="decimal" value={px} onChange={(e) => setPx(e.target.value)} />
        </label>
      </div>
      {impossible && (
        <p className="mt-2 text-xs text-down">
          ทุนที่ต้องการต้องอยู่ระหว่างราคาซื้อ ({fmtPrice(p)}) กับทุนเดิม ({fmtPrice(h.h.avgCost)})
        </p>
      )}
      {res && (
        <div className="mt-3 rounded-xl bg-panel2 p-3 text-sm">
          {mode === 'target' && (
            <div className="mb-2">
              ต้องซื้อเพิ่ม <b className="num">{fmtQty(+add.toFixed(6))}</b> หน่วย ใช้เงิน <b className="num">{fmtPrice(add * p)}</b>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <Stat label="ทุนใหม่" value={fmtPrice(res.avgCost)} sub={fmtPct(res.avgChangePct)} cls={pnlClass(-res.avgChangePct)} />
            <Stat label="จำนวนรวม" value={fmtQty(+res.qty.toFixed(6))} />
            <Stat label="เงินลงทุนรวม" value={fmtPrice(res.totalCost)} />
          </div>
          <button className="btn-ghost mt-3 w-full bg-panel" onClick={() => onBuy(+add.toFixed(8), p)}>
            บันทึกเป็นรายการซื้อ
          </button>
        </div>
      )}
    </div>
  );
}

function HoldingSheet({ symbol, onClose, onForm }: { symbol: string; onClose: () => void; onForm: (f: FormState) => void }) {
  const { rows } = usePortfolioView();
  const trades = usePortfolio((s) => s.trades);
  const money = useMoney();
  const r = rows.find((x) => x.symbol === symbol);
  const own = trades.filter((t) => t.symbol === symbol && !t.deletedAt).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!r) return null;
  const h = r.h;
  return (
    <BottomSheet title={shortName(symbol)} onClose={onClose} tall>
      <div className="flex items-end justify-between">
        <div>
          <div className="text-sm text-muted">มูลค่า</div>
          <div className="num text-[28px] leading-tight font-bold">{money(r.value)}</div>
        </div>
        <div className={`num text-right font-semibold ${pnlClass(r.pnl)}`}>
          {money(r.pnl, { signed: true })}
          <div className="text-sm">{fmtPct(r.pct)}</div>
        </div>
      </div>
      <SymbolGrowth symbol={symbol} />
      <div className="mt-3 grid grid-cols-3 gap-3 rounded-2xl bg-panel2 p-3">
        <Stat label="จำนวน" value={fmtQty(h.qty)} />
        <Stat label="ราคาทุน" value={fmtPrice(h.avgCost)} />
        <Stat label="ราคาล่าสุด" value={fmtPrice(r.price)} />
        <Stat label="วันนี้" value={money(r.today, { signed: true })} cls={pnlClass(r.today)} />
        <Stat label="ขายไปแล้วได้" value={money(h.realizedPnl * r.fx, { signed: true })} cls={pnlClass(h.realizedPnl)} />
        <Stat label="ปันผลสุทธิ" value={money((h.dividends - h.dividendTax) * r.fx)} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button className="btn-primary" onClick={() => onForm({ mode: 'trade', initial: { symbol, type: 'buy' } })}>
          <Icon name="plus" size={18} /> ซื้อเพิ่ม
        </button>
        <button className="btn-ghost" onClick={() => onForm({ mode: 'trade', initial: { symbol, type: 'sell' } })}>
          <Icon name="minus" size={18} /> ขาย
        </button>
        <button className="btn-ghost" onClick={() => onForm({ mode: 'trade', initial: { symbol, type: 'sell', qty: h.qty } })}>
          ขายทั้งหมด
        </button>
        <button className="btn-ghost" onClick={() => useUi.getState().showChart(symbol)}>
          <Icon name="candle" size={18} /> ดูกราฟ
        </button>
      </div>
      <QuickAlerts symbol={symbol} avg={h.avgCost} />
      <AvgCalc h={r} price={r.price} onBuy={(qty, price) => onForm({ mode: 'trade', initial: { symbol, type: 'buy', qty, price } })} />
      <SectionHead>รายการของ {shortName(symbol)}</SectionHead>
      {own.map((t) => (
        <TradeRow key={t.id} t={t} onEdit={() => onForm({ mode: 'trade', initial: t, editId: t.id })} />
      ))}
    </BottomSheet>
  );
}

/* ───────────── history ───────────── */

function TradeRow({ t, onEdit }: { t: Trade; onEdit: () => void }) {
  const amount = t.type === 'dividend' ? (t.qty > 0 ? t.qty * t.price : t.price) : t.qty * t.price;
  return (
    <button className="flex min-h-[60px] w-full items-center gap-3 border-b border-line py-2 text-left" onClick={onEdit}>
      <span className={`w-[74px] shrink-0 rounded-lg py-1 text-center text-xs font-semibold ${TYPE_STYLE[t.type]}`}>{TYPE_TH[t.type]}</span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">
          {shortName(t.symbol)} {t.source === 'opening' && <span className="text-[11px] font-normal text-muted">ยอดยกมา</span>}
        </div>
        <div className="truncate text-xs text-muted">
          {fmtDateTh(t.date)}
          {t.time ? ` ${t.time}` : ''}
          {t.account ? ` · ${t.account}` : ''}
          {t.note ? ` · ${t.note}` : ''}
        </div>
      </div>
      <div className="num shrink-0 text-right text-sm">
        {t.type === 'split' ? (
          <span>1 → {t.qty}</span>
        ) : t.type === 'fee' ? (
          <span className="text-down">{fmtPrice(-t.fee)}</span>
        ) : (
          <>
            <div className="font-medium">{t.type === 'dividend' ? fmtPrice(amount) : `${fmtQty(t.qty)} × ${fmtPrice(t.price)}`}</div>
            {t.type !== 'dividend' && <div className="text-xs text-muted">{fmtPrice(amount)}</div>}
          </>
        )}
      </div>
    </button>
  );
}

function History({ onForm }: { onForm: (f: FormState) => void }) {
  const trades = usePortfolio((s) => s.trades);
  const empty = { symbol: '', type: '', account: '', from: '', to: '' };
  const [filter, setFilter] = useState(empty);
  const [more, setMore] = useState(false);
  const live = trades.filter((t) => !t.deletedAt);
  const accounts = [...new Set(live.map((t) => t.account).filter(Boolean))] as string[];
  const symbols = [...new Set(live.map((t) => t.symbol))].sort();
  const list = live
    .filter(
      (t) =>
        (!filter.symbol || t.symbol === filter.symbol) &&
        (!filter.type || t.type === filter.type) &&
        (!filter.account || t.account === filter.account) &&
        (!filter.from || t.date >= filter.from) &&
        (!filter.to || t.date <= filter.to),
    )
    .sort((a, b) => (a.date + (a.time ?? '') < b.date + (b.time ?? '') ? 1 : -1));
  const months: [string, Trade[]][] = [];
  for (const t of list) {
    const m = t.date.slice(0, 7);
    if (months[months.length - 1]?.[0] !== m) months.push([m, []]);
    months[months.length - 1][1].push(t);
  }
  const active = Object.values(filter).some(Boolean);
  return (
    <>
      <div className="no-scrollbar -mx-4 mb-2 flex gap-1.5 overflow-x-auto px-4">
        {['', 'buy', 'sell', 'dividend', 'split', 'fee'].map((k) => (
          <button
            key={k}
            className={`min-h-8 shrink-0 rounded-full px-3 text-xs font-medium ${filter.type === k ? 'bg-fg text-bg' : 'bg-panel2 text-muted'}`}
            onClick={() => setFilter({ ...filter, type: k })}
          >
            {k ? TYPE_TH[k as TradeType] : 'ทุกแบบ'}
          </button>
        ))}
      </div>
      <div className="mb-2 flex gap-2">
        <select className="field" value={filter.symbol} onChange={(e) => setFilter({ ...filter, symbol: e.target.value })} aria-label="หุ้น">
          <option value="">ทุกตัว</option>
          {symbols.map((s) => (
            <option key={s} value={s}>
              {shortName(s)}
            </option>
          ))}
        </select>
        <button className={`btn-ghost shrink-0 px-3 text-sm ${more ? 'ring-1 ring-fg' : ''}`} onClick={() => setMore(!more)}>
          ช่วงวันที่
        </button>
      </div>
      {more && (
        <div className="mb-2 grid grid-cols-2 gap-2">
          <label>
            <span className="label">ตั้งแต่</span>
            <input type="date" className="field" value={filter.from} onChange={(e) => setFilter({ ...filter, from: e.target.value })} />
          </label>
          <label>
            <span className="label">ถึง</span>
            <input type="date" className="field" value={filter.to} onChange={(e) => setFilter({ ...filter, to: e.target.value })} />
          </label>
          {accounts.length > 0 && (
            <select className="field col-span-2" value={filter.account} onChange={(e) => setFilter({ ...filter, account: e.target.value })} aria-label="บัญชี">
              <option value="">ทุกบัญชี</option>
              {accounts.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          )}
        </div>
      )}
      {active && (
        <button className="mb-1 min-h-9 text-sm font-medium text-accent-ink" onClick={() => setFilter(empty)}>
          ล้างตัวกรอง ({list.length} รายการ)
        </button>
      )}
      {!list.length && <p className="py-8 text-center text-sm text-muted">{live.length ? 'ไม่มีรายการตรงกับที่เลือก' : 'ยังไม่มีรายการซื้อขาย'}</p>}
      {months.map(([m, ts]) => (
        <div key={m}>
          <div className="sticky top-0 z-[1] -mx-4 bg-bg px-4 pt-3 pb-1 text-[13px] font-semibold text-muted">{fmtMonthTh(m)}</div>
          {ts.map((t) => (
            <TradeRow key={t.id} t={t} onEdit={() => onForm({ mode: 'trade', initial: t, editId: t.id })} />
          ))}
        </div>
      ))}
      <RecentlyDeleted />
    </>
  );
}

function RecentlyDeleted() {
  const trades = usePortfolio((s) => s.trades);
  const all = useMemo(() => trades.filter((t) => t.deletedAt).sort((a, b) => b.deletedAt! - a.deletedAt!), [trades]);
  const [ask, setAsk] = useState<string[] | null>(null);
  if (!all.length) return null;
  return (
    <details className="mt-5 rounded-2xl bg-panel px-3">
      <summary className="flex min-h-12 cursor-pointer items-center text-sm text-muted">รายการที่ลบล่าสุด ({all.length})</summary>
      {all.slice(0, 10).map((t) => (
        <div key={t.id} className="flex items-center border-t border-line text-sm">
          <span className="min-w-0 flex-1 py-2 text-muted">
            {fmtDateTh(t.date)} {TYPE_TH[t.type]} {shortName(t.symbol)} {fmtQty(t.qty)}
          </span>
          <button className="tap px-3 font-medium text-accent-ink" onClick={() => usePortfolio.getState().restore(t.id)}>
            กู้คืน
          </button>
          <button className="tap px-3 text-down" onClick={() => setAsk([t.id])}>
            ลบถาวร
          </button>
        </div>
      ))}
      <button className="tap flex min-h-11 w-full items-center justify-center border-t border-line text-sm text-down" onClick={() => setAsk(all.map((t) => t.id))}>
        ลบถาวรทั้งหมด ({all.length})
      </button>
      {ask && (
        <Confirm
          text={ask.length > 1 ? `ลบถาวร ${ask.length} รายการ? กู้คืนไม่ได้อีก (ทุกเครื่องที่ซิงก์)` : 'ลบรายการนี้ถาวร? กู้คืนไม่ได้อีก (ทุกเครื่องที่ซิงก์)'}
          yes="ลบถาวร"
          onNo={() => setAsk(null)}
          onYes={() => {
            usePortfolio.getState().purge(ask);
            setAsk(null);
            toast('ลบถาวรแล้ว', 'info', 3000);
          }}
        />
      )}
    </details>
  );
}

/* ───────────── by year / allocation / csv ───────────── */

/** How the closed trades went: win rate, average win / loss, profit factor, best / worst, by month. */
/** Journal: win rate per reason / mood tag (from the trade form chips and tags). */
function ReasonStatsCard() {
  const { res } = usePortfolioView();
  const trades = usePortfolio((x) => x.trades);
  const money = useMoney();
  const list = useMemo(() => reasonStats(trades.filter((t) => !t.deletedAt), res.realized), [trades, res]);
  if (!res.realized.length) return null;
  return (
    <div className="mt-3 rounded-2xl bg-panel p-4">
      <h3 className="mb-2 text-sm font-semibold">ผลตามเหตุผลที่บันทึก</h3>
      {list.length ? (
        <table className="num w-full text-sm">
          <thead className="text-xs text-muted">
            <tr>
              <th className="text-left font-normal">เหตุผล / แท็ก</th>
              <th className="text-right font-normal">ขาย</th>
              <th className="text-right font-normal">ชนะ</th>
              <th className="text-right font-normal">กำไรรวม</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 12).map((r) => (
              <tr key={r.tag}>
                <td className="py-1">{r.tag}</td>
                <td className="text-right">{r.count}</td>
                <td className="text-right">{Math.round((r.wins / r.count) * 100)}%</td>
                <td className={`text-right ${pnlClass(r.pnl)}`}>{money(r.pnl, { signed: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm text-muted">ยังไม่มีเหตุผลในรายการที่ขายแล้ว — ตอนบันทึกซื้อ/ขาย แตะชิปเหตุผล แล้วแอปจะสรุปว่าแบบไหนได้ผล</p>
      )}
      {list.length > 0 && <p className="mt-2 text-xs text-muted">นับการขายแต่ละครั้งตามเหตุผลของการขายนั้น + เหตุผลตอนซื้อหุ้นตัวนั้นก่อนหน้า</p>}
    </div>
  );
}

function TradeStatsCard() {
  const { res } = usePortfolioView();
  const money = useMoney();
  const method = useSettings((s) => s.costMethod);
  const st = useMemo(() => tradeStats(res.realized), [res]);
  const [all, setAll] = useState(false);
  if (!st.count) return <p className="py-6 text-center text-sm text-muted">ยังไม่มีการขาย — สถิติจะขึ้นหลังขายครั้งแรก</p>;
  const months = all ? st.months : st.months.slice(0, 6);
  const maxAbs = Math.max(...st.months.map((m) => Math.abs(m.pnl)), 1);
  return (
    <div className="rounded-2xl bg-panel p-4">
      <div className="flex items-center gap-4">
        <div className="relative h-20 w-20 shrink-0">
          <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
            <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--color-down, #f2626f)" strokeOpacity="0.35" strokeWidth="4" />
            <circle
              cx="18"
              cy="18"
              r="15.9"
              fill="none"
              stroke="var(--color-up, #2fbf87)"
              strokeWidth="4"
              strokeDasharray={`${st.winRate * 100} 100`}
              pathLength={100}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="num text-lg font-bold leading-none">{Math.round(st.winRate * 100)}%</span>
            <span className="text-[10px] text-muted">ชนะ</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 text-sm">
          <div className="text-muted">
            ขาย {st.count} ครั้ง · กำไร {st.wins} · ขาดทุน {st.losses}
            {st.count - st.wins - st.losses > 0 ? ` · เสมอตัว ${st.count - st.wins - st.losses}` : ''}
          </div>
          <div className={`num text-xl font-bold ${pnlClass(st.total)}`}>{money(st.total, { signed: true })}</div>
          <div className="text-xs text-muted">กำไรที่ขายแล้วรวม (คิดทุนแบบ{method === 'fifo' ? ' FIFO' : 'เฉลี่ย'})</div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Stat label="กำไรเฉลี่ยต่อครั้งที่ชนะ" value={st.wins ? money(st.avgWin, { signed: true }) : '–'} cls="text-up" />
        <Stat label="ขาดทุนเฉลี่ยต่อครั้งที่แพ้" value={st.losses ? money(st.avgLoss, { signed: true }) : '–'} cls="text-down" />
        <Stat
          label="Profit factor"
          value={st.profitFactor == null ? 'ไม่เคยขาดทุน' : st.profitFactor.toFixed(2)}
          sub={st.profitFactor == null ? undefined : st.profitFactor >= 1 ? 'กำไรรวม > ขาดทุนรวม' : 'ขาดทุนรวมมากกว่า'}
        />
        <Stat label="ครั้งที่ได้มากสุด" value={st.best ? money(st.best.pnl, { signed: true }) : '–'} sub={st.best ? `${shortName(st.best.symbol)} · ${fmtDateTh(st.best.date)}` : undefined} cls={st.best ? pnlClass(st.best.pnl) : ''} />
        <Stat
          label="ครั้งที่เสียมากสุด"
          value={st.worst && st.worst.pnl < 0 ? money(st.worst.pnl, { signed: true }) : 'ยังไม่เคยขาดทุน'}
          sub={st.worst && st.worst.pnl < 0 ? `${shortName(st.worst.symbol)} · ${fmtDateTh(st.worst.date)}` : undefined}
          cls={st.worst && st.worst.pnl < 0 ? 'text-down' : ''}
        />
      </div>
      <div className="mt-4 text-xs font-semibold text-muted">รายเดือน</div>
      <ul className="mt-1">
        {months.map((m) => (
          <li key={m.month} className="flex min-h-10 items-center gap-2 border-b border-line text-sm last:border-0">
            <span className="w-16 shrink-0">{new Date(m.month + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'short', year: '2-digit' })}</span>
            <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-panel2">
              <span
                className={`absolute inset-y-0 left-0 rounded-full ${m.pnl >= 0 ? 'bg-up' : 'bg-down'}`}
                style={{ width: `${(Math.abs(m.pnl) / maxAbs) * 100}%` }}
              />
            </span>
            <span className="w-12 shrink-0 text-right text-xs text-muted">
              {m.wins}/{m.count}
            </span>
            <span className={`num w-24 shrink-0 text-right font-semibold ${pnlClass(m.pnl)}`}>{money(m.pnl, { signed: true })}</span>
          </li>
        ))}
      </ul>
      {st.months.length > 6 && (
        <button className="mt-1 min-h-10 w-full text-sm font-medium text-accent-ink" onClick={() => setAll(!all)}>
          {all ? 'ย่อ' : `ดูทั้งหมด ${st.months.length} เดือน`}
        </button>
      )}
    </div>
  );
}

function Years() {
  const { res } = usePortfolioView();
  const years = yearlySummary(res);
  return (
    <>
      {!years.length && <p className="py-8 text-center text-sm text-muted">ยังไม่มีกำไรจากการขายหรือปันผล</p>}
      {years.map((y) => (
        <div key={y.year} className="mb-2 rounded-2xl bg-panel p-4">
          <div className="mb-2 text-lg font-bold">
            {y.year} <span className="text-sm font-normal text-muted">(พ.ศ. {+y.year + 543})</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="กำไรจากการขาย" value={fmtMoney(y.realizedPnl)} cls={pnlClass(y.realizedPnl)} />
            <Stat label="คิดเป็นเงินบาท" value={y.realizedPnlThb == null ? 'ไม่มีอัตราแลกเปลี่ยน' : fmtMoney(y.realizedPnlThb, 'THB')} />
            <Stat label="ปันผล (ก่อนหักภาษี)" value={fmtMoney(y.dividends)} />
            <Stat label="ภาษีที่ถูกหัก" value={fmtMoney(y.dividendTax)} />
          </div>
          <YearDetail year={y.year} />
        </div>
      ))}
      <p className="mt-3 text-xs text-muted">ใช้เป็นบันทึกส่วนตัว ไม่ใช่คำแนะนำด้านภาษี — รายได้จากต่างประเทศที่นำเข้าไทยอาจต้องเสียภาษี ควรปรึกษาผู้เชี่ยวชาญ</p>
    </>
  );
}

function Allocation() {
  const { rows, totals } = usePortfolioView();
  const money = useMoney();
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted">ยังไม่มีหุ้นในพอร์ต</p>;
  const R = 70;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const cats = (['us', 'th', 'gold', 'crypto'] as Category[])
    .map((c) => ({ c, v: rows.filter((r) => r.category === c).reduce((a, r) => a + r.value, 0) }))
    .filter((x) => x.v > 0);
  return (
    <div>
      <div className="relative mx-auto h-52 w-52">
        <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
          {rows.map((r, i) => {
            const frac = r.weight / 100;
            const el = (
              <circle
                key={r.symbol}
                cx={100}
                cy={100}
                r={R}
                fill="none"
                stroke={ALLOC_COLORS[i % ALLOC_COLORS.length]}
                strokeWidth={30}
                strokeDasharray={`${Math.max(0, frac * C - (rows.length > 1 ? 2 : 0))} ${C}`}
                strokeDashoffset={-acc * C}
              />
            );
            acc += frac;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xs text-muted">{rows.length} ตัว</span>
          <span className="num text-lg font-bold">{money(totals.value)}</span>
        </div>
      </div>
      {cats.length > 1 && (
        <div className={`mt-4 grid gap-2 ${cats.length > 2 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {cats.map(({ c, v }) => (
            <div key={c} className="rounded-xl bg-panel p-3">
              <div className="text-xs text-muted">{CATEGORY_LABEL[c]}</div>
              <div className="num font-semibold">{((v / totals.value) * 100).toFixed(1)}%</div>
            </div>
          ))}
        </div>
      )}
      <ul className="mt-3">
        {rows.map((r, i) => (
          <li key={r.symbol} className="flex min-h-11 items-center gap-2 border-b border-line text-sm">
            <span className="h-3 w-3 rounded-full" style={{ background: ALLOC_COLORS[i % ALLOC_COLORS.length] }} />
            <span className="flex-1 font-medium">{shortName(r.symbol)}</span>
            <span className="num text-muted">{money(r.value)}</span>
            <span className="num w-14 text-right font-semibold">{r.weight.toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const FIELD_TH: Record<TradeField, string> = {
  symbol: 'ชื่อหุ้น',
  type: 'ซื้อ/ขาย',
  date: 'วันที่',
  time: 'เวลา',
  qty: 'จำนวน',
  price: 'ราคา',
  fee: 'ค่าธรรมเนียม',
  tax: 'ภาษี',
  fxRate: 'อัตราแลกเปลี่ยน',
  account: 'บัญชี',
  note: 'โน้ต',
  tags: 'แท็ก',
};

export function CsvTools() {
  const trades = usePortfolio((s) => s.trades);
  const savedMap = usePortfolio((s) => s.csvMapping);
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Partial<Record<TradeField, number>>>({});
  const [market, setMarket] = useState<'US' | 'SET' | 'BINANCE'>('US');

  const exportCsv = () => {
    const blob = new Blob([tradesToCsv(trades)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `chartpocket-trades-${todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const onFile = async (f: File) => {
    const parsed = parseCsv(await f.text());
    if (parsed.length < 2) return toast('ไฟล์นี้ไม่มีข้อมูล', 'error');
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
    toast(`นำเข้าแล้ว ${n} รายการ`, 'success');
    setRows(null);
  };

  if (!rows)
    return (
      <div className="space-y-3">
        <button
          className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-panel px-4 text-left disabled:opacity-40"
          onClick={exportCsv}
          disabled={!trades.some((t) => !t.deletedAt)}
        >
          <Icon name="download" />
          <span>
            <span className="block font-semibold">ส่งออกเป็นไฟล์ CSV</span>
            <span className="block text-xs text-muted">สำรองข้อมูล หรือเปิดใน Excel / Google Sheets</span>
          </span>
        </button>
        <button className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-panel px-4 text-left" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" />
          <span>
            <span className="block font-semibold">นำเข้าจากไฟล์ CSV</span>
            <span className="block text-xs text-muted">เลือกเองได้ว่าคอลัมน์ไหนคืออะไร แอปจะจำไว้ใช้ครั้งหน้า</span>
          </span>
        </button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </div>
    );

  const header = rows[0];
  return (
    <div className="space-y-3">
      <div>
        <span className="label">ชื่อที่ไม่มีตลาดกำกับ ให้ถือว่าเป็น</span>
        <Segmented
          value={market}
          onChange={setMarket}
          items={[
            ['US', 'หุ้น US'],
            ['SET', 'หุ้นไทย'],
            ['BINANCE', 'คริปโต'],
          ]}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {TRADE_FIELDS.map((f) => (
          <label key={f}>
            <span className="label">
              {FIELD_TH[f]}
              {['symbol', 'date', 'qty', 'price'].includes(f) ? ' *' : ''}
            </span>
            <select className="field" value={map[f] ?? ''} onChange={(e) => setMap({ ...map, [f]: e.target.value === '' ? undefined : Number(e.target.value) })}>
              <option value="">—</option>
              {header.map((h, i) => (
                <option key={i} value={i}>
                  {h || `คอลัมน์ ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="rounded-xl bg-panel2 p-3 text-sm">
        <div>
          ใหม่ <b className="text-up">{good.length}</b> · ซ้ำ (ข้าม) <b>{dupes}</b> · ผิดพลาด <b className="text-down">{bad.length}</b>
        </div>
        <ul className="mt-2 space-y-1 text-xs">
          {good.slice(0, 5).map((r) => (
            <li key={r.line} className="num">
              {r.trade!.date} {TYPE_TH[r.trade!.type]} {shortName(r.trade!.symbol)} {fmtQty(r.trade!.qty)} × {fmtPrice(r.trade!.price)}
            </li>
          ))}
          {bad.slice(0, 5).map((r) => (
            <li key={r.line} className="text-down">
              แถว {r.line}: {r.error}
            </li>
          ))}
        </ul>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-ghost" onClick={() => setRows(null)}>
          ยกเลิก
        </button>
        <button className="btn-primary" disabled={!good.length} onClick={doImport}>
          นำเข้า {good.length} รายการ
        </button>
      </div>
    </div>
  );
}

/* ───────────── page ───────────── */

export function PortfolioPage() {
  const arg = useUi((s) => s.sheetArg);
  const hide = useSettings((s) => s.hideAmounts);
  const ccy = useSettings((s) => s.displayCcy);
  const { res, rows } = usePortfolioView();
  const thbRate = useUsdThb();
  const [tab, setTab] = useState<Tab>('holdings');
  const desk = useDesktop();
  // computer: the growth chart sits beside the summary, no tab for it
  const shown: Tab = desk && tab === 'growth' ? 'holdings' : tab;
  const [form, setForm] = useState<FormState | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const [dcaOpen, setDcaOpen] = useState<string | null>(null);

  // opened from elsewhere with a form to show (chart "บันทึกซื้อขาย", markets "เพิ่มหุ้น")
  useEffect(() => {
    if (arg?.form) setForm(arg.form as FormState);
    if (arg?.detail) setDetail(String(arg.detail));
    if (arg?.dca) {
      setTab('plan');
      setDcaOpen(String(arg.dca));
    }
  }, [arg]);

  const buyDca = (p: { id: string; symbol: string; amount: number; currency: 'THB' | 'USD' }, round: string) =>
    setForm({ mode: 'trade', initial: { symbol: p.symbol, type: 'buy', tags: ['DCA', BUY_TAG(p.id)] }, dca: { id: p.id, round, amount: p.amount, currency: p.currency } });

  const set = useSettings.getState().set;

  return (
    <Page
      title="พอร์ต"
      sub={ccy === 'THB' && !thbRate ? 'ยังดึงเรตเงินบาทไม่ได้ · แสดงเป็น $ ไปก่อน' : rows.length ? `${rows.length} ตัวที่ถืออยู่` : undefined}
      right={
        <>
          <HeadBtn onClick={() => set({ displayCcy: ccy === 'USD' ? 'THB' : 'USD' })} label={ccy === 'USD' ? 'แสดงเป็นเงินบาท' : 'แสดงเป็นดอลลาร์'}>
            <span className="text-base font-bold">{ccy === 'USD' ? '$' : '฿'}</span>
          </HeadBtn>
          <HeadBtn onClick={() => set({ hideAmounts: !hide })} label={hide ? 'แสดงตัวเลข' : 'ซ่อนตัวเลข'}>
            <Icon name={hide ? 'eyeOff' : 'eye'} size={20} />
          </HeadBtn>
        </>
      }
    >
      {/* computer: summary + actions on the left, growth chart beside them */}
      <div className={rows.length ? 'lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start lg:gap-5' : ''}>
        <div>
          <Hero />
          <QuickActions onForm={setForm} onDca={() => setTab('plan')} />
          {/* things to act on today */}
          <DcaDueCards onBuy={buyDca} />
          <TargetCard compact />
          <GoalCard compact />
        </div>
        {rows.length > 0 && desk && (
          <section className="rounded-[22px] bg-panel p-4 pt-3">
            <h2 className="font-semibold">การเติบโตของพอร์ต</h2>
            <PortfolioGrowth />
          </section>
        )}
      </div>
      <div className="mt-5">
        <Tabs
          value={shown}
          onChange={setTab}
          items={[
            ['holdings', 'ถืออยู่'],
            ...(desk ? [] : ([['growth', 'เติบโต']] as [Tab, string][])),
            ['plan', 'วางแผน'],
            ['stats', 'สถิติ'],
            ['history', 'ประวัติ'],
          ]}
        />
      </div>
      {res.errors.length > 0 && (
        <div className="mb-3 rounded-xl bg-down/10 p-3 text-sm text-down">
          มี {res.errors.length} รายการที่คำนวณไม่ได้ (เช่น ขายมากกว่าที่มี) — ตรวจดูในแท็บประวัติ
        </div>
      )}
      {shown === 'holdings' && <Holdings onOpen={setDetail} />}
      {shown === 'growth' && (rows.length ? <PortfolioGrowth /> : <p className="py-6 text-center text-sm text-muted">ยังไม่มีหุ้นในพอร์ต</p>)}
      {shown === 'plan' && (
        <>
          <DcaTab onBuy={buyDca} openId={dcaOpen} onOpened={() => setDcaOpen(null)} />
          <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8">
            <div>
              <SectionHead>เป้าหมายพอร์ต</SectionHead>
              <GoalCard />
              <SectionHead>สัดส่วนเป้าหมาย</SectionHead>
              <TargetCard />
            </div>
            <div>
              <SectionHead>วันประกาศงบ / ขึ้น XD</SectionHead>
              <EventsCalendar />
              <SectionHead>ปันผล 12 เดือนข้างหน้า</SectionHead>
              <DividendCalendar />
            </div>
          </div>
        </>
      )}
      {shown === 'stats' && (
        <>
          <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8">
            <div>
              <SectionHead>สัดส่วนพอร์ต</SectionHead>
              <Allocation />
            </div>
            <div>
              <SectionHead>สถิติการขาย</SectionHead>
              <TradeStatsCard />
              <ReasonStatsCard />
            </div>
          </div>
          <SectionHead>สรุปรายปี (กำไรที่ขายแล้ว + ปันผล)</SectionHead>
          <Years />
          <p className="mt-3 text-xs text-muted">นำเข้า / ส่งออกไฟล์ CSV อยู่ที่ ตั้งค่า → ข้อมูลของฉัน</p>
        </>
      )}
      {shown === 'history' && <History onForm={setForm} />}

      {detail && !form && <HoldingSheet symbol={detail} onClose={() => setDetail(null)} onForm={setForm} />}
      {form && (
        <BottomSheet
          title={form.editId ? 'แก้ไขรายการ' : form.dca ? 'บันทึกการซื้อ DCA' : form.mode === 'opening' ? 'เพิ่มหุ้นที่มีอยู่' : 'บันทึกซื้อขาย'}
          onClose={() => setForm(null)}
          tall
          right={
            form.editId && (
              <button className="tap flex items-center justify-center text-down" onClick={() => setDel(form.editId!)} aria-label="ลบรายการ">
                <Icon name="trash" />
              </button>
            )
          }
        >
          <TradeForm
            key={form.editId ?? JSON.stringify(form.initial ?? {}) + form.mode}
            mode={form.mode}
            initial={form.initial}
            editId={form.editId}
            onDelete={() => setDel(form.editId!)}
            budget={form.dca && { amount: form.dca.amount, currency: form.dca.currency }}
            onSaved={() => {
              const d = form.dca;
              if (d) useDca.getState().markDone(d.id, d.round);
            }}
            onDone={() => setForm(null)}
          />
          {del && (
            <Confirm
              text="ลบรายการนี้? พอร์ตจะคำนวณใหม่ (กู้คืนได้ในแท็บประวัติ)"
              onNo={() => setDel(null)}
              onYes={() => {
                usePortfolio.getState().remove(del);
                setDel(null);
                setForm(null);
                toast('ลบรายการแล้ว', 'info', 3000);
              }}
            />
          )}
        </BottomSheet>
      )}
    </Page>
  );
}
