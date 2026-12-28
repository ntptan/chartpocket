import { useMemo, useState } from 'react';
import { useSettings } from '../../store/settingsStore';
import { useDca } from '../../store/dcaStore';
import { projectDca } from '../../lib/dca';
import { shortName } from '../../lib/data/symbols';
import { fmtPct, pnlClass } from '../../lib/format';
import { ALLOC_COLORS, useMoney, usePortfolioView, useUsdThb } from '../../lib/hooks/usePortfolioView';
import { useDailyCloses, usePortfolioHistory } from '../../lib/hooks/usePortfolioHistory';
import { benchmarkValues, cashFlows, periodRate, xirr } from '../../lib/portfolio/returns';
import { todayIso } from '../../lib/format';
import type { HistoryPoint } from '../../lib/portfolio/history';
import { Segmented, Switch } from '../layout/BottomSheet';
import { GrowthChart, type ChartLine } from '../common/GrowthChart';
import { monthlyOf, shortMoney } from './Dca';

const RANGES: [string, string, number][] = [
  ['1m', '1 ด.', 31],
  ['3m', '3 ด.', 92],
  ['6m', '6 ด.', 183],
  ['1y', '1 ปี', 366],
  ['all', 'ทั้งหมด', 1e6],
];

const DAY = 86_400_000;
const msOf = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const fmtDay = (t: number) => new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
const fmtMonth = (t: number) => new Date(t).toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });

/** Axis / tooltip money: short and in the chosen display currency. */
export function useCompactMoney() {
  const ccy = useSettings((s) => s.displayCcy);
  const hide = useSettings((s) => s.hideAmounts);
  const thb = useUsdThb();
  return useMemo(() => {
    const useThb = ccy === 'THB' && !!thb;
    return (usd: number) => {
      if (hide) return '••••';
      const v = useThb ? usd * thb! : usd;
      return shortMoney(v, useThb ? '฿' : '$');
    };
  }, [ccy, hide, thb]);
}

/** Active DCA plans as one monthly contribution in USD + its weighted expected return. */
function useDcaMonthly() {
  const plans = useDca((s) => s.plans);
  const thb = useUsdThb();
  return useMemo(() => {
    let usd = 0;
    let w = 0;
    for (const p of plans) {
      if (p.deletedAt || !p.active) continue;
      const m = monthlyOf(p) / (p.currency === 'THB' ? thb || 0 : 1);
      if (!Number.isFinite(m) || m <= 0) continue;
      usd += m;
      w += m * p.expectedReturn;
    }
    return { usd, rate: usd ? w / usd : 0, count: plans.filter((p) => !p.deletedAt && p.active).length };
  }, [plans, thb]);
}

export const BENCHMARKS: [string, string][] = [
  ['US:SPY', 'S&P 500'],
  ['US:QQQ', 'Nasdaq 100'],
  ['BINANCE:BTCUSDT', 'Bitcoin'],
];
const benchName = (s: string) => BENCHMARKS.find((b) => b[0] === s)?.[1] ?? shortName(s);

/**
 * Money-weighted return of the whole trade log (XIRR) and the same flows put into the benchmark.
 * shortcut: benchmark history stops at ~1000 daily closes, older flows buy at the first close we have.
 */
function useReturns(points: HistoryPoint[], endValue: number) {
  const { usdTrades } = usePortfolioView();
  const bench = useSettings((s) => s.benchmark);
  const tz = useSettings((s) => s.timezone);
  const first = points[0]?.date;
  const days = first ? Math.max(30, Math.round((Date.now() - Date.parse(first)) / DAY) + 5) : 30;
  const closes = useDailyCloses(bench && first ? bench : null, days);
  return useMemo(() => {
    const flows = cashFlows(usdTrades);
    const today = todayIso(tz);
    const span = first ? Math.max(1, Math.round((Date.parse(today) - Date.parse(first)) / DAY)) : 0;
    const mine = flows.length ? xirr(flows, endValue, today) : null;
    const dates = points.map((p) => p.date);
    const bv = bench && closes?.length ? benchmarkValues(flows, closes, dates) : null;
    const bEnd = bv?.[bv.length - 1] ?? null;
    const theirs = bEnd != null ? xirr(flows, bEnd, today) : null;
    const byDate = new Map(bv ? dates.map((d, i) => [d, bv[i]] as const) : []);
    return { mine, theirs, span, bench, bEnd, byDate };
  }, [usdTrades, endValue, tz, first, points, bench, closes]);
}

function addMonthsMs(ms: number, n: number) {
  const d = new Date(ms);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.getTime();
}

