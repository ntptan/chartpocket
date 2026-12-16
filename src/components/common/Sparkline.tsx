/** Tiny trend line; the last point follows the live price. Colour = direction over the window. */
export function Sparkline({ data, last, w = 64, h = 28 }: { data: number[]; last?: number; w?: number; h?: number }) {
  const pts = last != null && data.length ? [...data.slice(0, -1), last] : data;
  if (pts.length < 2) return <span style={{ width: w, height: h }} className="inline-block" aria-hidden />;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;
  const step = w / (pts.length - 1);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join('');
  const up = pts[pts.length - 1] >= pts[0];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className={up ? 'text-up' : 'text-down'} aria-hidden>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
