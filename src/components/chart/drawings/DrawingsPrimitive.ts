import type {
  IChartApi,
  IPrimitivePaneRenderer,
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
    if (l == null) return null;
    return this.chart.timeScale().logicalToCoordinate(l as Logical);
  }

  y(price: number): number | null {
    return this.series.priceToCoordinate(price);
  }

  toPoint(x: number, y: number): DrawingPoint | null {
    const c = this.candles();
    const l = this.chart.timeScale().coordinateToLogical(x);
    const price = this.series.coordinateToPrice(y);
    if (l == null || price == null || !c.length) return null;
    const i = Math.round(l);
    let time: number;
    if (i >= 0 && i < c.length) time = c[i].time;
    else if (i >= c.length) time = c[c.length - 1].time + (i - (c.length - 1)) * this.tfSec();
    else time = c[0].time + i * this.tfSec();
    return { time, price: price as number };
  }
}

interface State {
  drawings: Drawing[];
  pending: DrawingPoint[];
  pendingType: DrawingType | null;
  hoverPoint: DrawingPoint | null;
  selectedId: string | null;
  hidden: boolean;
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

class Renderer implements IPrimitivePaneRenderer {
  constructor(private src: DrawingsPrimitive) {}

  draw(target: CanvasRenderingTarget2D): void {
    const s = this.src.state;
    const g = this.src.geo;
    if (!g || s.hidden) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width;
      for (const d of s.drawings) this.drawOne(ctx, W, d, d.id === s.selectedId);
      // in-progress drawing (first point placed, preview to finger)
      if (s.pendingType && s.pending.length) {
        const pts = s.hoverPoint ? [...s.pending, s.hoverPoint] : s.pending;
        this.drawOne(ctx, W, { id: '_', symbol: '', type: s.pendingType, points: pts, color: '#94a3b8', updatedAt: 0 }, true);
      }
    });
  }

  private drawOne(ctx: CanvasRenderingContext2D, W: number, d: Drawing, selected: boolean) {
    const g = this.src.geo!;
    const xy = d.points.map((p) => ({ x: g.x(p.time), y: g.y(p.price) }));
    if (xy.some((p) => p.y == null)) return;
    ctx.save();
    ctx.strokeStyle = d.color;
    ctx.fillStyle = d.color;
    ctx.lineWidth = selected ? 2.5 : 1.6;
    ctx.font = '11px system-ui, sans-serif';
    const fmt = (v: number) => (Math.abs(v) >= 1 ? v.toFixed(2) : v.toPrecision(4));

    if (d.type === 'hline') {
      const y = xy[0].y as number;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      ctx.fillText(fmt(d.points[0].price), 6, y - 4);
    } else if (xy.length >= 2 && xy.every((p) => p.x != null)) {
      const [a, b] = xy as { x: number; y: number }[];
      if (d.type === 'trend') {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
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
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        for (const lv of FIB_LEVELS) {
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
    } else if (xy.length === 1 && xy[0].x != null) {
      // first point of a two-point drawing
      ctx.beginPath();
      ctx.arc(xy[0].x, xy[0].y as number, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (selected) {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 2;
      for (const p of xy) {
        if (p.y == null) continue;
        const x = d.type === 'hline' ? W / 2 : p.x;
        if (x == null) continue;
        ctx.beginPath();
        ctx.arc(x, p.y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

class PaneView implements IPrimitivePaneView {
  constructor(private src: DrawingsPrimitive) {}
  renderer(): IPrimitivePaneRenderer {
    return new Renderer(this.src);
  }
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  state: State = { drawings: [], pending: [], pendingType: null, hoverPoint: null, selectedId: null, hidden: false };
  geo: Geometry | null = null;
  private requestUpdate: (() => void) | null = null;
  private views = [new PaneView(this)];

  constructor(
    private candles: () => Candle[],
    private tfSec: () => number,
  ) {}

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

  /** Returns the drawing under (x, y), and the index of a handle if one was hit. */
  hit(x: number, y: number, width: number): { id: string; handle: number | null } | null {
    const g = this.geo;
    if (!g || this.state.hidden) return null;
    const TOL = 14;
    for (const d of [...this.state.drawings].reverse()) {
      const xy = d.points.map((p) => ({ x: d.type === 'hline' ? width / 2 : g.x(p.time), y: g.y(p.price) }));
      if (d.id === this.state.selectedId) {
        const h = xy.findIndex((p) => p.x != null && p.y != null && Math.hypot(p.x - x, p.y - y) < 22);
        if (h >= 0) return { id: d.id, handle: h };
      }
      if (xy.some((p) => p.y == null)) continue;
      if (d.type === 'hline') {
        if (Math.abs((xy[0].y as number) - y) < TOL) return { id: d.id, handle: null };
        continue;
      }
      if (xy.some((p) => p.x == null)) continue;
      const [a, b] = xy as { x: number; y: number }[];
      if (d.type === 'trend' && segDist(x, y, a.x, a.y, b.x, b.y) < TOL) return { id: d.id, handle: null };
      if (d.type === 'rect' || d.type === 'fib') {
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
