import { DcaReminderList } from '../portfolio/Dca';
import { useEffect, useMemo, useState, type InputHTMLAttributes } from 'react';
import type { Alert, AlertParams, AlertType, Timeframe } from '../../types';
import { useAlerts } from '../../store/alertStore';
import { useUi, toast } from '../../store/uiStore';
import { useChart } from '../../store/chartStore';
import { lineOf, useDrawings } from '../../store/drawingStore';
import { linePrice } from '../../lib/alerts';
import { usePortfolio } from '../../store/portfolioStore';
import { useSettings } from '../../store/settingsStore';
import { useAuth } from '../../store/authStore';
import { useLast } from '../chart/chartState';
import { computePortfolio } from '../../lib/portfolio';
import { enablePush, isIos, pushState, type PushState } from '../../lib/push';
import { fmtDateTimeTh, fmtPrice } from '../../lib/format';
import { isUS, shortName } from '../../lib/data/symbols';
import { supabase } from '../../lib/supabase';
import { BottomSheet, Confirm, Switch, Tabs } from '../layout/BottomSheet';
import { HeadBtn, Page } from '../layout/Page';
import { SymbolPicker } from '../search/SymbolSearch';
import { Icon } from '../common/Icon';

const TYPE_LABEL: Record<AlertType, string> = {
  price: 'ราคา',
  hline: 'แตะเส้น',
  avg_cost: '% จากทุน',
  day_change: 'ขึ้นลงวันนี้',
  trailing: 'Trailing stop',
  indicator: 'อินดิเคเตอร์',
  portfolio: 'กำไรทั้งพอร์ต',
  market: 'ตลาดเปิด',
  summary: 'สรุปพอร์ตรายวัน',
};
const SERVER_ONLY: AlertType[] = ['indicator', 'summary'];

const IND_LABEL: [NonNullable<AlertParams['indicator']>, string][] = [
  ['rsi', 'ระดับ RSI'],
  ['ema_cross', 'EMA ตัดกัน'],
  ['macd_cross', 'MACD ตัด Signal'],
  ['ma_cross', 'ราคาตัดเส้นค่าเฉลี่ย'],
  ['volume', 'วอลุ่มพุ่ง'],
  ['breakout', 'ทำจุดสูง/ต่ำใหม่'],
];
const IND_DEFAULT: Record<NonNullable<AlertParams['indicator']>, Partial<AlertParams>> = {
  rsi: { below: 30, period: 14 },
  ema_cross: { fast: 50, slow: 200 },
  macd_cross: {},
  ma_cross: { ma: 'ema', period: 200 },
  volume: { mult: 3 },
  breakout: { bars: 50 },
};
const side = (p: AlertParams, up: string, down: string) => (p.direction === 'up' ? up : p.direction === 'down' ? down : `${up}/${down}`);

/** % the price still has to move to hit a price / line alert (null = not a price level or no quote) */
export function distancePct(a: Alert, price: number | undefined, nowSec = Date.now() / 1000): number | null {
  if (!price || (a.type !== 'price' && a.type !== 'hline')) return null;
  const level = a.params.line ? linePrice(a.params.line, nowSec) : a.params.price;
  return level ? ((level - price) / price) * 100 : null;
}