/** Whole-portfolio growth: overall value vs money in, or each holding's % return, with an optional DCA forecast. */
export function PortfolioGrowth() {
  const { points, loading, missing } = usePortfolioHistory();
  const { totals, rows } = usePortfolioView();
  const money = useMoney();
  const short = useCompactMoney();
  const dca = useDcaMonthly();
  const [view, setView] = useState<'total' | 'each'>('total');
  const [range, setRange] = useState('3m');
  const [forecast, setForecast] = useState(false);
  const ret = useReturns(points, totals.value);

  // replace today's point with live prices so the chart ends where the hero number is
  const pts = useMemo<HistoryPoint[]>(() => {
    if (!points.length) return [];
    const out = points.slice();
    if (!totals.missing) out[out.length - 1] = { ...out[out.length - 1], value: totals.value };
    const days = RANGES.find((r) => r[0] === range)![2];
    const cut = msOf(out[out.length - 1].date) - days * DAY;
    const sliced = out.filter((p) => msOf(p.date) >= cut);
    return sliced.length >= 2 ? sliced : out.slice(-2);
  }, [points, totals.value, totals.missing, range]);

  if (!rows.length && !points.length) return null;
  if (!pts.length)
    return (
      <div className="mt-4 flex h-[190px] items-center justify-center rounded-xl bg-panel2 text-sm text-muted">
        {loading ? 'กำลังโหลดกราฟการเติบโต…' : 'ยังไม่มีข้อมูลราคาย้อนหลังสำหรับกราฟ'}
      </div>
    );

  const first = pts[0];
  const last = pts[pts.length - 1];
  const histXs = pts.map((p) => msOf(p.date));
  const showForecast = forecast && view === 'total';
  const fcMonths = 12;
  const proj = showForecast ? projectDca({ amount: dca.usd, periods: fcMonths, perYear: 12, annualReturnPct: dca.rate || 6, start: last.value, startInvested: last.invested }) : [];
  const fcXs = proj.slice(1).map((_, i) => addMonthsMs(histXs[histXs.length - 1], i + 1));
  const xs = [...histXs, ...fcXs];
  const pad = (vals: (number | null)[], n: number) => [...vals, ...Array<number | null>(n).fill(null)];
  const nf = fcXs.length;

  let lines: ChartLine[];
  let fmt = short;
  if (view === 'total') {
    lines = [
      { label: 'มูลค่าพอร์ต', color: 'var(--accent)', values: pad(pts.map((p) => p.value), nf), area: true, width: 2.5 },
      { label: 'เงินที่ลง', color: 'var(--muted)', values: pad(pts.map((p) => p.invested), nf), dash: true, width: 1.5 },
    ];
    if (ret.bench && ret.byDate.size)
      lines.push({ label: `ถ้าซื้อ ${benchName(ret.bench)}`, color: '#5b8def', values: pad(pts.map((p) => ret.byDate.get(p.date) ?? null), nf), width: 1.5 });
    if (showForecast) {
      const lead = Array<number | null>(pts.length - 1).fill(null);
      lines.push(
        { label: 'คาดการณ์', color: 'var(--accent)', values: [...lead, ...proj.map((p) => p.value)], dash: true, width: 2 },
        { label: 'ลงตามแผน', color: 'var(--muted)', values: [...lead, ...proj.map((p) => p.invested)], dash: true, width: 1 },
      );
    }
  } else {
    fmt = (v: number) => fmtPct(v);
    lines = rows.slice(0, 8).map((r, i) => ({
      label: shortName(r.symbol),
      color: ALLOC_COLORS[i % ALLOC_COLORS.length],
      width: 2,
      values: pts.map((p) => {
        const s = p.bySymbol[r.symbol];
        return s && s.invested > 0 && s.qty > 0 ? (s.value / s.invested - 1) * 100 : null;
      }),
    }));
  }

  const change = last.value - last.invested - (first.value - first.invested);
  const fcEnd = proj[proj.length - 1];

  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center gap-2">
        <div className="w-[160px]">
          <Segmented
            small
            value={view}
            onChange={setView}
            items={[
              ['total', 'ภาพรวม'],
              ['each', 'รายตัว'],
            ]}
          />
        </div>
        <div className="num ml-auto text-right text-xs">
          <span className="text-muted">ช่วงนี้ </span>
          <span className={`font-semibold ${pnlClass(change)}`}>{money(change, { signed: true })}</span>
        </div>
      </div>
      <GrowthChart xs={xs} lines={lines} fmt={fmt} fmtX={showForecast || (RANGES.find((r) => r[0] === range)![2] > 200) ? fmtMonth : fmtDay} height={200} zeroBase={view === 'total'} now={showForecast ? histXs[histXs.length - 1] : undefined} />
      {view === 'each' && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {lines.map((l, i) => {
            const v = [...l.values].reverse().find((x) => x != null);
            return (
              <span key={l.label} className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: ALLOC_COLORS[i] }} />
                {l.label} <span className={`num ${pnlClass(v ?? 0)}`}>{v != null ? fmtPct(v) : '—'}</span>
              </span>
            );
          })}
        </div>
      )}
      <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
        {RANGES.map(([k, l]) => (
          <button key={k} className={`min-h-8 shrink-0 rounded-full px-3 text-xs font-medium ${range === k ? 'bg-fg text-bg' : 'bg-panel2 text-muted'}`} onClick={() => setRange(k)}>
            {l}
          </button>
        ))}
      </div>
      {view === 'total' && <ReturnStrip ret={ret} endValue={totals.value} />}
      {view === 'total' && (
        <div className="mt-2 rounded-xl bg-panel2 px-3">
          <Switch
            label="คาดการณ์ DCA 12 เดือน"
            hint={dca.count ? `ลงเดือนละ ${money(dca.usd)} · โตปีละ ${dca.rate.toFixed(1)}%` : 'ยังไม่มีแผน DCA — คิดแค่การเติบโต 6%/ปี'}
            on={forecast}
            set={setForecast}
          />
          {showForecast && fcEnd && (
            <p className="num pb-3 text-xs text-muted">
              อีก 12 เดือนคาดว่า <b className="text-fg">{money(fcEnd.value)}</b> จากเงินที่ลง {money(fcEnd.invested)} (สมมติผลตอบแทนคงที่ ไม่รับประกัน)
            </p>
          )}
        </div>
      )}
      {missing.length > 0 && (
        <p className="mt-2 text-[11px] text-muted">
          ยังไม่รวม {missing.map(shortName).join(', ')} ในกราฟ — ดึงราคาย้อนหลังไม่ได้ ลองใหม่ภายหลัง
        </p>
      )}
    </div>
  );
}

