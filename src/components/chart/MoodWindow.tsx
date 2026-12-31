// Small window on the chart: crypto Fear & Greed index, and (with "RSI หลาย TF" on) which timeframes are oversold.
import { useEffect, useState } from 'react';
import { fetchFng, fngAgo, fngZone, FNG_COLOR, FNG_TH, type FngPoint } from '../../lib/data/fearGreed';
import { isCrypto } from '../../lib/data/symbols';
import { fmtPrice } from '../../lib/format';
import { useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { useSettings } from '../../store/settingsStore';
import { Icon } from '../common/Icon';
import { useLast } from './chartState';
import { mtfLabel, useRsiMtf, type MtfRow } from './rsiMtf';

const ZONES: [number, number, string][] = [
  [0, 25, FNG_COLOR.xfear],
  [25, 47, FNG_COLOR.fear],
  [47, 55, FNG_COLOR.neutral],
  [55, 76, FNG_COLOR.greed],
  [76, 100, FNG_COLOR.xgreed],
];

/** 0–100 bar split into the five zones, the current zone bright, a knob at the value */
function Scale({ value }: { value: number }) {
  const z = fngZone(value);
  return (
    <div className="mt-2.5 mb-1" aria-hidden>
      <div className="relative flex h-1.5 gap-0.5">
        {ZONES.map(([a, b, c]) => (
          <span key={a} className="rounded-full" style={{ flex: b - a, background: c, opacity: fngZone((a + b) / 2) === z ? 1 : 0.28 }} />
        ))}
      <span
        className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel shadow"
        style={{ left: `${Math.min(98, Math.max(2, value))}%`, background: FNG_COLOR[z] }}
      />
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-muted">
        <span>กลัว</span>
        <span>โลภ</span>
      </div>
    </div>
  );
}

/** last 30 days: line + soft fill, coloured from fear (bottom, red) to greed (top, green) */
function Spark({ hist }: { hist: FngPoint[] }) {
  const pts = [...hist].reverse();
  if (pts.length < 2) return null;
  const W = 240;
  const y = (v: number) => 38 - (v / 100) * 36;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * W).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} 40`} preserveAspectRatio="none" className="h-10 w-full" aria-hidden>
      <defs>
        <linearGradient id="fng-g" x1="0" y1="0" x2="0" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={FNG_COLOR.xgreed} />
          <stop offset="0.5" stopColor={FNG_COLOR.neutral} />
          <stop offset="1" stopColor={FNG_COLOR.xfear} />
        </linearGradient>
      </defs>
      <line x1={0} x2={W} y1={y(50)} y2={y(50)} stroke="var(--line)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      <path d={`${d} L${W} 40 L0 40 Z`} fill="url(#fng-g)" opacity={0.12} />
      <path d={d} fill="none" stroke="url(#fng-g)" strokeWidth={1.75} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** one timeframe: RSI, then the oversold and overbought prices (filled when price is in that zone) */
function Row({ r, price }: { r: MtfRow; price: number | null }) {
  const cell = (key: 'os' | 'ob', p: number | null) => {
    const on = r.state === key;
    const tone = key === 'os' ? 'text-os' : 'text-ob';
    if (p == null)
      return (
        <span className="text-muted" title="ต้องลงต่ำกว่า 0 ถึงจะถึง">
          ไกลมาก
        </span>
      );
    const dist = price ? ((p - price) / price) * 100 : null;
    return (
      <button
        // tap = set a price alert at this level
        className={`min-w-0 rounded-md px-1.5 py-0.5 text-left leading-tight active:bg-panel2 lg:hover:ring-1 lg:hover:ring-line ${on ? (key === 'os' ? 'bg-os/15' : 'bg-ob/15') : ''}`}
        title={`${on ? 'อยู่ในเขตแล้ว · ราคานี้คือที่จะออกจากเขต' : 'ราคาที่จะเข้าเขต'} · แตะเพื่อตั้งเตือน`}
        aria-label={`ตั้งเตือนที่ ${fmtPrice(p)} (${mtfLabel(r.tf)} ${key === 'os' ? 'Oversold' : 'Overbought'})`}
        onClick={() => useUi.getState().open('alerts', { createPrice: p })}
      >
        <span className={`block truncate font-semibold ${on ? tone : 'text-fg'}`}>
          {on && <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${key === 'os' ? 'bg-os' : 'bg-ob'}`} />}
          {fmtPrice(p)}
        </span>
        <span className={`block text-[10px] ${on ? tone : 'text-muted'}`}>
          {on ? 'ออกจากเขตที่' : dist != null ? `${dist >= 0 ? '+' : ''}${dist.toFixed(1)}%` : ''}
        </span>
      </button>
    );
  };
  return (
    <>
      <span className="font-semibold text-fg">{mtfLabel(r.tf)}</span>
      <span className={`font-semibold ${r.state === 'os' ? 'text-os' : r.state === 'ob' ? 'text-ob' : 'text-fg'}`}>{Math.round(r.rsi)}</span>
      {cell('os', r.os)}
      {cell('ob', r.ob)}
    </>
  );
}

