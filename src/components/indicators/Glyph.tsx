import type { IndicatorConfig } from '../../types';
import { INDICATOR_DEFAULTS } from '../../store/chartStore';

type Kind = IndicatorConfig['kind'];

// rising-then-dipping candles; y values for the full 36px-high box
const CANDLES: [number, number, number, number, number][] = [
  // x, wickTop, bodyTop, bodyBottom, wickBottom
  [6, 22, 24, 30, 32],
  [14, 18, 20, 26, 28],
  [22, 14, 17, 22, 25],
  [30, 16, 18, 23, 26],
  [38, 10, 12, 18, 21],
  [46, 7, 9, 14, 16],
  [54, 9, 11, 15, 18],
];

/** squeeze the candles into the top part when the indicator lives in its own pane */
const fit = (y: number, pane: boolean) => (pane ? 2 + (y - 7) * 0.55 : y);

// the line(s) each indicator draws, in a 64×36 box
const LINES: Record<Kind, { d: string; c?: string; dash?: boolean; w?: number }[]> = {
  ema: [{ d: 'M2 29 C14 27 18 19 28 19 S44 11 62 9' }],
  sma: [{ d: 'M2 27 L12 25 L22 22 L32 21 L42 16 L52 13 L62 12' }],
  supertrend: [
    { d: 'M2 32 H18 V27 H34 V22 H44', c: '#22c55e' },
    { d: 'M48 5 H62', c: '#ef4444' },
  ],
  rsimtf: [
    { d: 'M2 6 H62', c: '#ef4444', dash: true, w: 1.25 },
    { d: 'M2 31 H62', c: '#22c55e', w: 1.75 },
  ],
  vwap: [{ d: 'M2 22 C18 21 40 17 62 15', dash: true }],
  bb: [
    { d: 'M2 21 C16 13 36 9 62 3', w: 1.25 },
    { d: 'M2 27 C16 21 36 17 62 11', w: 1, dash: true },
    { d: 'M2 34 C16 30 36 25 62 19', w: 1.25 },
  ],
  rsi: [
    { d: 'M2 28 H62', c: 'var(--line)', w: 1, dash: true },
    { d: 'M2 31 L9 27 L15 33 L23 25 L31 29 L39 24 L47 30 L55 26 L62 28' },
  ],
  macd: [
    { d: 'M8 30 V34 M14 29 V34 M20 31 V34 M32 34 V35 M38 34 V35.5', c: 'var(--muted)', w: 3 },
    { d: 'M2 32 C14 26 22 30 32 31 S50 27 62 25' },
  ],
  rsidiv: [
    { d: 'M2 26 L10 31 L18 27 L26 33 L34 28 L42 30 L50 24 L62 27' },
    { d: 'M26 33 L42 30', c: '#22c55e', w: 2 },
  ],
  stochrsi: [{ d: 'M2 34 L8 24 L14 33 L20 23 L28 34 L36 24 L44 33 L52 24 L62 30' }],
  atr: [{ d: 'M2 30 C10 24 16 33 24 28 S38 22 46 30 S58 26 62 27' }],
};

/** Small picture of what the indicator looks like on the chart. */
export function Glyph({ kind, color }: { kind: Kind; color?: string }) {
  const pane = INDICATOR_DEFAULTS[kind].pane;
  const c = color ?? INDICATOR_DEFAULTS[kind].color;
  return (
    <svg viewBox="0 0 64 36" className="h-9 w-16 shrink-0" aria-hidden>
      <g stroke="currentColor" className="text-muted" opacity={0.45}>
        {CANDLES.map(([x, wt, bt, bb, wb]) => (
          <g key={x}>
            <line x1={x} x2={x} y1={fit(wt, pane)} y2={fit(wb, pane)} strokeWidth={1} />
            <rect x={x - 2} y={fit(bt, pane)} width={4} height={Math.max(1, fit(bb, pane) - fit(bt, pane))} fill="currentColor" stroke="none" rx={0.5} />
          </g>
        ))}
      </g>
      {pane && <line x1={0} x2={64} y1={21} y2={21} stroke="var(--line)" strokeWidth={1} />}
      {LINES[kind].map((l, i) => (
        <path
          key={i}
          d={l.d}
          fill="none"
          stroke={l.c ?? c}
          strokeWidth={l.w ?? 1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={l.dash ? '3 2.5' : undefined}
        />
      ))}
    </svg>
  );
}