export function describe(a: Alert): string {
  const p = a.params;
  const s = shortName(a.symbol);
  switch (a.type) {
    case 'price':
    case 'hline':
      if (p.line) return `${s} ${p.direction === 'down' ? 'หลุดเส้นเทรนด์ลง' : 'ทะลุเส้นเทรนด์ขึ้น'} (ตอนนี้เส้นอยู่ที่ ${fmtPrice(linePrice(p.line, Date.now() / 1000))})`;
      return `${s} ${p.direction === 'down' ? 'ลงถึง' : 'ขึ้นถึง'} ${fmtPrice(p.price)}${a.type === 'hline' ? ' (เส้น)' : ''}`;
    case 'avg_cost':
      return `${s} ${p.pct! > 0 ? 'กำไร +' : 'ขาดทุน '}${p.pct}% จากทุน`;
    case 'day_change':
      return `${s} ขึ้นหรือลง ${p.pct}% ในวันนี้`;
    case 'trailing':
      return `${s} ย่อลง ${p.pct}% จากจุดสูงสุด`;
    case 'indicator':
      switch (p.indicator) {
        case 'rsi':
          return `${s} RSI(${p.period ?? 14}) ${p.below !== undefined ? `< ${p.below}` : `> ${p.above}`} · ${p.tf}`;
        case 'macd_cross':
          return `${s} MACD ตัด${side(p, 'ขึ้น', 'ลง')} Signal · ${p.tf}`;
        case 'ma_cross':
          return `${s} ราคาปิด${side(p, 'ยืนเหนือ', 'หลุด')} ${p.ma === 'sma' ? 'SMA' : 'EMA'} ${p.period} · ${p.tf}`;
        case 'volume':
          return `${s} วอลุ่ม ≥ ${p.mult} เท่าของเฉลี่ย${p.direction ? ` (แท่ง${p.direction === 'up' ? 'เขียว' : 'แดง'})` : ''} · ${p.tf}`;
        case 'breakout':
          return `${s} ปิด${side(p, 'สูงสุด', 'ต่ำสุด')}ในรอบ ${p.bars} แท่ง · ${p.tf}`;
        default:
          return `${s} EMA ${p.fast}/${p.slow} ตัดกัน · ${p.tf}`;
      }
    case 'portfolio':
      return p.amount !== undefined ? `กำไรทั้งพอร์ต ${p.amount >= 0 ? 'ถึง' : 'ติดลบถึง'} $${p.amount}` : `${p.pct! >= 0 ? 'กำไร' : 'ขาดทุน'}ทั้งพอร์ตถึง ${Math.abs(p.pct!)}%`;
    case 'market':
      return p.minutesBefore ? `ก่อนตลาด US เปิด ${p.minutesBefore} นาที` : 'ตลาด US เปิด';
    case 'summary':
      return `สรุปพอร์ตทุกวัน เวลา ${p.at}`;
  }
}

interface Draft {
  type: AlertType;
  symbol: string | null;
  params: AlertParams;
  repeat: 'once' | 'every';
  cooldownMin: number;
  marketHoursOnly: boolean;
  expires: string;
  note: string;
  drawingId?: string;
}

