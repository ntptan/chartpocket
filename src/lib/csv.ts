// Minimal RFC-4180 CSV parser / writer + trade import mapping.
import type { Trade, TradeType } from '../types';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';' || ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  // ; and tab too: the importer splits on them as well
  return /[",;\t\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const TRADE_FIELDS = ['symbol', 'type', 'date', 'time', 'qty', 'price', 'fee', 'tax', 'fxRate', 'account', 'note', 'tags'] as const;
export type TradeField = (typeof TRADE_FIELDS)[number];

export function tradesToCsv(trades: Trade[]): string {
  const head = TRADE_FIELDS.join(',');
  const lines = trades
    .filter((t) => !t.deletedAt)
    .map((t) =>
      [t.symbol, t.type, t.date, t.time ?? '', t.qty, t.price, t.fee, t.tax ?? '', t.fxRate ?? '', t.account ?? '', t.note ?? '', (t.tags ?? []).join('|')]
        .map(esc)
        .join(','),
    );
  return [head, ...lines].join('\n');
}

/** Guess which column holds which field from header names. */
export function guessMapping(header: string[]): Partial<Record<TradeField, number>> {
  const m: Partial<Record<TradeField, number>> = {};
  const norm = header.map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
  const find = (...keys: string[]) => norm.findIndex((h) => keys.some((k) => h === k || h.includes(k)));
  const pairs: [TradeField, string[]][] = [
    ['symbol', ['symbol', 'ticker', 'stock', 'asset']],
    ['type', ['type', 'side', 'action', 'transaction']],
    ['date', ['date', 'tradedate']],
    ['time', ['time']],
    ['qty', ['qty', 'quantity', 'shares', 'units', 'amount']],
    ['price', ['price', 'unitprice']],
    ['fee', ['fee', 'commission']],
    ['tax', ['tax', 'withholding']],
    ['fxRate', ['fxrate', 'fx', 'exchangerate', 'rate']],
    ['account', ['account', 'broker']],
    ['note', ['note', 'memo', 'comment']],
    ['tags', ['tags', 'tag']],
  ];
  const used = new Set<number>();
  for (const [f, keys] of pairs) {
    const i = find(...keys);
    if (i >= 0 && !used.has(i)) {
      m[f] = i;
      used.add(i);
    }
  }
  return m;
}

const TYPE_ALIASES: Record<string, TradeType> = {
  buy: 'buy',
  b: 'buy',
  bought: 'buy',
  purchase: 'buy',
  sell: 'sell',
  s: 'sell',
  sold: 'sell',
  dividend: 'dividend',
  div: 'dividend',
  dividends: 'dividend',
  split: 'split',
  fee: 'fee',
  fees: 'fee',
  commission: 'fee',
};

const DMY = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/;

/** YYYY-MM-DD, or null when it is not a real date. `us` = the file writes MM/DD/YYYY. */
export function toDate(v: string, us = false): string | null {
  const s = v.trim();
  let y: number, mo: number, d: number;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else {
    m = s.match(DMY);
    if (!m) return null;
    [y, mo, d] = us ? [+m[3], +m[1], +m[2]] : [+m[3], +m[2], +m[1]];
  }
  if (y > 2400) y -= 543; // Buddhist year
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null; // 2025-25-12, 31/02…
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** A file is MM/DD/YYYY (US brokers) when some date's second part is over 12; otherwise DD/MM/YYYY. */
export function usDates(dates: string[]): boolean {
  return dates.some((v) => {
    const m = v.trim().match(DMY);
    return !!m && +m[2] > 12;
  });
}

const toNum = (v: string | undefined) => {
  if (v == null || v.trim() === '') return undefined;
  const n = Number(v.replace(/[,$฿\s]/g, ''));
  return Number.isFinite(n) ? n : NaN;
};

export interface ImportRow {
  trade?: Omit<Trade, 'id' | 'createdAt' | 'updatedAt'>;
  error?: string;
  line: number;
}

export function mapRows(rows: string[][], map: Partial<Record<TradeField, number>>, defaultMarket: 'US' | 'SET' | 'BINANCE'): ImportRow[] {
  const us = map.date !== undefined && usDates(rows.map((r) => r[map.date!] ?? ''));
  return rows.map((r, i) => {
    const get = (f: TradeField) => (map[f] === undefined ? undefined : (r[map[f]!] ?? '').trim());
    const line = i + 2;
    const rawSym = get('symbol');
    if (!rawSym) return { line, error: 'ไม่มีชื่อหุ้น' };
    const up = rawSym.toUpperCase();
    // PTT.BK (Yahoo style) is a Thai stock
    const symbol = up.includes(':') ? up : up.endsWith('.BK') ? `SET:${up.slice(0, -3)}` : `${defaultMarket}:${up}`;
    const type = TYPE_ALIASES[(get('type') ?? 'buy').toLowerCase()];
    if (!type) return { line, error: `ไม่รู้จักประเภท "${get('type')}"` };
    const date = toDate(get('date') ?? '', us);
    if (!date) return { line, error: 'วันที่ไม่ถูกต้อง' };
    let qty = toNum(get('qty')) ?? 0;
    const price = toNum(get('price')) ?? 0;
    if (Number.isNaN(qty) || Number.isNaN(price)) return { line, error: 'ตัวเลขไม่ถูกต้อง' };
    qty = Math.abs(qty);
    if ((type === 'buy' || type === 'sell') && (!(qty > 0) || !(price > 0))) return { line, error: 'จำนวนและราคาต้องมากกว่า 0' };
    const fee = Math.abs(toNum(get('fee')) ?? 0);
    const tax = toNum(get('tax'));
    const fxRate = toNum(get('fxRate'));
    const time = get('time');
    return {
      line,
      trade: {
        symbol,
        type,
        date,
        time: time && /^\d{1,2}:\d{2}/.test(time) ? time.slice(0, 5).padStart(5, '0') : undefined,
        qty,
        price,
        fee: Number.isNaN(fee) ? 0 : fee,
        tax: tax === undefined || Number.isNaN(tax) ? undefined : Math.abs(tax),
        fxRate: fxRate === undefined || Number.isNaN(fxRate) ? undefined : fxRate,
        account: get('account') || undefined,
        note: get('note') || undefined,
        tags: get('tags') ? get('tags')!.split(/[|;]/).map((x) => x.trim()).filter(Boolean) : undefined,
        source: 'csv',
      },
    };
  });
}

export const tradeKey = (t: Pick<Trade, 'symbol' | 'type' | 'date' | 'qty' | 'price'>) =>
  `${t.symbol}|${t.type}|${t.date}|${+t.qty.toFixed(8)}|${+t.price.toFixed(8)}`;