/** `docked` = computer right panel, under the watchlist: full width, opens expanded */
export function MoodWindow({ className = '', docked = false }: { className?: string; docked?: boolean }) {
  const show = useSettings((s) => s.showMood);
  const [open, setOpen] = useState(docked);
  const [hist, setHist] = useState<FngPoint[] | null>(null);
  const rows = useRsiMtf((s) => s.rows);
  const low = useRsiMtf((s) => s.low);
  const high = useRsiMtf((s) => s.high);
  const price = useLast((s) => s.price);
  // the index is for crypto: on a stock / gold only the RSI part shows
  const crypto = isCrypto(useChart((s) => s.symbol));

  useEffect(() => {
    if (!show || !crypto) return;
    let off = false;
    const load = () =>
      fetchFng()
        .then((h) => !off && setHist(h))
        .catch(() => !off && setHist((h) => h ?? []));
    load();
    const t = setInterval(load, 30 * 60_000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [show, crypto]);

  if (!show) return null;
  const now = crypto ? hist?.[0]?.value : undefined;
  const zone = now != null ? fngZone(now) : null;
  const tfs = (k: 'os' | 'ob') => rows.filter((r) => r.state === k).map((r) => mtfLabel(r.tf)).join(' ');
  const osTf = tfs('os');
  const obTf = tfs('ob');
  if (now == null && !rows.length) return null;

  if (!open)
    return (
      <button
        className={`flex min-h-9 items-center gap-1.5 rounded-full bg-panel/95 px-3 text-xs font-semibold shadow-lg ring-1 ring-line active:bg-panel2 lg:hover:bg-panel2 ${docked ? 'm-2 justify-center' : ''} ${className}`}
        onClick={() => setOpen(true)}
        aria-label={crypto ? `Fear & Greed ${now ?? ''} ${zone ? FNG_TH[zone] : ''}` : 'RSI หลาย TF'}
        title={crypto ? 'ดัชนีความกลัว & โลภ (คริปโต)' : 'RSI หลาย TF'}
      >
        {zone && (
          <>
            <span className="h-2 w-2 rounded-full" style={{ background: FNG_COLOR[zone] }} />
            <span className="text-muted">F&G</span>
            <span className="num" style={{ color: FNG_COLOR[zone] }}>
              {now}
            </span>
          </>
        )}
        {rows.length > 0 && (
          <span className={`flex items-center gap-1.5 ${zone ? 'border-l border-line pl-1.5' : ''}`}>
            {osTf && <span className="text-os">Oversold {osTf}</span>}
            {obTf && <span className="text-ob">Overbought {obTf}</span>}
            {!osTf && !obTf && <span className="text-muted">RSI ปกติทุก TF</span>}
          </span>
        )}
      </button>
    );

  return (
    <section
      className={`p-3 text-[12px] ${docked ? 'border-t border-line' : 'w-[284px] rounded-2xl bg-panel/97 shadow-2xl ring-1 ring-line backdrop-blur'} ${className}`}
      aria-label="สถานะตลาด"
    >
      <header className="mb-1 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-fg">{crypto ? 'ความกลัว & โลภ' : 'RSI หลาย TF'}</h3>
          <p className="text-[11px] text-muted">{crypto ? 'ตลาดคริปโต · อัปเดตวันละครั้ง' : 'ราคาที่ RSI แต่ละ TF เข้า/ออกเขต'}</p>
        </div>
        <button className="-mt-1 -mr-1 flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-panel2 hover:text-fg" onClick={() => setOpen(false)} aria-label="ย่อ">
          <Icon name="minus" size={16} />
        </button>
      </header>
      {now != null && zone ? (
        <>
          <div className="flex items-baseline gap-2">
            <span className="num text-[30px] leading-none font-semibold" style={{ color: FNG_COLOR[zone] }}>
              {now}
            </span>
            <span className="text-[14px] font-semibold" style={{ color: FNG_COLOR[zone] }}>
              {FNG_TH[zone]}
            </span>
          </div>
          <Scale value={now} />
          <div className="mt-2 grid grid-cols-3 divide-x divide-line text-center">
            {(
              [
                ['เมื่อวาน', 1],
                ['7 วันก่อน', 7],
                ['30 วันก่อน', 30],
              ] as const
            ).map(([l, d]) => {
              const v = fngAgo(hist!, d);
              return (
                <div key={d}>
                  <div className="text-[10.5px] text-muted">{l}</div>
                  <div className="num text-[14px] font-semibold" style={{ color: v == null ? undefined : FNG_COLOR[fngZone(v)] }}>
                    {v ?? '–'}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2">
            <Spark hist={hist!} />
            <div className="flex justify-between text-[10px] text-muted">
              <span>30 วันก่อน</span>
              <span>วันนี้</span>
            </div>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-muted">กลัวมาก = คนเทขาย มักเป็นช่วงสะสม · โลภมาก = ระวังย่อ</p>
        </>
      ) : crypto ? (
        <p className="py-2 text-muted">โหลดดัชนีไม่ได้ตอนนี้</p>
      ) : null}
      {rows.length > 0 && (
        <div className={crypto ? 'mt-3 border-t border-line pt-2' : 'pt-1'}>
          {crypto && <h4 className="mb-1 font-semibold text-fg">RSI หลาย TF</h4>}
          <div className="num grid grid-cols-[28px_30px_1fr_1fr] items-center gap-x-2 gap-y-1">
            <span />
            <span className="text-[10px] text-muted">RSI</span>
            <span className="text-[10px] text-os" title="Oversold">OS · ≤ {low}</span>
            <span className="text-[10px] text-ob" title="Overbought">OB · ≥ {high}</span>
            {rows.map((r) => (
              <Row key={r.tf} r={r} price={price} />
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-muted">ราคาที่ RSI ของ TF นั้นถึงระดับ · อยู่ในเขตแล้ว = ราคาที่จะออกจากเขต · แตะราคาเพื่อตั้งเตือน</p>
        </div>
      )}
    </section>
  );
}
