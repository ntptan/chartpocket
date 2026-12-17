// Small window on the chart: crypto Fear & Greed index, and (with "RSI หลาย TF" on) which timeframes are oversold.
import { useEffect, useState } from 'react';
import { fetchFng, fngAgo, fngZone, FNG_COLOR, FNG_TH, type FngPoint } from '../../lib/data/fearGreed';
import { fmtPrice } from '../../lib/format';
import { useSettings } from '../../store/settingsStore';
import { Icon } from '../common/Icon';
import { useLast } from './ChartView';
import { mtfLabel, useRsiMtf } from './rsiMtf';

const ZONES: [number, number, string][] = [
  [0, 25, FNG_COLOR.xfear],
  [25, 47, FNG_COLOR.fear],
  [47, 55, FNG_COLOR.neutral],
  [55, 76, FNG_COLOR.greed],
  [76, 100, FNG_COLOR.xgreed],
];

/** point on the half circle for a 0–100 value (0 = left, 100 = right) */
const at = (v: number, r: number) => {
  const a = Math.PI * (1 - v / 100);
  return [60 + r * Math.cos(a), 60 - r * Math.sin(a)];
};

function Gauge({ value }: { value: number }) {
  const [nx, ny] = at(value, 38);
  return (
    <svg viewBox="0 0 120 66" className="h-[66px] w-[120px]" aria-hidden>
      {ZONES.map(([a, b, c]) => {
        const [x1, y1] = at(a + 0.8, 50);
        const [x2, y2] = at(b - 0.8, 50);
        return <path key={a} d={`M${x1} ${y1} A50 50 0 0 1 ${x2} ${y2}`} stroke={c} strokeWidth={9} fill="none" opacity={fngZone(value) === fngZone((a + b) / 2) ? 1 : 0.35} />;
      })}
      <line x1={60} y1={60} x2={nx} y2={ny} stroke="var(--fg)" strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={60} cy={60} r={4} fill="var(--fg)" />
    </svg>
  );
}

function Spark({ hist }: { hist: FngPoint[] }) {
  const pts = [...hist].reverse();
  if (pts.length < 2) return null;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * 236).toFixed(1)} ${(30 - (p.value / 100) * 28).toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 236 32" className="h-8 w-full" aria-hidden>
      <line x1={0} x2={236} y1={30 - 0.5 * 28} y2={30 - 0.5 * 28} stroke="var(--line)" strokeDasharray="3 3" />
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

export function MoodWindow({ className = '' }: { className?: string }) {
  const show = useSettings((s) => s.showMood);
  const [open, setOpen] = useState(false);
  const [hist, setHist] = useState<FngPoint[] | null>(null);
  const rows = useRsiMtf((s) => s.rows);
  const level = useRsiMtf((s) => s.level);
  const price = useLast((s) => s.price);

  useEffect(() => {
    if (!show) return;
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
  }, [show]);

  if (!show) return null;
  const now = hist?.[0]?.value;
  const zone = now != null ? fngZone(now) : null;
  const overN = rows.filter((r) => r.over).length;
  if (now == null && !rows.length) return null;

  if (!open)
    return (
      <button
        className={`flex min-h-9 items-center gap-1.5 rounded-full bg-panel/95 px-3 text-xs font-semibold shadow-lg ring-1 ring-line active:bg-panel2 lg:hover:bg-panel2 ${className}`}
        onClick={() => setOpen(true)}
        aria-label={`Fear & Greed ${now ?? ''} ${zone ? FNG_TH[zone] : ''}`}
        title="ดัชนีความกลัว & โลภ (คริปโต)"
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
          <span className={`${zone ? 'border-l border-line pl-1.5' : ''} ${overN ? 'text-up' : 'text-muted'}`}>
            {overN ? `Oversold ${rows.filter((r) => r.over).map((r) => mtfLabel(r.tf)).join(' ')}` : 'ไม่มี TF Oversold'}
          </span>
        )}
      </button>
    );

  return (
    <section
      className={`w-[284px] rounded-2xl bg-panel/97 p-3 text-[12px] shadow-2xl ring-1 ring-line backdrop-blur ${className}`}
      aria-label="สถานะตลาด"
    >
      <header className="mb-1 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-fg">ความกลัว & โลภ</h3>
          <p className="text-[11px] text-muted">ตลาดคริปโต · อัปเดตวันละครั้ง</p>
        </div>
        <button className="-mt-1 -mr-1 flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-panel2 hover:text-fg" onClick={() => setOpen(false)} aria-label="ย่อ">
          <Icon name="minus" size={16} />
        </button>
      </header>
      {now != null && zone ? (
        <>
          <div className="flex items-end gap-2">
            <Gauge value={now} />
            <div className="pb-1">
              <div className="num text-[26px] leading-none font-semibold" style={{ color: FNG_COLOR[zone] }}>
                {now}
              </div>
              <div className="mt-1 font-semibold" style={{ color: FNG_COLOR[zone] }}>
                {FNG_TH[zone]}
              </div>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1 text-center">
            {(
              [
                ['เมื่อวาน', 1],
                ['7 วันก่อน', 7],
                ['30 วันก่อน', 30],
              ] as const
            ).map(([l, d]) => {
              const v = fngAgo(hist!, d);
              return (
                <div key={d} className="rounded-lg bg-panel2 py-1">
                  <div className="text-[10px] text-muted">{l}</div>
                  <div className="num font-semibold" style={{ color: v == null ? undefined : FNG_COLOR[fngZone(v)] }}>
                    {v ?? '–'}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-1.5">
            <Spark hist={hist!} />
          </div>
          <p className="text-[11px] leading-snug text-muted">กลัวมาก = คนเทขาย มักเป็นช่วงสะสม · โลภมาก = ระวังย่อ</p>
        </>
      ) : (
        <p className="py-2 text-muted">โหลดดัชนีไม่ได้ตอนนี้</p>
      )}
      {rows.length > 0 && (
        <div className="mt-3 border-t border-line pt-2">
          <h4 className="mb-1 font-semibold text-fg">
            RSI หลาย TF <span className="font-normal text-muted">· Oversold เมื่อ ≤ {level}</span>
          </h4>
          <ul className="space-y-0.5">
            {rows.map((r) => {
              const dist = price && r.price != null ? ((r.price - price) / price) * 100 : null;
              return (
                <li key={r.tf} className="num flex items-center gap-2 py-0.5">
                  <span className="w-7 font-semibold text-fg">{mtfLabel(r.tf)}</span>
                  <span className={`w-8 font-semibold ${r.over ? 'text-up' : 'text-fg'}`}>{Math.round(r.rsi)}</span>
                  {r.price == null ? (
                    <span className="text-muted">ยังห่างเขตมาก</span>
                  ) : r.over ? (
                    <span className="flex min-w-0 items-center gap-1 whitespace-nowrap text-up">
                      <span className="h-1.5 w-1.5 rounded-full bg-up" /> Oversold · ออกที่ {fmtPrice(r.price)}
                    </span>
                  ) : (
                    <span className="whitespace-nowrap text-muted">
                      เข้าที่ {fmtPrice(r.price)}
                      {dist != null && ` (${dist.toFixed(1)}%)`}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