const pctText = (r: number | null) => (r == null ? '—' : fmtPct(r * 100));

/** Return per year (or since the start when under a year) and the benchmark beside it. */
function ReturnStrip({ ret, endValue }: { ret: ReturnType<typeof useReturns>; endValue: number }) {
  const money = useMoney();
  const set = useSettings((s) => s.set);
  const short = ret.span < 365;
  // under a year a per-year rate blows small moves up: show the rate over the period instead
  const show = (r: number | null) => (r == null ? null : short ? periodRate(r, ret.span) : r);
  const mine = show(ret.mine);
  const theirs = show(ret.theirs);
  const label = short ? `ตั้งแต่เริ่ม (${ret.span} วัน)` : 'ผลตอบแทนต่อปี';
  return (
    <div className="mt-2 rounded-xl bg-panel2 p-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="text-xs text-muted">{label} · ของฉัน</div>
          <div className={`num text-lg font-semibold ${pnlClass(mine ?? 0)}`}>{pctText(mine)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">{ret.bench ? `ถ้าซื้อ ${benchName(ret.bench)}` : 'เทียบกับดัชนี'}</div>
          <div className={`num text-lg font-semibold ${ret.bench ? pnlClass(theirs ?? 0) : 'text-muted'}`}>{ret.bench ? pctText(theirs) : 'ปิดอยู่'}</div>
        </div>
      </div>
      {ret.bench && ret.bEnd != null && (
        <p className="num mt-1 text-xs text-muted">
          เงินก้อนเดียวกัน วันเดียวกัน ซื้อ {benchName(ret.bench)} แทน ตอนนี้จะมี {money(ret.bEnd)} ·{' '}
          <span className={pnlClass(endValue - ret.bEnd)}>{endValue >= ret.bEnd ? 'คุณชนะ' : 'คุณตาม'} {money(Math.abs(endValue - ret.bEnd))}</span>
        </p>
      )}
      <div className="no-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto">
        <span className="shrink-0 text-xs text-muted">เทียบกับ</span>
        {[...BENCHMARKS, [null, 'ไม่เทียบ'] as const].map(([k, l]) => (
          <button key={l} aria-pressed={ret.bench === k} className={`min-h-8 shrink-0 rounded-full px-3 text-xs font-medium ${ret.bench === k ? 'bg-fg text-bg' : 'bg-panel text-muted'}`} onClick={() => set({ benchmark: k })}>
            {l}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-muted">คิดแบบ XIRR: นับจังหวะเงินเข้าออกจริง (ซื้อ ขาย ปันผล) จึงเหมาะกับการ DCA กว่า % กำไรธรรมดา</p>
    </div>
  );
}

/** One holding: value vs cost over time. */
export function SymbolGrowth({ symbol }: { symbol: string }) {
  const { points, loading } = usePortfolioHistory();
  const short = useCompactMoney();
  const pts = useMemo(() => {
    const i = points.findIndex((p) => (p.bySymbol[symbol]?.qty ?? 0) > 0);
    return i < 0 ? [] : points.slice(Math.max(0, i - 1));
  }, [points, symbol]);
  if (pts.length < 2)
    return <div className="mt-3 flex h-[150px] items-center justify-center rounded-xl bg-panel2 text-sm text-muted">{loading ? 'กำลังโหลด…' : 'ยังไม่มีราคาย้อนหลัง'}</div>;
  const xs = pts.map((p) => msOf(p.date));
  return (
    <div className="mt-3">
      <GrowthChart
        xs={xs}
        height={160}
        zeroBase
        fmt={short}
        fmtX={xs[xs.length - 1] - xs[0] > 200 * DAY ? fmtMonth : fmtDay}
        lines={[
          { label: 'มูลค่า', color: 'var(--accent)', values: pts.map((p) => p.bySymbol[symbol]?.value ?? 0), area: true, width: 2.5 },
          { label: 'ต้นทุน', color: 'var(--muted)', values: pts.map((p) => p.bySymbol[symbol]?.invested ?? 0), dash: true, width: 1.5 },
        ]}
      />
    </div>
  );
}
