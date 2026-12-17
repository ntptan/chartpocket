import type {
  IChartApi,
  IPrimitivePaneRenderer,
  ISeriesPrimitiveAxisView,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  SeriesType,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Candle, Drawing, DrawingPoint, DrawingType } from '../../../types';
import { analyzeWaves, drawingWaveOpts, endWave, waveName, isCorrective, snapPivot, isWaveType, KIND_TAG, waveBreak, waveChannel, waveLabel, waveRunOn, type WaveKind } from '../../../lib/elliott';
import { channelOffset, fibExtLevels } from '../../../lib/drawGeom';
import { positionOutcome, positionStats, type PositionKind } from '../../../lib/position';

/** canvas dash pattern for a drawing's line style */
export const dashOf = (d: Pick<Drawing, 'dash'>): number[] => (d.dash === 'dashed' ? [7, 5] : d.dash === 'dotted' ? [1.5, 4] : []);
/** line width for a drawing's thickness (thin / normal / thick) */
const widthOf = (d: Pick<Drawing, 'width'>, selected: boolean) => (d.width === 1 ? 1 : d.width === 3 ? 3.2 : 1.6) + (selected ? 0.9 : 0);

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/** Converts between chart pixels and (time, price), extrapolating beyond the loaded bars. */
export class Geometry {
  constructor(
    private chart: IChartApi,
    private series: ISeriesApi<SeriesType>,
    private candles: () => Candle[],
    private tfSec: () => number,
  ) {}

  private logicalOf(time: number): number | null {
    const c = this.candles();
    if (!c.length) return null;
    const step = this.tfSec();
    if (time >= c[c.length - 1].time) return c.length - 1 + (time - c[c.length - 1].time) / step;
    if (time <= c[0].time) return (time - c[0].time) / step;
    let lo = 0;
    let hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid].time <= time) lo = mid;
      else hi = mid;
    }
    const span = c[hi].time - c[lo].time || 1;
    return lo + (time - c[lo].time) / span;
  }

  x(time: number): number | null {
    const l = this.logicalOf(time);
    if (l == null || !isFinite(l)) return null;
    const ts = this.chart.timeScale();
    // lightweight-charts answers 0 for a fractional index (a daily point on a weekly chart,
    // anything past the last bar): place it between the two whole bars around it
    const a = Math.floor(l);
    const xa = ts.logicalToCoordinate(a as Logical);
    if (xa == null || l === a) return xa;
    const xb = ts.logicalToCoordinate((a + 1) as Logical);
    return xb == null ? null : xa + (xb - xa) * (l - a);
  }

  y(price: number): number | null {
    return this.series.priceToCoordinate(price);
  }

  /** price / time as the axes write them (for the axis labels of a selected drawing) */
  priceText(price: number): string {
    return this.series.priceFormatter().format(price);
  }
  timeText(time: number): string {
    const f = this.chart.options().localization.timeFormatter;
    return f ? f(time as UTCTimestamp) : new Date(time * 1000).toLocaleDateString();
  }

  /** number of bars between two times (fractional, signed) */
  bars(t1: number, t2: number): number | null {
    const a = this.logicalOf(t1);
    const b = this.logicalOf(t2);
    return a == null || b == null ? null : b - a;
  }

  /** freehand: the exact spot, time between bars kept (toPoint snaps to a bar) */
  toFree(x: number, y: number): DrawingPoint | null {
    const c = this.candles();
    const ts = this.chart.timeScale();
    const i0 = ts.coordinateToLogical(x);
    const x0 = i0 == null ? null : ts.logicalToCoordinate(i0);
    const price = this.series.coordinateToPrice(y);
    if (i0 == null || x0 == null || price == null || !c.length) return null;
    // coordinateToLogical rounds to a bar: add the part between bars back
    const l = i0 + (x - x0) / ts.options().barSpacing;
    const step = this.tfSec();
    const last = c.length - 1;
    let time: number;
    if (l >= last) time = c[last].time + (l - last) * step;
    else if (l <= 0) time = c[0].time + l * step;
    else {
      const i = Math.floor(l);
      time = c[i].time + (c[i + 1].time - c[i].time) * (l - i);
    }
    return { time, price: price as number };
  }

  toPoint(x: number, y: number, magnet = false): DrawingPoint | null {
    const c = this.candles();
    const l = this.chart.timeScale().coordinateToLogical(x);
    const price = this.series.coordinateToPrice(y);
    if (l == null || price == null || !c.length) return null;
    const i = Math.round(l);
    let time: number;
    if (i >= 0 && i < c.length) time = c[i].time;
    else if (i >= c.length) time = c[c.length - 1].time + (i - (c.length - 1)) * this.tfSec();
    else time = c[0].time + i * this.tfSec();
    let p = price as number;
    // magnet: jump to the bar's open/high/low/close when the finger is near one of them
    if (magnet && i >= 0 && i < c.length) {
      let best = 28;
      for (const v of [c[i].open, c[i].high, c[i].low, c[i].close]) {
        const vy = this.y(v);
        if (vy != null && Math.abs(vy - y) < best) {
          best = Math.abs(vy - y);
          p = v;
        }
      }
    }
    return { time, price: p };
  }

  /**
   * Wave points: the high (side 1) or low (side -1) of the most extreme bar within 2 bars of x, when the
   * pointer is near it (side 0 = whichever of the bar's high / low is closer). null = place normally.
   */
  toPivot(x: number, y: number, side: 1 | -1 | 0): DrawingPoint | null {
    const c = this.candles();
    const l = this.chart.timeScale().coordinateToLogical(x);
    if (l == null || !c.length) return null;
    const i = Math.round(l);
    if (i < 0 || i >= c.length) return null;
    let s = side;
    if (s === 0) {
      const hy = this.y(c[i].high);
      const ly = this.y(c[i].low);
      if (hy == null || ly == null) return null;
      s = Math.abs(hy - y) <= Math.abs(ly - y) ? 1 : -1;
    }
    const j = snapPivot(c, i, s);
    const price = s > 0 ? c[j].high : c[j].low;
    const py = this.y(price);
    if (py == null || Math.abs(py - y) > 56) return null;
    return { time: c[j].time, price };
  }
}

