import { useEffect, useMemo, useRef, useState } from 'react';

export interface ChartLine {
  label: string;
  color: string;
  /** aligned with `xs`; null = no value there */
  values: (number | null)[];
  dash?: boolean;
  /** soft fill under the line */
  area?: boolean;
  width?: number;
}

interface Props {
  /** timestamps (ms), ascending — the x axis is proportional to time */
  xs: number[];
  lines: ChartLine[];
  /** shaded range (e.g. low–high forecast) */
  band?: { lo: (number | null)[]; hi: (number | null)[]; color: string };
  fmt: (v: number) => string;
  fmtX: (t: number) => string;
  height?: number;
  /** draws a "วันนี้" marker at this timestamp */
  now?: number;
  /** y axis starts at zero (money totals) instead of fitting the data */
  zeroBase?: boolean;
}

const PAD = { l: 4, r: 4, t: 10, b: 22 };

/** 2–4 round gridline values inside [lo, hi] (e.g. 0, 20k, 40k). */
function niceTicks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 3;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
    // keep labels off the very top edge, where they would clip
    if (hi - v > (hi - lo) * 0.04) out.push(+v.toPrecision(12));
  }
  return out.reverse();
}

/** Lightweight SVG line chart with touch scrubbing. Used for portfolio growth and DCA forecasts. */
export function GrowthChart({ xs, lines, band, fmt, fmtX, height = 190, now, zeroBase }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(340);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 340));
    ro.observe(el);
    setW(el.clientWidth || 340);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const vals: number[] = [];
    for (const l of lines) for (const v of l.values) if (v != null && Number.isFinite(v)) vals.push(v);
    if (band) for (const v of [...band.lo, ...band.hi]) if (v != null && Number.isFinite(v)) vals.push(v);
    if (!xs.length || !vals.length) return null;
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (zeroBase) lo = Math.min(0, lo);
    if (hi === lo) {
      hi += Math.abs(hi) * 0.05 || 1;
      lo -= Math.abs(lo) * 0.05 || 1;
    }
    const pad = (hi - lo) * 0.08;
    if (!zeroBase || lo < 0) lo -= pad;
    hi += pad;
    const x0 = xs[0];
    const x1 = xs[xs.length - 1] === x0 ? x0 + 1 : xs[xs.length - 1];
    const iw = w - PAD.l - PAD.r;
    const ih = height - PAD.t - PAD.b;
    const X = (t: number) => PAD.l + ((t - x0) / (x1 - x0)) * iw;
    const Y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * ih;
    return { lo, hi, X, Y, iw, ih };
  }, [xs, lines, band, w, height, zeroBase]);

  if (!geo) return <div style={{ height }} className="flex items-center justify-center text-sm text-muted">ยังไม่มีข้อมูล</div>;
  const { X, Y, lo, hi } = geo;

  const path = (vals: (number | null)[]) => {
    let d = '';
    let pen = false;
    vals.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const areaPath = (vals: (number | null)[]) => {
    const idx = vals.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
    if (idx.length < 2) return '';
    const yb = Y(zeroBase ? Math.max(lo, 0) : lo);
    return `${path(vals)}L${X(xs[idx[idx.length - 1]]).toFixed(1)},${yb.toFixed(1)}L${X(xs[idx[0]]).toFixed(1)},${yb.toFixed(1)}Z`;
  };
  const bandPath = () => {
    if (!band) return '';
    const top: string[] = [];
    const bot: string[] = [];
    xs.forEach((t, i) => {
      const a = band.hi[i];
      const b = band.lo[i];
      if (a == null || b == null) return;
      top.push(`${X(t).toFixed(1)},${Y(a).toFixed(1)}`);
      bot.unshift(`${X(t).toFixed(1)},${Y(b).toFixed(1)}`);
    });
    return top.length > 1 ? `M${top.join('L')}L${bot.join('L')}Z` : '';
  };

  const pick = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const x = clientX - r.left;
    let best = 0;
    let bd = Infinity;
    xs.forEach((t, i) => {
      const dd = Math.abs(X(t) - x);
      if (dd < bd && lines.some((l) => l.values[i] != null)) {
        bd = dd;
        best = i;
      }
    });
    setHover(best);
  };

  const ticks = niceTicks(lo, hi);
  const h = hover;

  return (
    <div
      ref={box}
      className="relative w-full touch-pan-y select-none"
      style={{ height }}
      onPointerDown={(e) => pick(e.clientX)}
      onPointerMove={(e) => (e.pointerType === 'mouse' || e.buttons) && pick(e.clientX)}
      onPointerLeave={() => setHover(null)}
      onPointerUp={(e) => e.pointerType !== 'mouse' && setTimeout(() => setHover(null), 1500)}
    >
      <svg width={w} height={height} className="absolute inset-0" aria-hidden>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={PAD.l} x2={w - PAD.r} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeDasharray="2 4" />
            <text x={w - PAD.r} y={Y(v) - 3} textAnchor="end" fontSize="10" fill="var(--muted)">
              {fmt(v)}
            </text>
          </g>
        ))}
        {band && <path d={bandPath()} fill={band.color} opacity={0.16} />}
        {lines.map((l) => l.area && <path key={l.label + 'a'} d={areaPath(l.values)} fill={l.color} opacity={0.12} />)}
        {lines.map((l) => (
          <path
            key={l.label}
            d={path(l.values)}
            fill="none"
            stroke={l.color}
            strokeWidth={l.width ?? 2}
            strokeDasharray={l.dash ? '5 4' : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {now != null && now > xs[0] && now < xs[xs.length - 1] && (
          <g>
            <line x1={X(now)} x2={X(now)} y1={PAD.t} y2={height - PAD.b} stroke="var(--muted)" strokeDasharray="1 3" />
            <text x={X(now) + 4} y={PAD.t + 8} fontSize="10" fill="var(--muted)">
              วันนี้
            </text>
          </g>
        )}
        <text x={PAD.l} y={height - 6} fontSize="10" fill="var(--muted)">
          {fmtX(xs[0])}
        </text>
        <text x={w - PAD.r} y={height - 6} fontSize="10" fill="var(--muted)" textAnchor="end">
          {fmtX(xs[xs.length - 1])}
        </text>
        {h != null && (
          <g>
            <line x1={X(xs[h])} x2={X(xs[h])} y1={PAD.t} y2={height - PAD.b} stroke="var(--fg)" opacity={0.35} />
            {lines.map((l) => l.values[h] != null && <circle key={l.label} cx={X(xs[h])} cy={Y(l.values[h]!)} r={3.5} fill={l.color} stroke="var(--panel)" strokeWidth={1.5} />)}
          </g>
        )}
      </svg>
      {h != null && (
        <div
          className="pointer-events-none absolute top-0 z-10 min-w-32 rounded-xl border border-line bg-panel px-2.5 py-1.5 text-xs shadow-lg"
          style={{ left: Math.min(Math.max(0, X(xs[h]) - 64), w - 140) }}
        >
          <div className="mb-0.5 text-muted">{fmtX(xs[h])}</div>
          {lines.map(
            (l) =>
              l.values[h] != null && (
                <div key={l.label} className="num flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
                  <span className="flex-1 text-muted">{l.label}</span>
                  <b>{fmt(l.values[h]!)}</b>
                </div>
              ),
          )}
        </div>
      )}
    </div>
  );
}