/** Number field that keeps what the user typed ("-", "1.") until it parses — a controlled number would turn it into NaN / drop the dot. */
function NumInput({ value, onChange, ...rest }: { value: number | undefined; onChange: (v: number | undefined) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const parse = (t: string) => (t.trim() === '' ? undefined : Number(t));
  const [txt, setTxt] = useState(value === undefined || Number.isNaN(value) ? '' : String(value));
  useEffect(() => {
    if (parse(txt) !== value && !(value === undefined && txt.trim() === '')) setTxt(value === undefined || Number.isNaN(value) ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className="field num"
      inputMode="decimal"
      {...rest}
      value={txt}
      onChange={(e) => {
        const t = e.target.value.replace(',', '.');
        setTxt(t);
        const n = parse(t);
        if (n === undefined || Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

function AlertForm({ initial, editId, onDone }: { initial: Draft; editId?: string; onDone: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const [picking, setPicking] = useState(false);
  const set = (p: Partial<Draft>) => setD({ ...d, ...p });
  const sp = (p: Partial<AlertParams>) => setD({ ...d, params: { ...d.params, ...p } });
  const needsSymbol = d.type !== 'portfolio' && d.type !== 'market' && d.type !== 'summary';
  const daily = d.type === 'market' || d.type === 'summary';
  const trades = usePortfolio((s) => s.trades);
  const avg = d.symbol ? computePortfolio(trades).holdings[d.symbol] : undefined;

  const valid = (() => {
    if (needsSymbol && !d.symbol) return false;
    const p = d.params;
    switch (d.type) {
      case 'price':
      case 'hline':
        return !!p.line || (!!p.price && p.price > 0);
      case 'avg_cost':
        return p.pct !== undefined && p.pct !== 0 && !!avg?.qty;
      case 'day_change':
      case 'trailing':
        return !!p.pct && p.pct > 0;
      case 'indicator':
        switch (p.indicator) {
          case 'rsi':
            return p.below !== undefined || p.above !== undefined;
          case 'macd_cross':
            return true;
          case 'ma_cross':
            return !!p.period && p.period >= 2 && p.period <= 200;
          case 'volume':
            return !!p.mult && p.mult > 1;
          case 'breakout':
            return !!p.bars && p.bars >= 5 && p.bars <= 350;
          default:
            return !!p.fast && !!p.slow;
        }
      case 'summary':
        return /^\d{2}:\d{2}$/.test(p.at ?? '');
      case 'portfolio':
        return !!p.pct || p.amount !== undefined;
      case 'market':
        return true;
    }
  })();

  const save = () => {
    const st = useAlerts.getState();
    const base = {
      type: d.type,
      symbol: needsSymbol ? d.symbol : null,
      params: d.params,
      repeat: daily ? 'every' : d.repeat,
      cooldownMin: daily ? 600 : d.cooldownMin,
      marketHoursOnly: d.marketHoursOnly,
      expiresAt: d.expires ? Date.parse(d.expires + 'T23:59:59') : undefined,
      note: d.note.trim() || undefined,
      drawingId: d.drawingId,
    } as const;
    if (editId) st.update(editId, { ...base, active: true, lastTriggeredAt: undefined, lastPrice: undefined, peakPrice: undefined });
    else st.add(base);
    toast(editId ? 'แก้ไขการเตือนแล้ว' : 'ตั้งเตือนแล้ว', 'success', 1800);
    onDone();
  };

  if (picking)
    return (
      <SymbolPicker
        onPick={(s) => {
          set({ symbol: s.id });
          setPicking(false);
        }}
      />
    );

  return (
    <div className="space-y-4">
      <div>
        <span className="label">เตือนเมื่อ</span>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(TYPE_LABEL) as AlertType[])
            .filter((t) => t !== 'hline' || d.type === 'hline')
            .map((t) => (
              <button key={t} className={`chip ${d.type === t ? 'chip-on' : ''}`} onClick={() => set({ type: t, params: defaultsFor(t) })}>
                {TYPE_LABEL[t]}
              </button>
            ))}
        </div>
      </div>

      {needsSymbol && (
        <div>
          <span className="label">หุ้น</span>
          <button className="field flex items-center justify-between text-left font-semibold" onClick={() => setPicking(true)} disabled={d.type === 'hline'}>
            {d.symbol ? shortName(d.symbol) : 'เลือก…'} <Icon name="chevron" size={18} className="text-muted" />
          </button>
        </div>
      )}

      {(d.type === 'price' || d.type === 'hline') && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">เมื่อราคา</span>
            <select className="field" value={d.params.direction} onChange={(e) => sp({ direction: e.target.value as 'up' | 'down' })}>
              <option value="up">ขึ้นถึง / สูงกว่า</option>
              <option value="down">ลงถึง / ต่ำกว่า</option>
            </select>
          </label>
          {d.params.line ? (
            <div>
              <span className="label">ตามเส้นเทรนด์</span>
              <div className="field num flex items-center text-muted">ตอนนี้ {fmtPrice(linePrice(d.params.line, Date.now() / 1000))}</div>
            </div>
          ) : (
            <label>
              <span className="label">ราคา</span>
              <NumInput inputMode="decimal" value={d.params.price} onChange={(v) => sp({ price: v })} />
            </label>
          )}
        </div>
      )}

      {d.type === 'avg_cost' && (
        <div>
          <span className="label">% จากราคาทุน {avg?.qty ? `(${fmtPrice(avg.avgCost)})` : ''}</span>
          <div className="mb-2 flex flex-wrap gap-2">
            {[-15, -10, -5, 10, 20, 50].map((v) => (
              <button key={v} className={`chip ${d.params.pct === v ? 'chip-on' : ''}`} onClick={() => sp({ pct: v })}>
                {v > 0 ? '+' : ''}
                {v}%
              </button>
            ))}
          </div>
          <NumInput inputMode="decimal" value={d.params.pct} onChange={(v) => sp({ pct: v })} />
          {!avg?.qty && d.symbol && <p className="mt-1 text-xs text-down">คุณยังไม่มี {shortName(d.symbol)} ในพอร์ต — บันทึกในหน้าพอร์ตก่อน</p>}
          {avg?.qty && d.params.pct ? (
            <p className="mt-1 text-xs text-muted">จะเตือนที่ราคา {fmtPrice(avg.avgCost * (1 + d.params.pct / 100))}</p>
          ) : null}
        </div>
      )}

      {(d.type === 'day_change' || d.type === 'trailing') && (
        <label className="block">
          <span className="label">{d.type === 'day_change' ? 'ขึ้นหรือลงในวันนี้ (%)' : 'ย่อลงจากจุดสูงสุดตั้งแต่ตอนนี้ (%)'}</span>
          <NumInput inputMode="decimal" value={d.params.pct} onChange={(v) => sp({ pct: v })} />
        </label>
      )}

      {d.type === 'indicator' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {IND_LABEL.map(([k, t]) => (
              <button key={k} className={`chip ${d.params.indicator === k ? 'chip-on' : ''}`} onClick={() => set({ params: { indicator: k, tf: d.params.tf, ...IND_DEFAULT[k] } })}>
                {t}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="label">Timeframe (ตรวจตอนแท่งเทียนปิด)</span>
            <select className="field" value={d.params.tf} onChange={(e) => sp({ tf: e.target.value as Timeframe })}>
              {(['15m', '30m', '1h', '4h', '1d'] as Timeframe[]).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          {d.params.indicator === 'ma_cross' && (
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="label">เส้นค่าเฉลี่ย</span>
                <select className="field" value={d.params.ma ?? 'ema'} onChange={(e) => sp({ ma: e.target.value as 'ema' | 'sma' })}>
                  <option value="ema">EMA</option>
                  <option value="sma">SMA</option>
                </select>
              </label>
              <label>
                <span className="label">จำนวนแท่ง (2–200)</span>
                <NumInput inputMode="numeric" value={d.params.period} onChange={(v) => sp({ period: v })} />
              </label>
            </div>
          )}
          {d.params.indicator === 'volume' && (
            <label className="block">
              <span className="label">วอลุ่มแท่งที่ปิดสูงกว่าเฉลี่ย 20 แท่งกี่เท่า</span>
              <NumInput inputMode="decimal" value={d.params.mult} onChange={(v) => sp({ mult: v })} />
            </label>
          )}
          {d.params.indicator === 'breakout' && (
            <label className="block">
              <span className="label">ราคาปิดสูง/ต่ำสุดในรอบกี่แท่ง (1 ปี ≈ 252 แท่งของ 1d)</span>
              <NumInput inputMode="numeric" value={d.params.bars} onChange={(v) => sp({ bars: v })} />
            </label>
          )}
          {d.params.indicator && !['rsi', 'ema_cross'].includes(d.params.indicator) && (
            <div>
              <span className="label">{d.params.indicator === 'volume' ? 'แท่งที่วอลุ่มพุ่ง' : 'ทิศ'}</span>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    [undefined, 'ทั้งสองทาง'],
                    ['up', d.params.indicator === 'volume' ? 'แท่งเขียว' : d.params.indicator === 'breakout' ? 'สูงสุดใหม่' : 'ขึ้น'],
                    ['down', d.params.indicator === 'volume' ? 'แท่งแดง' : d.params.indicator === 'breakout' ? 'ต่ำสุดใหม่' : 'ลง'],
                  ] as const
                ).map(([v, t]) => (
                  <button key={t} className={`chip ${d.params.direction === v ? 'chip-on' : ''}`} onClick={() => sp({ direction: v })}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}
          {d.params.indicator === 'rsi' ? (
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="label">ลงต่ำกว่า</span>
                <NumInput inputMode="decimal" value={d.params.below} onChange={(v) => sp({ below: v })} />
              </label>
              <label>
                <span className="label">ขึ้นสูงกว่า</span>
                <NumInput inputMode="decimal" value={d.params.above} onChange={(v) => sp({ above: v })} />
              </label>
            </div>
          ) : d.params.indicator === 'ema_cross' ? (
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="label">Fast EMA</span>
                <NumInput inputMode="decimal" value={d.params.fast} onChange={(v) => sp({ fast: v })} />
              </label>
              <label>
                <span className="label">Slow EMA</span>
                <NumInput inputMode="decimal" value={d.params.slow} onChange={(v) => sp({ slow: v })} />
              </label>
            </div>
          ) : null}
          <p className="text-xs text-muted">แบบอินดิเคเตอร์ตรวจที่เซิร์ฟเวอร์ ต้องเข้าสู่ระบบ (ตั้งค่า) ก่อนจึงจะทำงาน</p>
        </div>
      )}

      {d.type === 'portfolio' && (
        <div>
          <span className="label">เตือนเมื่อทั้งพอร์ต (% ของเงินทุน · นับทั้งที่ยังถือและที่ขายไปแล้ว)</span>
          <div className="mb-2 flex gap-2">
            {([[-1, 'ขาดทุนถึง'], [1, 'กำไรถึง']] as const).map(([sign, t]) => (
              <button key={t} className={`chip ${(sign < 0) === ((d.params.pct ?? -1) < 0) ? 'chip-on' : ''}`} onClick={() => sp({ pct: sign * Math.abs(d.params.pct || 10), amount: undefined })}>
                {t}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <NumInput placeholder="10" value={d.params.pct === undefined ? undefined : Math.abs(d.params.pct)} onChange={(v) => sp({ pct: v === undefined ? undefined : ((d.params.pct ?? -1) < 0 ? -1 : 1) * Math.abs(v), amount: undefined })} />
            <span className="text-sm text-muted">%</span>
          </div>
        </div>
      )}

      {d.type === 'market' && (
        <label className="block">
          <span className="label">เตือนก่อนตลาด US เปิด (นาที)</span>
          <NumInput inputMode="decimal" value={d.params.minutesBefore ?? 0} onChange={(v) => sp({ minutesBefore: v ?? 0 })} />
        </label>
      )}

      {d.type === 'summary' && (
        <div className="space-y-2">
          <label className="block">
            <span className="label">ส่งสรุปทุกวัน เวลา</span>
            <input type="time" className="field" value={d.params.at ?? ''} onChange={(e) => sp({ at: e.target.value })} />
          </label>
          <p className="text-xs text-muted">มูลค่าพอร์ต กำไรขาดทุนวันนี้ และตัวที่ขึ้น/ลงมากสุด ส่งเป็นแจ้งเตือนมือถือตามเขตเวลาในตั้งค่า (ต้องเข้าสู่ระบบ)</p>
        </div>
      )}

      {!daily && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="label">เตือนกี่ครั้ง</span>
            <select className="field" value={d.repeat} onChange={(e) => set({ repeat: e.target.value as 'once' | 'every' })}>
              <option value="once">ครั้งเดียวแล้วปิด</option>
              <option value="every">ทุกครั้งที่ถึง</option>
            </select>
          </label>
          {d.repeat === 'every' && (
            <label>
              <span className="label">เว้นระยะ (นาที)</span>
              <input className="field num" inputMode="decimal" value={d.cooldownMin} onChange={(e) => set({ cooldownMin: Number(e.target.value) || 0 })} />
            </label>
          )}
        </div>
      )}

      {d.symbol && isUS(d.symbol) && needsSymbol && (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="h-5 w-5" checked={d.marketHoursOnly} onChange={(e) => set({ marketHoursOnly: e.target.checked })} />
          <span className="text-sm">เฉพาะเวลาตลาดเปิดปกติ (ไม่นับก่อน/หลังเวลา)</span>
        </label>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="label">หมดอายุ (ไม่ใส่ก็ได้)</span>
          <input type="date" className="field" value={d.expires} onChange={(e) => set({ expires: e.target.value })} />
        </label>
        <label>
          <span className="label">โน้ต</span>
          <input className="field" placeholder="เช่น ขายครึ่งหนึ่ง" value={d.note} onChange={(e) => set({ note: e.target.value })} />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button className="btn-ghost" onClick={onDone}>
          ยกเลิก
        </button>
        <button className="btn-primary" disabled={!valid} onClick={save}>
          {editId ? 'บันทึก' : 'ตั้งเตือน'}
        </button>
      </div>
    </div>
  );
}

function defaultsFor(t: AlertType): AlertParams {
  const price = useLast.getState().price ?? undefined;
  switch (t) {
    case 'price':
    case 'hline':
      return { direction: 'up', price };
    case 'avg_cost':
      return { pct: -10 };
    case 'day_change':
      return { pct: 5 };
    case 'trailing':
      return { pct: 8 };
    case 'indicator':
      return { indicator: 'rsi', tf: '1h', below: 30, period: 14 };
    case 'portfolio':
      return { pct: -10 };
    case 'market':
      return { minutesBefore: 5 };
    case 'summary':
      return { at: '08:00' };
  }
}

function draftFrom(a: Alert): Draft {
  return {
    type: a.type,
    symbol: a.symbol,
    params: a.params,
    repeat: a.repeat,
    cooldownMin: a.cooldownMin ?? 30,
    marketHoursOnly: a.marketHoursOnly ?? true,
    // local date: the expiry is saved as 23:59:59 local, which is the next day in UTC west of Greenwich
    expires: a.expiresAt ? new Date(a.expiresAt).toLocaleDateString('en-CA') : '',
    note: a.note ?? '',
    drawingId: a.drawingId,
  };
}

function newDraft(p: Partial<Draft>): Draft {
  const type = p.type ?? 'price';
  return {
    type,
    symbol: useChart.getState().symbol,
    params: defaultsFor(type),
    repeat: 'once',
    cooldownMin: 30,
    marketHoursOnly: true,
    expires: '',
    note: '',
    ...p,
  };
}

function PushPrompt() {
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const user = useAuth((s) => s.user);
  useEffect(() => {
    pushState().then(setSt);
  }, [user]);
  if (!st || st === 'on' || st === 'unsupported' || st === 'not-configured') return null;
  const box = 'mb-3 rounded-2xl bg-accent/15 p-3 text-sm';
  if (st === 'needs-install')
    return (
      <div className={box}>
        ถ้าอยากได้แจ้งเตือนตอนปิดแอป ให้เพิ่มแอปไว้ที่หน้าจอโฮมก่อน: กด <b>แชร์</b> → <b>เพิ่มไปยังหน้าจอโฮม</b> แล้วเปิดจากไอคอน
      </div>
    );
  if (st === 'signed-out')
    return (
      <div className={box}>
        ตอนนี้เตือนได้เฉพาะตอนเปิดแอป —{' '}
        <button className="font-semibold text-accent-ink underline" onClick={() => useUi.getState().open('settings')}>
          เข้าสู่ระบบ
        </button>{' '}
        เพื่อให้เตือนได้แม้ปิดแอป
      </div>
    );
  if (st === 'denied') return <div className={box}>การแจ้งเตือนถูกปิดอยู่ — เปิดให้แอปนี้ในการตั้งค่า{isIos() ? 'ของ iPhone' : 'ของเบราว์เซอร์'}</div>;
  return (
    <div className={`${box} flex items-center gap-2`}>
      <span className="flex-1">รับแจ้งเตือนแม้ปิดแอปหรือล็อกจอ</span>
      <button
        className="btn-primary shrink-0"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await enablePush();
            toast('เปิดการแจ้งเตือนแล้ว', 'success');
            setSt('on');
          } catch (e) {
            toast((e as Error).message, 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        เปิด
      </button>
    </div>
  );
}

/** One-tap starting points shown on the empty list. */
const TEMPLATES: [string, string, Partial<Draft>][] = [
  ['ราคาขึ้นถึง', 'เตือนเมื่อราคาขึ้นถึงเป้า', { type: 'price' }],
  ['ราคาลงถึง', 'เตือนเมื่อราคาลงมาถึงจุดที่จะซื้อ', { type: 'price' }],
  ['ขึ้นลงแรงวันนี้', 'เตือนเมื่อขยับเกิน 5% ในวันเดียว', { type: 'day_change' }],
  ['ก่อนตลาด US เปิด', 'เตือนก่อนเปิด 5 นาที ทุกวันทำการ', { type: 'market', symbol: null }],
  ['สรุปพอร์ตทุกเช้า', 'มูลค่า กำไรวันนี้ ตัวขึ้นลงมากสุด 08:00', { type: 'summary', symbol: null }],
  ['ทำจุดสูงสุดใหม่', 'ราคาปิดสูงสุดในรอบ 1 ปี (กราฟ 1d)', { type: 'indicator', params: { indicator: 'breakout', tf: '1d', bars: 252, direction: 'up' } }],
];

export function AlertsPage() {
  const arg = useUi((s) => s.sheetArg);
  const all = useAlerts((s) => s.alerts);
  const events = useAlerts((s) => s.events);
  const tz = useSettings((s) => s.timezone);
  const quotes = useUi((s) => s.quotes);
  const [tab, setTab] = useState<'active' | 'done' | 'history'>('active');
  const [form, setForm] = useState<{ draft: Draft; id?: string } | null>(null);
  const [del, setDel] = useState<string | null>(null);

  // open the form directly when launched from the chart / a drawing / the portfolio
  useEffect(() => {
    if (!arg) return;
    if (typeof arg.createPrice === 'number') {
      const last = useLast.getState().price ?? 0;
      setForm({ draft: newDraft({ type: 'price', params: { price: +(arg.createPrice as number).toPrecision(8), direction: arg.createPrice >= last ? 'up' : 'down' } }) });
    } else if ('createPrice' in arg) {
      setForm({ draft: newDraft({}) });
    } else if (typeof arg.createFromDrawing === 'string') {
      const dr = useDrawings.getState().drawings.find((x) => x.id === arg.createFromDrawing);
      const existing = useAlerts.getState().alerts.find((a) => a.drawingId === arg.createFromDrawing && !a.deletedAt);
      if (existing) setForm({ draft: draftFrom(existing), id: existing.id });
      else if (dr) {
        const last = useLast.getState().price ?? 0;
        const line = lineOf(dr);
        const price = line ? linePrice(line, Date.now() / 1000) : dr.points[0].price;
        setForm({ draft: newDraft({ type: 'hline', symbol: dr.symbol, drawingId: dr.id, params: { price, line, direction: price >= last ? 'up' : 'down' } }) });
      }
    } else if (typeof arg.edit === 'string') {
      const a = useAlerts.getState().alerts.find((x) => x.id === arg.edit && !x.deletedAt);
      if (a) setForm({ draft: draftFrom(a), id: a.id });
    } else if (typeof arg.createAvgCost === 'string') {
      setForm({ draft: newDraft({ type: 'avg_cost', symbol: arg.createAvgCost as string, params: { pct: -10 } }) });
    }
  }, [arg]);

  const live = useMemo(() => all.filter((a) => !a.deletedAt), [all]);
  const active = live.filter((a) => a.active);
  const done = live.filter((a) => !a.active);
  const st = useAlerts.getState();
  const list = tab === 'active' ? active : done;

  const dist = (a: Alert) => distancePct(a, a.symbol ? quotes[a.symbol]?.price : undefined);
  // group by symbol so one stock's alerts sit together; nearest price level first
  const groups = useMemo(() => {
    const m = new Map<string, Alert[]>();
    for (const a of list) {
      const k = a.symbol ? shortName(a.symbol) : 'ทั้งพอร์ต / ตลาด';
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    const far = (a: Alert) => Math.abs(distancePct(a, a.symbol ? quotes[a.symbol]?.price : undefined) ?? Infinity);
    for (const v of m.values()) v.sort((x, y) => far(x) - far(y));
    return [...m.entries()];
  }, [list, quotes]);

  const fromTemplate = (i: number) => {
    const [, , p] = TEMPLATES[i];
    const d = newDraft(p);
    if (i === 1) d.params = { ...d.params, direction: 'down' };
    setForm({ draft: d });
  };

  return (
    <Page
      title="แจ้งเตือน"
      sub={active.length ? `เปิดอยู่ ${active.length} รายการ` : undefined}
      right={
        <HeadBtn onClick={() => setForm({ draft: newDraft({}) })} label="ตั้งเตือนใหม่" primary>
          <Icon name="plus" size={20} />
        </HeadBtn>
      }
    >
      <PushPrompt />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          ['active', `เปิดอยู่ ${active.length}`],
          ['done', `เตือนแล้ว / ปิด ${done.length}`],
          ['history', 'ประวัติ'],
        ]}
      />
      {tab === 'active' && <DcaReminderList />}
      {tab !== 'history' && (
        <>
          {!list.length &&
            (tab === 'active' ? (
              <div className="mt-2">
                <p className="mb-3 text-sm text-muted">ยังไม่มีการเตือน เริ่มจากแบบที่ใช้บ่อย:</p>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                  {TEMPLATES.map(([t, d], i) => (
                    <button key={t} className="min-h-[84px] rounded-2xl bg-panel p-3 text-left" onClick={() => fromTemplate(i)}>
                      <span className="block font-semibold">{t}</span>
                      <span className="mt-0.5 block text-xs text-muted">{d}</span>
                    </button>
                  ))}
                </div>
                <p className="mt-4 text-xs text-muted">หรือกดค้างบนกราฟ แล้วแตะ "เตือนที่ราคา…"</p>
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-muted">ยังไม่มีรายการ</p>
            ))}
          <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6">
            {groups.map(([g, items]) => (
              <div key={g} className="mb-3">
                <div className="mt-3 mb-1 text-[13px] font-semibold text-muted">{g}</div>
                <ul className="rounded-2xl bg-panel px-3">
                  {items.map((a, i) => (
                    <li key={a.id} className={`flex items-center gap-1 ${i ? 'border-t border-line' : ''}`}>
                      <button className="min-h-[60px] min-w-0 flex-1 py-2 text-left" onClick={() => setForm({ draft: draftFrom(a), id: a.id })}>
                        <span className="block truncate font-semibold">{describe(a)}</span>
                        <span className="block truncate text-xs text-muted">
                          {tab === 'active' && dist(a) !== null && (
                            <span className={`num font-semibold ${Math.abs(dist(a)!) < 1 ? 'text-accent-ink' : 'text-fg'}`} title="ราคาต้องขยับอีกเท่านี้จึงจะถึง">
                              ห่าง {dist(a)! >= 0 ? '+' : ''}
                              {dist(a)!.toFixed(2)}% ·{' '}
                            </span>
                          )}
                          {TYPE_LABEL[a.type]} · {a.repeat === 'every' ? `ทุกครั้ง (เว้น ${a.cooldownMin ?? 30} นาที)` : 'ครั้งเดียว'}
                          {a.lastTriggeredAt ? ` · เตือนเมื่อ ${fmtDateTimeTh(a.lastTriggeredAt, tz)}` : ''}
                          {a.note ? ` · ${a.note}` : ''}
                          {SERVER_ONLY.includes(a.type) && !supabase ? ' · ต้องเข้าสู่ระบบ' : ''}
                        </span>
                      </button>
                      <span className="w-14 shrink-0">
                        <Switch
                          label=""
                          on={a.active}
                          set={(v) => st.update(a.id, { active: v, ...(v ? { lastTriggeredAt: undefined, lastPrice: undefined } : {}) })}
                        />
                      </span>
                      <button className="tap flex items-center justify-center text-muted" onClick={() => setDel(a.id)} aria-label="ลบ">
                        <Icon name="trash" size={20} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
      {tab === 'history' && (
        <ul className="rounded-2xl bg-panel px-3">
          {!events.length && <p className="py-8 text-center text-sm text-muted">ยังไม่เคยเตือน</p>}
          {events.map((e, i) => (
            <li key={e.id} className={`py-2.5 ${i ? 'border-t border-line' : ''}`}>
              <div className="text-sm">{e.message}</div>
              <div className="text-xs text-muted">
                {fmtDateTimeTh(e.createdAt, tz)} · {e.source === 'server' ? 'แจ้งเตือนมือถือ' : 'ในแอป'}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-muted">ตอนเปิดแอปจะเตือนทันที ตอนปิดแอปเซิร์ฟเวอร์ตรวจทุก 1 นาที ราคาที่พุ่งแล้วกลับเร็วมากอาจไม่ทันเตือน</p>
      {form && (
        <BottomSheet title={form.id ? 'แก้ไขการเตือน' : 'ตั้งเตือนใหม่'} onClose={() => setForm(null)} tall>
          <AlertForm key={form.id ?? JSON.stringify(form.draft)} initial={form.draft} editId={form.id} onDone={() => setForm(null)} />
        </BottomSheet>
      )}
      {del && (
        <Confirm
          text="ลบการเตือนนี้?"
          onNo={() => setDel(null)}
          onYes={() => {
            st.remove(del);
            setDel(null);
          }}
        />
      )}
    </Page>
  );
}