interface State {
  drawings: Drawing[];
  pending: DrawingPoint[];
  pendingType: DrawingType | null;
  hoverPoint: DrawingPoint | null;
  selectedId: string | null;
  /** under the mouse (computer): drawn a little bolder, with faint handles */
  hoverId: string | null;
  hidden: boolean;
  /** off: no wave targets at all */
  waveTargets: boolean;
}

let H = 0; // pane height of the current frame (set in draw)

/** where the ray from a through b leaves the visible area */
function rayEnd(a: { x: number; y: number }, b: { x: number; y: number }, W: number, Hh: number): { x: number; y: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (!dx && !dy) return b;
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (W - a.x) / dx);
  if (dx < 0) t = Math.min(t, -a.x / dx);
  if (dy > 0) t = Math.min(t, (Hh - a.y) / dy);
  if (dy < 0) t = Math.min(t, -a.y / dy);
  if (!isFinite(t) || t < 1) t = 1;
  return { x: a.x + dx * t, y: a.y + dy * t };
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

class Renderer implements IPrimitivePaneRenderer {
  private waveFocus: string | null = null;
  constructor(private src: DrawingsPrimitive) {}

  draw(target: CanvasRenderingTarget2D): void {
    const s = this.src.state;
    const g = this.src.geo;
    if (!g || s.hidden) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width;
      H = mediaSize.height;
      // only one wave count shows its targets, so it is clear whose they are: the selected one, else the latest
      const isWave = (d: Drawing) => isWaveType(d.type);
      const shown = s.drawings.filter((d) => !d.off);
      const sel = shown.find((d) => d.id === s.selectedId && isWave(d));
      let focus = sel ?? null;
      if (!focus) for (const d of shown) if (isWave(d) && (!focus || d.updatedAt > focus.updatedAt)) focus = d;
      this.waveFocus = s.waveTargets ? (focus?.id ?? null) : null;
      labelSlots.length = 0;
      for (const d of shown) this.drawOne(ctx, W, d, d.id === s.selectedId, d.id === s.hoverId);
      // in-progress drawing (first point placed, preview to finger)
      if (s.pendingType && s.pending.length) {
        const pts = s.hoverPoint ? [...s.pending, s.hoverPoint] : s.pending;
        this.drawOne(
          ctx,
          W,
          {
            id: '_',
            symbol: '',
            type: s.pendingType,
            points: pts,
            color: '#94a3b8',
            updatedAt: 0,
          },
          true,
        );
      }
    });
  }

  private drawOne(ctx: CanvasRenderingContext2D, W: number, d: Drawing, selected: boolean, hovered = false) {
    const g = this.src.geo!;
    const xy = d.points.map((p) => ({ x: g.x(p.time), y: g.y(p.price) }));
    if (d.type === 'brush') return drawBrush(ctx, d, xy, selected, hovered);
    if (xy.some((p) => p.y == null)) return;
    ctx.save();
    ctx.strokeStyle = d.color;
    ctx.fillStyle = d.color;
    ctx.lineWidth = widthOf(d, selected) + (hovered && !selected ? 0.6 : 0);
    const dash = dashOf(d);
    ctx.setLineDash(dash);
    ctx.lineCap = d.dash === 'dotted' ? 'round' : 'butt';
    ctx.font = '11px system-ui, sans-serif';
    const fmt = (v: number) => (Math.abs(v) >= 1 ? v.toFixed(2) : v.toPrecision(4));

    if (d.type === 'vline') {
      if (xy[0].x == null) return ctx.restore();
      ctx.beginPath();
      ctx.moveTo(xy[0].x, 0);
      ctx.lineTo(xy[0].x, H);
      ctx.stroke();
    } else if (d.type === 'hline') {
      const y = xy[0].y as number;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    } else if (d.type === 'text' && xy[0].x != null) {
      const box = textBox(d, xy[0].x, xy[0].y as number);
      ctx.font = box.font;
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      ctx.setLineDash([]);
      box.lines.forEach((ln, i) => {
        const ty = box.y + 4 + i * box.lh;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(15,23,42,0.85)';
        ctx.strokeText(ln, box.x + 6, ty);
        ctx.fillStyle = d.color;
        ctx.fillText(ln, box.x + 6, ty);
      });
      ctx.textBaseline = 'alphabetic';
      if (selected || hovered) {
        ctx.strokeStyle = d.color;
        ctx.globalAlpha = selected ? 0.8 : 0.4;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(box.x, box.y, box.w, box.h);
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    } else if ((d.type === 'long' || d.type === 'short') && xy.length === 3 && xy.every((p) => p.x != null)) {
      drawPosition(g, ctx, W, d, xy as { x: number; y: number }[], d.id !== '_' ? this.src.bars() : []);
    } else if (isWaveType(d.type) && xy.length >= 2 && xy.every((p) => p.x != null)) {
      drawWaves(g, ctx, W, d, xy as { x: number; y: number }[], selected, fmt, d.id !== '_' ? this.src.bars() : [], d.id === '_' || d.id === this.waveFocus);
    } else if (xy.length >= 2 && xy.every((p) => p.x != null)) {
      const [a, b] = xy as { x: number; y: number }[];
      if (d.type === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const len = 10 + ctx.lineWidth * 2;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - len * Math.cos(ang - 0.45), b.y - len * Math.sin(ang - 0.45));
        ctx.lineTo(b.x - len * Math.cos(ang + 0.45), b.y - len * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
      } else if (d.type === 'channel') {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        const q = channelPts(g, d);
        if (q) {
          ctx.beginPath();
          ctx.moveTo(q.a2.x, q.a2.y);
          ctx.lineTo(q.b2.x, q.b2.y);
          ctx.stroke();
          ctx.globalAlpha = 0.1;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(q.b2.x, q.b2.y);
          ctx.lineTo(q.a2.x, q.a2.y);
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = 0.6;
          ctx.setLineDash([5, 5]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo((a.x + q.a2.x) / 2, (a.y + q.a2.y) / 2);
          ctx.lineTo((b.x + q.b2.x) / 2, (b.y + q.b2.y) / 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      } else if (d.type === 'fibext') {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        xy.forEach((p, i) => (i ? ctx.lineTo(p.x as number, p.y as number) : ctx.moveTo(p.x as number, p.y as number)));
        ctx.stroke();
        ctx.restore();
        if (d.points.length >= 3) {
          const c = xy[2] as { x: number; y: number };
          const right = Math.max(c.x + 40, W - 60);
          for (const lv of fibExtLevels(d.points[0], d.points[1], d.points[2], d.levels)) {
            const y = g.y(lv.price);
            if (y == null) continue;
            ctx.globalAlpha = lv.level === 1 || lv.level === 1.618 ? 1 : 0.7;
            ctx.beginPath();
            ctx.moveTo(c.x, y);
            ctx.lineTo(right, y);
            ctx.stroke();
            ctx.fillText(`${lv.level} (${fmt(lv.price)})`, c.x + 4, y - 3);
          }
          ctx.globalAlpha = 1;
        }
      } else if (d.type === 'trend') {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (d.type === 'ray') {
        const e = rayEnd(a, b, W, H);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(e.x, e.y);
        ctx.stroke();
      } else if (d.type === 'measure') {
        const p0 = d.points[0].price;
        const p1 = d.points[1].price;
        const up = p1 >= p0;
        const col = up ? '#22c55e' : '#ef4444';
        const l = Math.min(a.x, b.x);
        const t = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x);
        const h = Math.abs(b.y - a.y);
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.16;
        ctx.fillRect(l, t, w, h);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = col;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        const diff = p1 - p0;
        const pct = p0 ? (diff / p0) * 100 : 0;
        const nb = g.bars(d.points[0].time, d.points[1].time);
        const text = `${diff >= 0 ? '+' : ''}${fmt(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)${nb != null ? ` · ${Math.abs(Math.round(nb))} แท่ง` : ''}`;
        ctx.font = '600 12px system-ui, sans-serif';
        const tw = ctx.measureText(text).width + 14;
        const bx = Math.min(Math.max(4, l + w / 2 - tw / 2), W - tw - 4);
        const by = up ? Math.max(4, t - 26) : Math.min(H - 26, t + h + 4);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 22, 6);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(text, bx + 7, by + 15);
      } else if (d.type === 'prange') {
        // price range: two price levels across the span, an arrow from the first to the second, the gap in the middle
        const p0 = d.points[0].price;
        const diff = d.points[1].price - p0;
        const l = Math.min(a.x, b.x);
        const r = Math.max(a.x, b.x);
        const t = Math.min(a.y, b.y);
        const h = Math.abs(b.y - a.y);
        const cx = (l + r) / 2;
        ctx.globalAlpha = 0.12;
        ctx.fillRect(l, t, r - l, h);
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(l, a.y);
        ctx.lineTo(r, a.y);
        ctx.moveTo(l, b.y);
        ctx.lineTo(r, b.y);
        ctx.moveTo(cx, a.y);
        ctx.lineTo(cx, b.y);
        const dir = b.y > a.y ? -1 : 1;
        ctx.moveTo(cx - 5, b.y + dir * 7);
        ctx.lineTo(cx, b.y);
        ctx.lineTo(cx + 5, b.y + dir * 7);
        ctx.stroke();
        const pct = p0 ? (diff / p0) * 100 : 0;
        const text = `${diff >= 0 ? '+' : ''}${fmt(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
        ctx.font = '600 12px system-ui, sans-serif';
        const tw = ctx.measureText(text).width + 14;
        const bx = Math.min(Math.max(4, cx - tw / 2), W - tw - 4);
        // label past the end point, outside the box
        const by = b.y <= a.y ? Math.max(4, b.y - 28) : Math.min(H - 26, b.y + 6);
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 22, 6);
        ctx.fill();
        // white / yellow picks need dark text
        const n = parseInt(d.color.slice(1, 7), 16);
        const light = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160;
        ctx.fillStyle = light ? '#0c131e' : '#fff';
        ctx.fillText(text, bx + 7, by + 15);
      } else if (d.type === 'rect') {
        ctx.globalAlpha = 0.15;
        ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        ctx.globalAlpha = 1;
        ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      } else if (d.type === 'fib') {
        const p0 = d.points[0].price;
        const p1 = d.points[1].price;
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x, W - 60);
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash(dash);
        ctx.globalAlpha = 1;
        for (const lv of d.levels ?? FIB_LEVELS) {
          const price = p1 + (p0 - p1) * lv;
          const y = g.y(price);
          if (y == null) continue;
          ctx.beginPath();
          ctx.moveTo(left, y);
          ctx.lineTo(right, y);
          ctx.stroke();
          ctx.fillText(`${lv} (${fmt(price)})`, left + 4, y - 3);
        }
      }
    }
    if (d.text && TEXT_ON.has(d.type)) drawLabel(ctx, W, d, xy);
    if (xy.length === 1 && xy[0].x != null && d.type !== 'hline' && d.type !== 'vline' && d.type !== 'text') {
      // first point of a two-point drawing
      ctx.beginPath();
      ctx.arc(xy[0].x, xy[0].y as number, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (selected || (hovered && !d.locked)) {
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 2;
      if (!selected) ctx.globalAlpha = 0.55;
      for (const p of xy) {
        if (p.y == null) continue;
        const x = d.type === 'hline' ? W / 2 : p.x;
        if (x == null) continue;
        ctx.beginPath();
        ctx.arc(x, p.y, selected ? 7 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/** freehand stroke: no handles (too many points), a dashed box around it when selected */
function drawBrush(ctx: CanvasRenderingContext2D, d: Drawing, xy: { x: number | null; y: number | null }[], selected: boolean, hovered: boolean) {
  const q = xy.filter((p): p is { x: number; y: number } => p.x != null && p.y != null);
  if (q.length < 2) return;
  ctx.save();
  ctx.strokeStyle = d.color;
  ctx.lineWidth = (d.width === 1 ? 1.5 : d.width === 3 ? 4 : 2.5) + (selected || hovered ? 0.8 : 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dashOf(d));
  ctx.beginPath();
  ctx.moveTo(q[0].x, q[0].y);
  for (let i = 1; i < q.length; i++) ctx.lineTo(q[i].x, q[i].y);
  ctx.stroke();
  if (selected) {
    const xs = q.map((p) => p.x);
    const ys = q.map((p) => p.y);
    const l = Math.min(...xs) - 6;
    const t = Math.min(...ys) - 6;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(l, t, Math.max(...xs) + 6 - l, Math.max(...ys) + 6 - t);
  }
  ctx.restore();
}

/** drawings that can carry a text label (typed in the style panel), like the text option of a pro chart app */
export const TEXT_ON = new Set<Drawing['type']>(['trend', 'ray', 'arrow', 'channel', 'hline', 'vline', 'rect']);

/** label above a line (turned along it, kept upright) / at the right of a horizontal line / along a vertical one / inside the top of a box */
function drawLabel(ctx: CanvasRenderingContext2D, W: number, d: Drawing, xy: { x: number | null; y: number | null }[]) {
  const lines = d.text!.split('\n');
  const p = xy as { x: number; y: number }[];
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.lineJoin = 'round';
  const lh = 15;
  let ox = 0;
  let oy = 0;
  let ang = 0;
  ctx.textAlign = 'center';
  if (d.type === 'hline') {
    ox = W - 12;
    oy = p[0].y;
    ctx.textAlign = 'right';
  } else if (d.type === 'vline') {
    if (p[0].x == null) return ctx.restore();
    ox = p[0].x;
    oy = 12;
    ang = -Math.PI / 2; // reads bottom-up, ending at the top
    ctx.textAlign = 'right';
  } else if (d.type === 'rect') {
    if (p.length < 2 || p[1].x == null) return ctx.restore();
    ox = (p[0].x + p[1].x) / 2;
    oy = Math.min(p[0].y, p[1].y) + 6 + lh * lines.length; // inside, top
  } else {
    if (p.length < 2 || p[1].x == null) return ctx.restore();
    ox = (p[0].x + p[1].x) / 2;
    oy = (p[0].y + p[1].y) / 2;
    ang = Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x);
    if (Math.abs(ang) > Math.PI / 2) ang += Math.PI; // never upside down
  }
  ctx.translate(ox, oy);
  ctx.rotate(ang);
  lines.forEach((ln, i) => {
    const y = -6 - (lines.length - 1 - i) * lh;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15,23,42,0.85)';
    ctx.strokeText(ln, 0, y);
    ctx.fillStyle = d.color;
    ctx.fillText(ln, 0, y);
  });
  ctx.restore();
}

const POS_UP = '#22c55e';
const POS_DOWN = '#ef4444';

/** Long / short plan: a green box to the target, a red one to the stop, R:R and what the price did since. */
function drawPosition(g: Geometry, ctx: CanvasRenderingContext2D, W: number, d: Drawing, xy: { x: number; y: number }[], bars: Candle[]) {
  const kind = d.type as PositionKind;
  const [e, st, tg] = d.points;
  const l = Math.min(xy[0].x, xy[1].x);
  const r = Math.max(xy[0].x, xy[1].x, l + 24);
  const ye = xy[0].y;
  const ys = xy[1].y;
  const yt = xy[2].y;
  const w = r - l;
  ctx.setLineDash([]);
  const zone = (y: number, col: string) => {
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.18;
    ctx.fillRect(l, Math.min(ye, y), w, Math.abs(y - ye));
    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.strokeRect(l, Math.min(ye, y), w, Math.abs(y - ye));
    ctx.globalAlpha = 1;
  };
  zone(yt, POS_UP);
  zone(ys, POS_DOWN);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(l, ye);
  ctx.lineTo(r, ye);
  ctx.stroke();
  const s = positionStats(kind, e.price, st.price, tg.price);
  const out = bars.length ? positionOutcome(kind, e.time, st.time, e.price, st.price, tg.price, bars) : null;
  // the path of the price inside the box once the trade is on
  if (out && (out.result === 'target' || out.result === 'stop')) {
    const x2 = g.x(out.time);
    if (x2 != null) {
      ctx.fillStyle = out.result === 'target' ? POS_UP : POS_DOWN;
      ctx.globalAlpha = 0.22;
      const yEnd = out.result === 'target' ? yt : ys;
      ctx.fillRect(l, Math.min(ye, yEnd), Math.max(0, Math.min(x2, r) - l), Math.abs(yEnd - ye));
      ctx.globalAlpha = 1;
    }
  }
  const pct = (v: number) => `${v.toFixed(2)}%`;
  const fmtp = (v: number) => g.priceText(v);
  ctx.font = '600 11px system-ui, sans-serif';
  const label = (text: string, y: number, col: string, left = false) => {
    const tw = ctx.measureText(text).width + 12;
    // the entry's label starts right of its handle; the others sit centred above / below the box
    const bx = Math.min(Math.max(2, left ? l + 12 : l + w / 2 - tw / 2), W - tw - 2);
    ctx.fillStyle = col;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, y - 9, tw, 18, 5);
    else ctx.rect(bx, y - 9, tw, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(text, bx + 6, y + 4);
  };
  const up = kind === 'long' ? -1 : 1; // which way the target box grows on screen
  label(`เป้า ${fmtp(tg.price)} · +${pct(s.rewardPct)}`, yt + up * 12, POS_UP);
  label(`Stop ${fmtp(st.price)} · −${pct(s.riskPct)}`, ys - up * 12, POS_DOWN);
  const state =
    !s.valid ? 'stop / เป้าผิดฝั่ง' : out?.result === 'target' ? 'ถึงเป้าแล้ว' : out?.result === 'stop' ? 'โดน stop แล้ว' : out?.result === 'open' ? 'อยู่ในไม้' : '';
  label(`${kind === 'long' ? 'Long' : 'Short'} · R:R ${s.rr.toFixed(2)}${state ? ` · ${state}` : ''}`, ye, !s.valid ? POS_DOWN : 'rgba(15,23,42,0.88)', true);
}

/** the parallel line of a channel (needs the third point) */
function channelPts(g: Geometry, d: Drawing) {
  if (d.points.length < 3) return null;
  const [a, b, c] = d.points;
  const off = channelOffset(a, b, c);
  const xa = g.x(a.time);
  const xb = g.x(b.time);
  const ya = g.y(a.price + off);
  const yb = g.y(b.price + off);
  if (xa == null || xb == null || ya == null || yb == null) return null;
  return { a2: { x: xa, y: ya }, b2: { x: xb, y: yb } };
}

let measureCtx: CanvasRenderingContext2D | null = null;
/** where a text drawing's words sit (its point is the top-left corner) */
function textBox(d: Drawing, x: number, y: number) {
  const size = d.width === 1 ? 12 : d.width === 3 ? 19 : 14;
  const font = `600 ${size}px system-ui, sans-serif`;
  const lines = (d.text || 'ข้อความ').split('\n');
  measureCtx ??= document.createElement('canvas').getContext('2d');
  let w = 0;
  if (measureCtx) {
    measureCtx.font = font;
    for (const l of lines) w = Math.max(w, measureCtx.measureText(l).width);
  } else w = Math.max(...lines.map((l) => l.length)) * size * 0.6;
  const lh = Math.round(size * 1.35);
  return { x, y, w: w + 12, h: lines.length * lh + 8, lh, font, lines };
}

/** Text on a dark pill, so candles underneath don't hide it. */
function pillText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  const tw = ctx.measureText(text).width;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(15,23,42,0.82)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - 4, y - 10, tw + 8, 14, 7);
  else ctx.rect(x - 4, y - 10, tw + 8, 14);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** Elliott count: legs (red when a rule is broken), wave labels, ratios, and the next wave's targets. */
/** wave labels drawn so far in this frame, so counts that share a point don't print on top of each other */
const labelSlots: { x: number; y: number }[] = [];

function drawWaves(
  g: Geometry,
  ctx: CanvasRenderingContext2D,
  W: number,
  d: Drawing,
  xy: { x: number; y: number }[],
  selected: boolean,
  fmt: (v: number) => string,
  bars: Candle[],
  /** the count whose targets / break level / channel are drawn (one at a time) */
  focus: boolean,
) {
  const kind = d.type as WaveKind;
  // every level says which count it belongs to
  const tag = kind === 'elliott' && d.variant === 'diagonal' ? 'Diagonal' : KIND_TAG[kind];
  const corrective = isCorrective(kind);
  const prices = d.points.map((p) => p.price);
  const opts = drawingWaveOpts(d);
  const show = {
    targets: focus && d.show?.targets !== false,
    ratios: d.show?.ratios !== false,
    channel: focus && d.show?.channel !== false,
  };
  const w = analyzeWaves(kind, prices, opts);
  // price already went through the level that breaks this count: no more targets, say so on the line
  const broken = bars.length ? waveBreak(kind, d.points, bars, opts) : null;
  if (broken || !show.targets) {
    w.targets = [];
    w.zone = null;
    w.timeTargets = [];
  }
  const bad = new Set(w.issues.map((i) => i.wave));
  const BAD = '#ef4444';
  const right = W - 4;

  // Elliott channel: faint dashed lines from their first point on to the right edge
  const ch = show.channel && !broken ? waveChannel(kind, d.points, opts.diagonal) : null;
  if (ch) {
    ctx.save();
    ctx.strokeStyle = d.color;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    for (const [p, q] of ch) {
      const ax = g.x(p.time);
      const ay = g.y(p.price);
      const bx = g.x(q.time);
      const by = g.y(q.price);
      if (ax == null || ay == null || bx == null || by == null || bx === ax) continue;
      const k = (by - ay) / (bx - ax);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(right, ay + k * (right - ax));
      ctx.stroke();
    }
    ctx.restore();
  }

  // legs ('none' = labels only; a faint guide while picked so the count can still be edited)
  const noLegs = d.dash === 'none';
  ctx.save();
  if (noLegs) {
    ctx.globalAlpha = selected ? 0.3 : 0;
    ctx.setLineDash([4, 4]);
  }
  for (let i = 1; i < xy.length; i++) {
    ctx.strokeStyle = bad.has(i) ? BAD : d.color;
    ctx.beginPath();
    ctx.moveTo(xy[i - 1].x, xy[i - 1].y);
    ctx.lineTo(xy[i].x, xy[i].y);
    ctx.stroke();
  }
  ctx.restore();

  // the last wave went on past its point: a faint dotted leg on to the new extreme, with an open ring there
  const run = (focus || selected) && !broken && bars.length ? waveRunOn(kind, d.points, bars, opts) : null;
  const rx = run ? g.x(run.time) : null;
  const ry = run ? g.y(run.price) : null;
  if (run && rx != null && ry != null) {
    const end = xy[xy.length - 1];
    ctx.save();
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(rx, ry);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(rx, ry, 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // ratio of each leg beside its middle, on a dark pill so candles don't hide it
  ctx.font = `${selected ? 600 : 500} 10px system-ui, sans-serif`;
  for (const r of show.ratios ? w.ratios : []) {
    const a = xy[r.wave - 1];
    const b = xy[r.wave];
    // A-B-C ratios sit left of the leg, 1-5 ratios right of it, so two counts on the same legs don't collide
    const tw = ctx.measureText(r.text).width;
    const x = corrective ? (a.x + b.x) / 2 - tw - 8 : (a.x + b.x) / 2 + 6;
    pillText(ctx, r.text, x, (a.y + b.y) / 2 + 3, bad.has(r.wave) ? BAD : selected ? '#e2e8f0' : 'rgba(148,163,184,0.95)');
  }

  // targets for the next wave: dashed levels from the last point to the right edge
  const last = xy[xy.length - 1];
  // where two ways of projecting agree: a shaded band (at least 6px tall so it shows)
  if (w.zone) {
    const y1 = g.y(w.zone.hi);
    const y2 = g.y(w.zone.lo);
    if (y1 != null && y2 != null) {
      const mid = (y1 + y2) / 2;
      const h = Math.max(6, Math.abs(y2 - y1));
      ctx.save();
      ctx.fillStyle = d.color;
      ctx.globalAlpha = 0.16;
      ctx.fillRect(last.x, mid - h / 2, right - last.x, h);
      ctx.restore();
    }
  }
  ctx.font = '600 10px system-ui, sans-serif';
  for (const t of w.targets) {
    const y = g.y(t.price);
    if (y == null) continue;
    // the target inside the agreement band gets a mark
    const inZone = w.zone && t.price >= w.zone.lo - 1e-9 && t.price <= w.zone.hi + 1e-9;
    ctx.globalAlpha = t.strong ? 0.95 : 0.55;
    ctx.strokeStyle = d.color;
    ctx.lineWidth = t.strong ? 1.6 : 1;
    ctx.setLineDash([5, 4]);
    const text = `${tag} · ${w.next} ${t.ratio} · ${fmt(t.price)}${inZone ? ' · โซน' : ''}`;
    const tw = ctx.measureText(text).width;
    // near the right edge the level starts further left, so its label still fits
    const x0 = Math.min(last.x, right - tw - 8);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.setLineDash([]);
    pillText(ctx, text, right - tw - 2, y - 3, d.color);
  }
  ctx.globalAlpha = 1;
  if (w.invalid != null && show.targets) {
    const y = g.y(w.invalid);
    if (y != null) {
      ctx.strokeStyle = BAD;
      ctx.lineWidth = 1;
      ctx.globalAlpha = broken ? 1 : 0.7;
      ctx.setLineDash(broken ? [] : [2, 3]);
      const end = endWave(kind, d.points.length);
      const text = `${tag} · ${
        broken
          ? end
            ? `ผ่าน ${end} ${fmt(w.invalid)} แล้ว · ${end} ยังไม่จบ`
            : `หลุด ${fmt(w.invalid)} แล้ว · นับนี้ใช้ไม่ได้`
          : end
            ? `${end} ยังไม่จบถ้าผ่าน ${fmt(w.invalid)}`
            : `นับผิดถ้าผ่าน ${fmt(w.invalid)}`
      }`;
      const tw = ctx.measureText(text).width;
      ctx.beginPath();
      ctx.moveTo(Math.min(last.x, right - tw - 8), y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.setLineDash([]);
      pillText(ctx, text, right - tw - 2, y + 12, BAD);
      ctx.globalAlpha = 1;
    }
  }

  // what is being counted ("Running Flat", "Impulse · Wave 5 Extension"): only while it is being drawn
  // (live, with the point under the pointer), edited (selected / dragged) or offered by "help me count"
  const working = selected || d.id === '_' || d.id.startsWith('_assist');
  if (xy.length >= 3 && working) {
    ctx.font = '600 11px system-ui, sans-serif';
    const name = waveName(kind, w, opts);
    // at the front end of the count: beside the last point's label (above a peak, below a trough)
    const end = xy[xy.length - 1];
    const i = xy.length - 1;
    const up = (i % 2 === 1) === w.dir > 0;
    const cy = end.y + (up ? -1 : 1) * (corrective ? 36 : 15);
    const tw = ctx.measureText(name).width;
    // right of the label, or left of it when the right edge is too close
    const x0 = end.x + 16 + tw + 8 <= right ? end.x + 16 : end.x - 16 - tw;
    pillText(ctx, name, Math.max(4, x0), Math.max(14, cy + 4), broken || bad.size ? BAD : d.color);
  }

  // Fibonacci time: a faint vertical line where the next wave may end (the 1.0 duration)
  const tt = w.timeTargets.find((t) => t.strong);
  const tx = tt ? g.x(tt.time) : null;
  if (tt && tx != null && tx > last.x + 8 && tx < right) {
    ctx.save();
    ctx.strokeStyle = d.color;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(tx, 0);
    ctx.lineTo(tx, H || 2000);
    ctx.stroke();
    ctx.restore();
    ctx.font = '600 10px system-ui, sans-serif';
    const text = `${tag} · เวลา ${w.next}`;
    pillText(ctx, text, Math.min(tx + 4, right - ctx.measureText(text).width - 2), 14, d.color);
  }

  // wave labels (1 2 3 / i ii iii / (1) (2) (3)), in rings or bare, above peaks and below troughs
  ctx.setLineDash([]);
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < xy.length; i++) {
    const up = i === 0 ? w.dir < 0 : (i % 2 === 1) === w.dir > 0;
    // A-B-C labels sit one ring further out, so a shared point shows both (e.g. 5 and 0, or 2 and A)
    const off = corrective ? 36 : 15;
    let cy = xy[i].y + (up ? -off : off);
    // another count already put a label here (nested counts share points, e.g. X and (0)): step further out
    for (let k = 0; k < 4 && labelSlots.some((q) => Math.abs(q.x - xy[i].x) < 18 && Math.abs(q.y - cy) < 18); k++) cy += up ? -21 : 21;
    labelSlots.push({ x: xy[i].x, y: cy });
    const broke = bad.has(i);
    const label = waveLabel(kind, i, d.labels);
    if (d.noRing) {
      // bare label: a dark outline keeps it readable over candles
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(15,23,42,0.9)';
      ctx.strokeText(label, xy[i].x, cy + 0.5);
    } else {
      // ring grows into a pill for longer labels like "iii" or "(3)"
      const r = 9;
      const half = Math.max(0, ctx.measureText(label).width / 2 + 5 - r);
      ctx.fillStyle = 'rgba(15,23,42,0.92)';
      ctx.strokeStyle = broke ? BAD : d.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (half > 0 && ctx.roundRect) ctx.roundRect(xy[i].x - half - r, cy - r, 2 * (half + r), 2 * r, r);
      else ctx.arc(xy[i].x, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = broke ? BAD : d.color;
    ctx.fillText(label, xy[i].x, cy + 0.5);
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

/** white or dark text, whichever reads on the line's colour */
function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#0f172a' : '#fff';
}

function axisView(coordinate: number, text: string, color: string): ISeriesPrimitiveAxisView {
  return {
    coordinate: () => coordinate,
    text: () => text,
    textColor: () => inkOn(color),
    backColor: () => color,
    visible: () => true,
    tickVisible: () => true,
  };
}

class PaneView implements IPrimitivePaneView {
  constructor(private src: DrawingsPrimitive) {}
  renderer(): IPrimitivePaneRenderer {
    return new Renderer(this.src);
  }
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  state: State = {
    drawings: [],
    pending: [],
    pendingType: null,
    hoverPoint: null,
    selectedId: null,
    hoverId: null,
    hidden: false,
    waveTargets: true,
  };
  geo: Geometry | null = null;
  private requestUpdate: (() => void) | null = null;
  private views = [new PaneView(this)];

  constructor(
    private candles: () => Candle[],
    private tfSec: () => number,
  ) {}

  bars(): Candle[] {
    return this.candles();
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this.geo = new Geometry(p.chart as IChartApi, p.series, this.candles, this.tfSec);
    this.requestUpdate = p.requestUpdate;
  }

  detached(): void {
    this.geo = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  setState(p: Partial<State>): void {
    this.state = { ...this.state, ...p };
    this.requestUpdate?.();
  }

  /** the drawing whose points get labels on the axes: the selected one, else the one under the mouse */
  private labelled(): Drawing | null {
    const s = this.state;
    if (s.hidden) return null;
    const id = s.selectedId ?? s.hoverId;
    return s.drawings.find((d) => d.id === id && !d.off && d.type !== 'brush') ?? null;
  }

  /** price-axis labels: every horizontal line's price, plus the points of the selected drawing */
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const g = this.geo;
    const s = this.state;
    if (!g || s.hidden) return [];
    const lab = this.labelled();
    const out: ISeriesPrimitiveAxisView[] = [];
    for (const d of s.drawings) {
      if (d.off || d.id.startsWith('_')) continue;
      const pts = d.type === 'hline' ? d.points.slice(0, 1) : d === lab && d.type !== 'vline' ? d.points : [];
      const pos = d.type === 'long' || d.type === 'short';
      pts.forEach((p, i) => {
        const y = g.y(p.price);
        if (y == null) return;
        out.push(axisView(y, g.priceText(p.price), pos ? ['#64748b', POS_DOWN, POS_UP][i] : d.color));
      });
    }
    return out;
  }

  /** time-axis labels for the points of the selected drawing */
  timeAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const g = this.geo;
    const d = this.labelled();
    if (!g || !d || d.type === 'hline') return [];
    const out: ISeriesPrimitiveAxisView[] = [];
    const seen = new Set<number>();
    for (const p of d.points) {
      if (seen.has(p.time)) continue;
      seen.add(p.time);
      const x = g.x(p.time);
      if (x == null) continue;
      out.push(axisView(x, g.timeText(p.time), d.color));
    }
    return out;
  }

  /** Returns the drawing under (x, y), and the index of a handle if one was hit. */
  hit(x: number, y: number, width: number, handlesOf?: string | null): { id: string; handle: number | null } | null {
    const g = this.geo;
    if (!g || this.state.hidden) return null;
    const TOL = 14;
    for (const d of [...this.state.drawings].reverse()) {
      if (d.off) continue;
      const xy = d.points.map((p) => ({
        x: d.type === 'hline' ? width / 2 : g.x(p.time),
        y: g.y(p.price),
      }));
      if (d.type === 'brush') {
        for (let i = 1; i < xy.length; i++) {
          const p = xy[i - 1];
          const q = xy[i];
          if (p.x != null && p.y != null && q.x != null && q.y != null && segDist(x, y, p.x, p.y, q.x, q.y) < TOL) return { id: d.id, handle: null };
        }
        continue;
      }
      if (d.id === this.state.selectedId || (handlesOf && d.id === handlesOf)) {
        const h = xy.findIndex((p) => p.x != null && p.y != null && Math.hypot(p.x - x, p.y - y) < 22);
        if (h >= 0) return { id: d.id, handle: h };
      }
      if (xy.some((p) => p.y == null)) continue;
      if (d.type === 'vline') {
        if (xy[0].x != null && Math.abs(xy[0].x - x) < TOL) return { id: d.id, handle: null };
        continue;
      }
      if (d.type === 'hline') {
        if (Math.abs((xy[0].y as number) - y) < TOL) return { id: d.id, handle: null };
        continue;
      }
      if (xy.some((p) => p.x == null)) continue;
      if (d.type === 'text') {
        const bx = textBox(d, xy[0].x as number, xy[0].y as number);
        if (x >= bx.x - 4 && x <= bx.x + bx.w + 4 && y >= bx.y - 4 && y <= bx.y + bx.h + 4) return { id: d.id, handle: null };
        continue;
      }
      if (d.type === 'channel' || d.type === 'fibext') {
        const q = xy as { x: number; y: number }[];
        for (let i = 1; i < q.length; i++) if (segDist(x, y, q[i - 1].x, q[i - 1].y, q[i].x, q[i].y) < TOL) return { id: d.id, handle: null };
        if (d.type === 'channel') {
          const c2 = channelPts(g, d);
          if (c2) {
            if (segDist(x, y, c2.a2.x, c2.a2.y, c2.b2.x, c2.b2.y) < TOL) return { id: d.id, handle: null };
            // inside the band
            const lo = Math.min(q[0].x, q[1].x);
            const hi = Math.max(q[0].x, q[1].x);
            if (x >= lo && x <= hi) {
              const t = q[1].x === q[0].x ? 0 : (x - q[0].x) / (q[1].x - q[0].x);
              const y1 = q[0].y + (q[1].y - q[0].y) * t;
              const y2 = c2.a2.y + (c2.b2.y - c2.a2.y) * t;
              if (y >= Math.min(y1, y2) && y <= Math.max(y1, y2)) return { id: d.id, handle: null };
            }
          }
        } else if (q.length >= 3) {
          for (const lv of fibExtLevels(d.points[0], d.points[1], d.points[2], d.levels)) {
            const ly = g.y(lv.price);
            if (ly != null && x >= q[2].x && x <= Math.max(q[2].x + 40, width - 60) && Math.abs(ly - y) < TOL / 2) return { id: d.id, handle: null };
          }
        }
        continue;
      }
      if (d.type === 'long' || d.type === 'short') {
        const q = xy as { x: number; y: number }[];
        if (q.length < 3) continue;
        const l = Math.min(q[0].x, q[1].x);
        const r = Math.max(q[0].x, q[1].x, l + 24);
        const t = Math.min(q[1].y, q[2].y);
        const bt = Math.max(q[1].y, q[2].y);
        if (x >= l - 4 && x <= r + 4 && y >= t - 4 && y <= bt + 4) return { id: d.id, handle: null };
        continue;
      }
      if (isWaveType(d.type)) {
        const q = xy as { x: number; y: number }[];
        for (let i = 1; i < q.length; i++) if (segDist(x, y, q[i - 1].x, q[i - 1].y, q[i].x, q[i].y) < TOL) return { id: d.id, handle: null };
        continue;
      }
      const [a, b] = xy as { x: number; y: number }[];
      if ((d.type === 'trend' || d.type === 'arrow') && segDist(x, y, a.x, a.y, b.x, b.y) < TOL) return { id: d.id, handle: null };
      if (d.type === 'ray') {
        const e = rayEnd(a, b, width, H || 2000);
        if (segDist(x, y, a.x, a.y, e.x, e.y) < TOL) return { id: d.id, handle: null };
      }
      if (d.type === 'rect' || d.type === 'fib' || d.type === 'measure' || d.type === 'prange') {
        const l = Math.min(a.x, b.x) - TOL;
        const r = Math.max(a.x, b.x) + TOL;
        const t = Math.min(a.y, b.y) - TOL;
        const bt = Math.max(a.y, b.y) + TOL;
        if (x >= l && x <= r && y >= t && y <= bt) return { id: d.id, handle: null };
      }
    }
    return null;
  }
}

export type { UTCTimestamp };
