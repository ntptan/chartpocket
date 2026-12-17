import { useEffect, useRef, useState } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { useDrawings, NEEDED_POINTS } from '../../../store/drawingStore';
import { fmtPrice } from '../../../lib/format';
import { Icon } from '../../common/Icon';
import { TOOLS } from './DrawSheet';
import { isWaveType, WAVE_LABELS, WAVE_MIN_POINTS } from '../../../lib/elliott';
import { useChart } from '../../../store/chartStore';
import { toast } from '../../../store/uiStore';
import { useDesktop } from '../../../lib/hooks/useDesktop';

/** keys held while drawing: Shift locks the angle, Ctrl / ⌘ flips the magnet for this point */
export interface DrawMods {
  shift: boolean;
  ctrl: boolean;
}
const modsOf = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): DrawMods => ({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey });

const MAG = 120; // magnifier diameter (CSS px)
const ZOOM = 2;
const LIFT = 90; // how far above the finger the magnifier sits

interface Props {
  chart: () => IChartApi | null;
  priceAt: (y: number) => number | null;
  onPlace: (x: number, y: number, mods?: DrawMods) => void;
  onHover: (x: number | null, y: number | null, mods?: DrawMods) => void;
  onCancel: () => void;
  /** brush: the finished stroke in pixels */
  onStroke: (pts: { x: number; y: number }[]) => void;
  hint?: string;
}

/**
 * Captures touches while a drawing tool is active, so placing points never pans the chart.
 * Touch down → magnifier follows the finger → lift to place the point.
 */
