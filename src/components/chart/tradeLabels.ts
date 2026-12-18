import type { IChartApi, ISeriesApi, ISeriesPrimitive, SeriesType, Time } from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';

export interface TradeLabel {
  time: Time;
  /** bar low (buy, text below) or high (sell, text above) */
  price: number;
  buy: boolean;
  lines: [string, string];
}

/** Two-line text beside the trade arrows — series markers draw a single line only. */
export function tradeLabels(chart: IChartApi, s: ISeriesApi<SeriesType>, labels: TradeLabel[]): ISeriesPrimitive<Time> {
  const draw = (t: CanvasRenderingTarget2D) =>
    t.useMediaCoordinateSpace(({ context: ctx }) => {
      if (!labels.length) return;
      // the marker plugin's arrow: clamp(barSpacing, 12, 30) tall plus a margin each side
      const bs = chart.timeScale().options().barSpacing;
      const arrow = Math.min(Math.max(bs, 12), 30);
      const gap = arrow + 2 * Math.max(arrow * 0.1, 3) + 2;
      const lh = 13;
      ctx.font = '500 11px "IBM Plex Sans Thai", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(11,15,22,0.85)';
      for (const l of labels) {
        const x = chart.timeScale().timeToCoordinate(l.time);
        const y = s.priceToCoordinate(l.price);
        if (x == null || y == null) continue;
        const top = l.buy ? y + gap : y - gap - 2 * lh;
        ctx.fillStyle = l.buy ? '#22c55e' : '#ef4444';
        l.lines.forEach((text, i) => {
          ctx.strokeText(text, x, top + i * lh);
          ctx.fillText(text, x, top + i * lh);
        });
      }
    });
  const view = { zOrder: () => 'top' as const, renderer: () => ({ draw }) };
  return { paneViews: () => [view] };
}
