import { useEffect, useRef, useState } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { useDrawings, NEEDED_POINTS } from '../../../store/drawingStore';
import { fmtPrice } from '../../../lib/format';
import { Icon } from '../../common/Icon';
import { TOOLS } from './DrawSheet';
import { WAVE_LABELS, WAVE_MIN_POINTS } from '../../../lib/elliott';
import { useChart } from '../../../store/chartStore';
import { toast } from '../../../store/uiStore';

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
  const [pos, setPos] = useState<{ x: number; y: number; mouse: boolean } | null>(null);
  const tool = useDrawings((s) => s.tool);
  const pending = useDrawings((s) => s.pending);

  const local = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    // a mouse is precise already: no magnifier, the point goes where it is clicked
    const mouse = e.pointerType === 'mouse';
    shot.current = mouse ? null : (chart()?.takeScreenshot() ?? null);
    const p = local(e);
    setPos({ ...p, mouse });
    onHover(p.x, p.y);
  };
  const move = (e: React.PointerEvent) => {
    const p = local(e);
    // mouse: the line follows the pointer even before a click
    if (!pos) {
      if (e.pointerType === 'mouse') onHover(p.x, p.y);
      return;
    }
    setPos({ ...p, mouse: pos.mouse });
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
  const wave = tool === 'elliott' || tool === 'abc' ? tool : null;
  const msg =
    hint ??
    (wave
      ? pending.length === 0
        ? 'แตะจุดเริ่ม 0'
        : `แตะปลายคลื่น ${WAVE_LABELS[wave][pending.length]}`
      : pending.length === 0
        ? need === 1
          ? 'แตะตรงที่จะวาง'
          : 'แตะจุดแรก'
        : 'แตะจุดที่สอง');
  const canFinish = !!wave && pending.length >= WAVE_MIN_POINTS[wave];
  const price = pos ? priceAt(pos.y) : null;
  const magTop = pos ? Math.max(4, pos.y - LIFT - MAG) : 0;
  const magLeft = pos ? Math.min(Math.max(4, pos.x - MAG / 2), (box.current?.clientWidth ?? 0) - MAG - 4) : 0;
  const label = tool ? TOOLS.find((t) => t.type === tool)?.label : null;
  // controls must not start a point
  const guard = {
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  };
  const dock = useRef<HTMLDivElement>(null);
  // keep the active tool in view when the dock scrolls
  useEffect(() => {
    dock.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [tool]);

  return (
    <div
      ref={box}
      className="absolute inset-0 z-10 touch-none [@media(pointer:fine)]:cursor-crosshair"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setPos(null)}
      onPointerLeave={(e) => !pos && e.pointerType === 'mouse' && onHover(null, null)}
    >
      <div className={`pointer-events-none absolute inset-x-0 top-[62px] flex justify-center transition-opacity ${pos ? 'opacity-0' : ''}`}>
        <div className={`flex items-center gap-2 rounded-full bg-panel/95 py-1.5 pl-3.5 text-sm shadow-lg ring-1 ring-line ${canFinish ? 'pointer-events-auto pr-1.5' : 'pr-3.5'}`}>
          {label && <span className="font-semibold text-accent-ink">{label}</span>}
          <span>{msg}</span>
          {need > 1 && !hint && (
            <span className="flex gap-1" aria-label={`จุดที่ ${pending.length + 1} จาก ${need}`}>
              {Array.from({ length: need }, (_, i) => (
                <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= pending.length ? 'bg-accent' : 'bg-line'}`} />
              ))}
            </span>
          )}
          {canFinish && (
            <button
              className="-my-1 ml-1 min-h-9 rounded-full bg-accent px-3 text-xs font-semibold text-on-accent"
              {...guard}
              onClick={() => {
                if (useDrawings.getState().finish(useChart.getState().symbol))
                  toast(`นับถึงคลื่น ${WAVE_LABELS[wave!][pending.length - 1]} แล้ว — เส้นประคือเป้าคลื่นถัดไป`, 'success', 2600);
              }}
            >
              จบตรงนี้
            </button>
          )}
        </div>
      </div>

      {/* tool dock: switch tools, magnet and cancel without reopening the sheet */}
      <div
        className={`absolute inset-x-2 top-2 flex items-center rounded-2xl bg-panel/95 p-1 shadow-xl ring-1 ring-line transition-opacity ${pos ? 'pointer-events-none opacity-0' : ''}`}
        {...guard}
      >
        {tool ? (
          <div ref={dock} className="no-scrollbar flex min-w-0 flex-1 overflow-x-auto">
            {TOOLS.map((t) => (
              <button
                key={t.type}
                className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-xl ${tool === t.type ? 'bg-accent text-on-accent' : 'text-fg'}`}
                onClick={() => useDrawings.getState().setTool(t.type)}
                aria-label={t.label}
                aria-pressed={tool === t.type}
              >
                <Icon name={t.icon} size={20} />
              </button>
            ))}
          </div>
        ) : (
          <span className="min-w-0 flex-1 px-3 text-sm text-muted">ย้ายจุด</span>
        )}
        <span className="mx-1 h-7 w-px shrink-0 bg-line" />
        <button
          className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-xl ${magnet ? 'text-accent-ink' : 'text-muted'}`}
          onClick={() => useDrawings.getState().setMagnet(!magnet)}
          aria-label={magnet ? 'แม่เหล็ก: ดูดเข้าราคา' : 'แม่เหล็ก: วางอิสระ'}
          aria-pressed={magnet}
        >
          <Icon name="magnet" size={20} />
        </button>
        <button className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl text-muted" onClick={onCancel} aria-label="ยกเลิก">
          <Icon name="x" size={20} />
        </button>
      </div>
      {pos && !pos.mouse && (
        <div className="pointer-events-none absolute" style={{ top: magTop, left: magLeft }}>
          <canvas ref={mag} style={{ width: MAG, height: MAG }} className="rounded-full shadow-xl ring-2 ring-accent" />
          {price != null && <div className="num mt-1 text-center text-xs font-semibold">{fmtPrice(price)}</div>}
        </div>
      )}
    </div>
  );
}