export function DrawOverlay({ chart, priceAt, onPlace, onHover, onCancel, onStroke, hint }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mag = useRef<HTMLCanvasElement>(null);
  const shot = useRef<HTMLCanvasElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number; mouse: boolean } | null>(null);
  const tool = useDrawings((s) => s.tool);
  const pending = useDrawings((s) => s.pending);
  const desk = useDesktop();
  // mouse press-drag-release draws a two-point line in one go
  const pressAt = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  // brush: the stroke being drawn (pixels)
  const [stroke, setStroke] = useState<{ x: number; y: number }[] | null>(null);

  const local = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    if (useDrawings.getState().tool === 'brush') return setStroke([local(e)]);
    // a mouse is precise already: no magnifier, the point goes where it is clicked
    const mouse = e.pointerType === 'mouse';
    shot.current = mouse ? null : (chart()?.takeScreenshot() ?? null);
    const p = local(e);
    setPos({ ...p, mouse });
    pressAt.current = mouse ? { ...p, dragged: false } : null;
    onHover(p.x, p.y, modsOf(e));
  };
  const move = (e: React.PointerEvent) => {
    const p = local(e);
    if (stroke) {
      const l = stroke[stroke.length - 1];
      if (Math.hypot(p.x - l.x, p.y - l.y) >= 3) setStroke([...stroke, p]);
      return;
    }
    const mods = modsOf(e);
    // mouse: the line follows the pointer even before a click
    if (!pos) {
      if (e.pointerType === 'mouse') onHover(p.x, p.y, mods);
      return;
    }
    const pr = pressAt.current;
    const st = useDrawings.getState();
    if (pr && !pr.dragged && st.tool && NEEDED_POINTS[st.tool] === 2 && !st.pending.length && Math.hypot(p.x - pr.x, p.y - pr.y) > 6) {
      pr.dragged = true;
      onPlace(pr.x, pr.y, mods);
    }
    setPos({ ...p, mouse: pos.mouse });
    onHover(p.x, p.y, mods);
  };
  const up = (e: React.PointerEvent) => {
    if (stroke) {
      setStroke(null);
      // shortcut: long strokes keep every nth point (max ~400), enough for a hand-drawn mark
      const n = Math.ceil(stroke.length / 400);
      const pts = stroke.filter((_, i) => i % n === 0 || i === stroke.length - 1);
      if (pts.length >= 2) onStroke(pts);
      return;
    }
    if (!pos) return;
    const p = local(e);
    setPos(null);
    shot.current = null;
    pressAt.current = null;
    onPlace(p.x, p.y, modsOf(e));
    if (e.pointerType === 'mouse') onHover(p.x, p.y, modsOf(e));
    else onHover(null, null);
  };
  // Shift / Ctrl pressed or released without moving: refresh the preview
  const last = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') && last.current) onHover(last.current.x, last.current.y, modsOf(e));
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, [onHover]);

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
  const color = useDrawings((s) => s.color);
  const wave = tool && isWaveType(tool) ? tool : null;
  const tap = desk ? 'คลิก' : 'แตะ';
  const msg =
    hint ??
    (wave
      ? pending.length === 0
        ? `${tap}จุดเริ่ม 0`
        : `${tap}ปลายคลื่น ${WAVE_LABELS[wave][pending.length]}`
      : tool === 'fibext'
        ? `${tap}จุด ${'ABC'[pending.length]}${pending.length === 0 ? ' (ต้นคลื่น)' : pending.length === 1 ? ' (ปลายคลื่น)' : ' (จุดย่อตัว)'}`
        : tool === 'channel' && pending.length === 2
          ? `${tap}ความกว้างของช่อง`
          : tool === 'brush'
            ? desk
              ? 'กดเมาส์ค้างแล้วลากเพื่อวาด'
              : 'ลากนิ้วเพื่อวาด'
          : tool === 'text' && pending.length === 0
            ? `${tap}ตรงที่จะเขียน`
      : pending.length === 0
        ? tool === 'long' || tool === 'short'
          ? `${tap}ที่ราคาจุดเข้า แล้วลากปรับ stop / เป้า`
          : need === 1
          ? `${tap}ตรงที่จะวาง`
          : desk
            ? 'คลิกจุดแรก หรือกดลากค้าง'
            : 'แตะจุดแรก'
        : `${tap}จุดที่สอง`);
  const keysTip = tool === 'brush' ? null : desk && need === 2 && !wave ? 'Shift ล็อกมุม · Ctrl สลับแม่เหล็ก' : desk ? 'Ctrl สลับแม่เหล็ก' : null;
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
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') last.current = local(e);
        move(e);
      }}
      onPointerUp={up}
      onPointerCancel={() => {
        setPos(null);
        setStroke(null);
      }}
      onPointerLeave={(e) => {
        if (!pos && e.pointerType === 'mouse') {
          last.current = null;
          onHover(null, null);
        }
      }}
    >
      <div className={`pointer-events-none absolute inset-x-0 top-[62px] flex justify-center transition-opacity lg:top-2 ${(pos && !pos.mouse) || stroke ? 'opacity-0' : ''}`}>
        <div className={`flex items-center gap-2 rounded-full bg-panel/95 py-1.5 pl-3.5 text-sm shadow-lg ring-1 ring-line lg:pointer-events-auto lg:pr-1.5 ${canFinish ? 'pointer-events-auto pr-1.5' : 'pr-3.5'}`}>
          {label && <span className="font-semibold text-accent-ink">{label}</span>}
          <span>{msg}</span>
          {keysTip && <span className="hidden text-xs text-muted xl:inline">· {keysTip}</span>}
          {need > 1 && !hint && (
            <span className="flex gap-1" aria-label={`จุดที่ ${pending.length + 1} จาก ${need}`}>
              {Array.from({ length: need }, (_, i) => (
                <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= pending.length ? 'bg-accent' : 'bg-line'}`} />
              ))}
            </span>
          )}
          {canFinish && (
            <button
              className="act -my-1 ml-1 bg-accent text-on-accent"
              {...guard}
              onClick={() => {
                if (useDrawings.getState().finish(useChart.getState().symbol))
                  toast(`นับถึงคลื่น ${WAVE_LABELS[wave!][pending.length - 1]} แล้ว — เส้นประคือเป้าคลื่นถัดไป`, 'success', 2600);
              }}
            >
              จบตรงนี้
            </button>
          )}
          {/* computer: the rail on the left switches tools; here only a way out */}
          <button
            className="-my-1 hidden h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-fg/10 lg:flex"
            {...guard}
            onClick={onCancel}
            aria-label="ยกเลิก (Esc)"
            title="ยกเลิก (Esc)"
          >
            <Icon name="x" size={16} />
          </button>
        </div>
      </div>

      {/* tool dock: switch tools, magnet and cancel without reopening the sheet */}
      <div
        className={`absolute inset-x-2 top-2 flex items-center rounded-2xl bg-panel/95 p-1 shadow-xl ring-1 ring-line transition-opacity lg:hidden ${pos || stroke ? 'pointer-events-none opacity-0' : ''}`}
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
      {stroke && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full">
          <polyline points={stroke.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}
