import { useEffect, useRef, useState } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { useDrawings, NEEDED_POINTS } from '../../../store/drawingStore';
import { fmtPrice } from '../../../lib/format';
import { Icon } from '../../common/Icon';

const MAG = 120; // magnifier diameter (CSS px)
const ZOOM = 2;
const LIFT = 90; // how far above the finger the magnifier sits

interface Props {
  chart: () => IChartApi | null;
  priceAt: (y: number) => number | null;
  onPlace: (x: number, y: number) => void;
  onHover: (x: number | null, y: number | null) => void;
  onCancel: () => void;
  hint?: string;
}

/**
 * Captures touches while a drawing tool is active, so placing points never pans the chart.
 * Touch down → magnifier follows the finger → lift to place the point.
 */
export function DrawOverlay({ chart, priceAt, onPlace, onHover, onCancel, hint }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mag = useRef<HTMLCanvasElement>(null);
  const shot = useRef<HTMLCanvasElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const tool = useDrawings((s) => s.tool);
  const pending = useDrawings((s) => s.pending);

  const local = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    shot.current = chart()?.takeScreenshot() ?? null;
    const p = local(e);
    setPos(p);
    onHover(p.x, p.y);
  };
  const move = (e: React.PointerEvent) => {
    if (!pos) return;
    const p = local(e);
    setPos(p);
    onHover(p.x, p.y);
  };
  const up = (e: React.PointerEvent) => {
    if (!pos) return;
    const p = local(e);
    setPos(null);
    shot.current = null;
    onPlace(p.x, p.y);
    onHover(null, null);
  };

  // draw the zoomed region around the finger
  useEffect(() => {
    const c = mag.current;
    const src = shot.current;
    if (!c || !src || !pos || !box.current) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = MAG * dpr;
    c.height = MAG * dpr;
    const ctx = c.getContext('2d')!;
    const scale = src.width / box.current.clientWidth;
    const half = MAG / ZOOM / 2;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(src, (pos.x - half) * scale, (pos.y - half) * scale, half * 2 * scale, half * 2 * scale, 0, 0, c.width, c.height);
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1 * dpr;
    ctx.beginPath();
    ctx.moveTo(c.width / 2, 0);
    ctx.lineTo(c.width / 2, c.height);
    ctx.moveTo(0, c.height / 2);
    ctx.lineTo(c.width, c.height / 2);
    ctx.stroke();
  }, [pos]);

  const need = tool ? NEEDED_POINTS[tool] : 1;
  const magnet = useDrawings((s) => s.magnet);
  const msg = hint ?? (pending.length === 0 ? (need === 1 ? 'แตะตรงที่จะวาง' : 'แตะจุดแรก') : 'แตะจุดที่สอง');
  const price = pos ? priceAt(pos.y) : null;
  const magTop = pos ? Math.max(4, pos.y - LIFT - MAG) : 0;
  const magLeft = pos ? Math.min(Math.max(4, pos.x - MAG / 2), (box.current?.clientWidth ?? 0) - MAG - 4) : 0;

  return (
    <div
      ref={box}
      className="absolute inset-0 z-10 touch-none"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setPos(null)}
    >
      <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-panel/95 py-1 pr-1 pl-4 text-sm shadow-lg ring-1 ring-line">
          <span>{msg}</span>
          <button
            className={`tap flex items-center gap-1 rounded-full px-2 text-xs ${magnet ? 'text-accent-ink' : 'text-muted'}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              useDrawings.getState().setMagnet(!magnet);
            }}
            aria-label="แม่เหล็ก"
          >
            <Icon name="magnet" size={18} /> {magnet ? 'ดูดราคา' : 'อิสระ'}
          </button>
          <button
            className="tap rounded-full px-3 text-accent"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onCancel();
            }}
          >
            ยกเลิก
          </button>
        </div>
      </div>
      {pos && (
        <div className="pointer-events-none absolute" style={{ top: magTop, left: magLeft }}>
          <canvas ref={mag} style={{ width: MAG, height: MAG }} className="rounded-full shadow-xl ring-2 ring-accent" />
          {price != null && <div className="num mt-1 text-center text-xs font-semibold">{fmtPrice(price)}</div>}
        </div>
      )}
    </div>
  );
}
