/** '1M' = one month (capital M, as Binance names it); '1m' = one minute */
export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w' | '1M';
export const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'];

export const TF_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
  /** a month is 28–31 days; ~30 is used only to place drawings past the last bar */
  '1M': 2592000,
};

/** time = unix seconds (open time of the bar) */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type Market = 'BINANCE' | 'US' | 'SET' | 'GOLD';

export interface SymbolInfo {
  /** Full id, e.g. 'BINANCE:BTCUSDT' or 'US:AAPL' */
  id: string;
  market: Market;
  ticker: string;
  name?: string;
  base?: string;
  quote?: string;
}

export type ChartType = 'candle' | 'heikin' | 'line' | 'area';

export type DrawingType = 'hline' | 'trend' | 'ray' | 'vline' | 'rect' | 'fib' | 'measure' | 'prange' | 'elliott' | 'abc' | 'long' | 'short' | 'text' | 'arrow' | 'channel' | 'fibext' | 'triangle' | 'wxy' | 'brush';

export interface DrawingPoint {
  time: number;
  price: number;
}

export interface Drawing {
  id: string;
  symbol: string;
  type: DrawingType;
  points: DrawingPoint[];
  color: string;
  locked?: boolean;
  /** Elliott 1–5 only: count it as a diagonal (wedge), where wave 4 may overlap wave 1 */
  variant?: 'diagonal';
  /** Elliott: what to draw besides the legs (all on when missing) */
  show?: { targets?: boolean; ratios?: boolean; channel?: boolean };
  /** line look (solid / thin-normal when missing; 'none' = wave counts: labels only, no legs) */
  dash?: 'dashed' | 'dotted' | 'none';
  width?: 1 | 3;
  /** hidden from the chart (still listed in the draw sheet) */
  off?: boolean;
  /** Elliott: 1 2 3 / (1) / i ii iii / (i) / I II III / (I) labels (num when missing), with or without the ring */
  labels?: 'minor' | 'paren' | 'mparen' | 'roman' | 'rparen';
  /** diagonal: leading (wave 1 / A) or ending (wave 5 / C), picked by the user */
  role?: 'leading' | 'ending';
  /** W-X-Y: what W, Y (and Z) are made of, picked by the user */
  parts?: ('zigzag' | 'flat' | 'triangle')[];
  noRing?: boolean;
  /** text tool: what it says */
  text?: string;
  /** Fibonacci / Fib extension: the levels to draw, picked by the user (the tool's defaults when missing) */
  levels?: number[];
  updatedAt: number;
  deletedAt?: number;
}

export type AlertType =
  | 'price'
  | 'hline'
  | 'avg_cost'
  | 'day_change'
  | 'trailing'
  | 'indicator'
  | 'portfolio'
  | 'market'
  | 'summary';

export interface Alert {
  id: string;
  /** null for 'portfolio', 'market' and 'summary' */
  symbol: string | null;
  type: AlertType;
  params: AlertParams;
  repeat: 'once' | 'every';
  cooldownMin?: number;
  marketHoursOnly?: boolean;
  expiresAt?: number;
  active: boolean;
  note?: string;
  drawingId?: string;
  lastPrice?: number;
  peakPrice?: number;
  lastTriggeredAt?: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface AlertParams {
  /** price / hline */
  direction?: 'up' | 'down';
  price?: number;
  /** avg_cost / day_change / trailing / portfolio (percent, signed for avg_cost) */
  pct?: number;
  /** portfolio: absolute P/L threshold in USD (signed) */
  amount?: number;
  /** indicator */
  indicator?: 'rsi' | 'ema_cross' | 'macd_cross' | 'ma_cross' | 'volume' | 'breakout';
  /** ma_cross: which average (period = its length) */
  ma?: 'ema' | 'sma';
  /** volume: multiple of the 20-bar average */
  mult?: number;
  /** breakout: highest / lowest close of this many earlier bars */
  bars?: number;
  /** summary: local time 'HH:MM' */
  at?: string;
  tf?: Timeframe;
  below?: number;
  above?: number;
  fast?: number;
  slow?: number;
  period?: number;
  /** market: minutes before open */
  minutesBefore?: number;
  /** hline alert on a trend line / ray: the level follows the line (times in seconds) */
  line?: { t1: number; p1: number; t2: number; p2: number };
  /** hline alert on a zone edge / Fib level of its drawing: the price follows the drawing (lib/drawAlerts) */
  edge?: 'top' | 'bottom';
  level?: number;
}

export type TradeType = 'buy' | 'sell' | 'dividend' | 'split' | 'fee';

export interface Trade {
  id: string;
  symbol: string;
  type: TradeType;
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm */
  time?: string;
  /** split: ratio (e.g. 10 for 10:1) */
  qty: number;
  /** per share; dividend: total amount when qty = 0, else per share */
  price: number;
  fee: number;
  /** withholding tax for dividends */
  tax?: number;
  /** THB per 1 USD */
  fxRate?: number;
  account?: string;
  note?: string;
  tags?: string[];
  source: 'manual' | 'opening' | 'csv';
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface Holding {
  symbol: string;
  qty: number;
  avgCost: number;
  totalCost: number;
  realizedPnl: number;
  dividends: number;
  dividendTax: number;
  fees: number;
  /** THB cost basis (only when fxRate available on buys) */
  totalCostThb: number;
}

export interface IndicatorConfig {
  id: string;
  kind: 'sma' | 'ema' | 'bb' | 'vwap' | 'supertrend' | 'rsi' | 'rsidiv' | 'rsimtf' | 'macd' | 'stochrsi' | 'atr';
  params: Record<string, number>;
  color: string;
  visible: boolean;
}

export interface LinePoint {
  time: number;
  value: number;
}

export interface DcaPlan {
  id: string;
  symbol: string;
  /** amount per round, in `currency` */
  amount: number;
  currency: 'THB' | 'USD';
  frequency: 'monthly' | 'weekly';
  /** monthly: 1–31 · weekly: 0 = Sunday … 6 = Saturday */
  day: number;
  remindTime: string;
  startDate: string;
  active: boolean;
  /** assumed yearly return for the forecast (%) */
  expectedReturn: number;
  note?: string;
  lastDoneOn?: string | null;
  lastRemindedOn?: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}
