import { useState } from 'react';
import type { ChartType, IndicatorConfig } from '../../types';
import { INDICATOR_DEFAULTS, useChart, type IndicatorDef } from '../../store/chartStore';
import { toast, useUi } from '../../store/uiStore';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';
import { COLORS } from '../chart/drawings/DrawingToolbar';

type Kind = IndicatorConfig['kind'];

const PARAM_LABEL: Record<string, string> = {
  period: 'จำนวนแท่ง',
  mult: 'ตัวคูณ',
  fast: 'เส้นเร็ว',
  slow: 'เส้นช้า',
  signal: 'เส้นสัญญาณ',
  rsi: 'ความยาว RSI',
  stoch: 'ความยาว Stoch',
  k: 'ทำให้เรียบ %K',
  d: 'ทำให้เรียบ %D',
};

/** common periods to pick with one tap */
const QUICK: Partial<Record<Kind, number[]>> = {
  ema: [9, 20, 50, 100, 200],
  sma: [20, 50, 100, 200],
  rsi: [7, 14, 21],
  atr: [7, 14, 21],
};

const GROUPS: [IndicatorDef['group'], string][] = [
  ['trend', 'แนวโน้ม'],
  ['momentum', 'โมเมนตัม · จังหวะซื้อขาย'],
  ['volatility', 'ความผันผวน · ตั้ง stop'],
];

interface Preset {
  name: string;
  desc: string;
  items: { kind: Kind; params?: Record<string, number>; color?: string }[];
}

const PRESETS: Preset[] = [
  {
    name: 'ดูเทรนด์',
    desc: 'EMA 20 · 50 · 200',
    items: [
      { kind: 'ema', params: { period: 20 }, color: '#eab308' },
      { kind: 'ema', params: { period: 50 }, color: '#38bdf8' },
      { kind: 'ema', params: { period: 200 }, color: '#a855f7' },
    ],
  },
  { name: 'จังหวะเข้า', desc: 'RSI + MACD', items: [{ kind: 'rsi' }, { kind: 'macd' }] },
  { name: 'ตั้ง stop', desc: 'Supertrend + ATR', items: [{ kind: 'supertrend' }, { kind: 'atr' }] },
];

const sameParams = (a: Record<string, number>, b: Record<string, number>) => Object.keys(a).every((k) => a[k] === b[k]);
const fullParams = (kind: Kind, p?: Record<string, number>) => ({ ...INDICATOR_DEFAULTS[kind].params, ...p });
const has = (list: IndicatorConfig[], kind: Kind, p?: Record<string, number>) => list.some((c) => c.kind === kind && sameParams(c.params, fullParams(kind, p)));
const nameOf = (c: { kind: Kind; params: Record<string, number> }) => {
  const v = Object.values(c.params);
  return `${INDICATOR_DEFAULTS[c.kind].label}${v.length ? ' ' + v.join(', ') : ''}`;
};

function Editor({ cfg, onDone }: { cfg: IndicatorConfig; onDone: () => void }) {
  const [p, setP] = useState<Record<string, string>>(Object.fromEntries(Object.entries(cfg.params).map(([k, v]) => [k, String(v)])));
  const [color, setColor] = useState(cfg.color);
  const valid = Object.values(p).every((v) => Number(v) > 0);
  const def = INDICATOR_DEFAULTS[cfg.kind];
  const quick = QUICK[cfg.kind];
  const keys = Object.keys(cfg.params);
  const save = (params: Record<string, string>, c = color) => {
    useChart.getState().updateIndicator(cfg.id, { params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, Number(v)])), color: c });
    onDone();
  };
  return (
    <div className="mt-1 mb-2 space-y-3 rounded-xl bg-panel2 p-3">
      {quick && (
        <div>
          <span className="label">เลือกเร็ว</span>
          <div className="flex flex-wrap gap-1.5">
            {quick.map((n) => (
              <button key={n} className={`chip num ${p.period === String(n) ? 'chip-on' : ''}`} onClick={() => save({ ...p, period: String(n) })}>
                {n}
              </button>
            ))}
          </div>
        </div>
      )}
      {keys.length > 0 && (
        <div className={`grid gap-2 ${keys.length > 1 ? 'grid-cols-2' : ''}`}>
          {keys.map((k) => (
            <label key={k} className="block">
              <span className="label">{PARAM_LABEL[k] ?? k}</span>
              <input className="field num" inputMode="decimal" value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      {!def.pane && cfg.kind !== 'supertrend' && (
        <div>
          <span className="label">สีเส้น</span>
          <div className="flex gap-1">
            {COLORS.map((c) => (
              <button key={c} className="tap flex items-center justify-center" onClick={() => setColor(c)} aria-label={`สี ${c}`}>
                <span className={`h-6 w-6 rounded-full ${color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel2' : ''}`} style={{ background: c }} />
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button
          className="btn-ghost"
          onClick={() => {
            const d = Object.fromEntries(Object.entries(def.params).map(([k, v]) => [k, String(v)]));
            setP(d);
            setColor(def.color);
          }}
        >
          ค่าเริ่มต้น
        </button>
        <button className="btn-primary" disabled={!valid} onClick={() => save(p)}>
          ใช้ค่านี้
        </button>
      </div>
    </div>
  );
}

function ActiveRow({ c, open, onToggle }: { c: IndicatorConfig; open: boolean; onToggle: () => void }) {
  const st = useChart.getState();
  const def = INDICATOR_DEFAULTS[c.kind];
  return (
    <li className="border-b border-line last:border-0">
      <div className="flex items-center gap-1">
        <button className="flex min-h-13 flex-1 items-center gap-3 text-left" onClick={onToggle} aria-expanded={open}>
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: c.kind === 'supertrend' ? 'linear-gradient(90deg,#22c55e 50%,#ef4444 50%)' : c.color }} />
          <span className="min-w-0 flex-1">
            <span className={`block truncate font-semibold ${c.visible ? '' : 'text-muted line-through'}`}>{nameOf(c)}</span>
            <span className="block text-xs text-muted">{def.pane ? 'ช่องล่าง' : 'ทับกราฟ'} · แตะเพื่อปรับค่า</span>
          </span>
          <Icon name="chevron" size={18} className={`text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        <button className="tap flex items-center justify-center text-muted" onClick={() => st.updateIndicator(c.id, { visible: !c.visible })} aria-label={c.visible ? 'ซ่อน' : 'แสดง'}>
          <Icon name={c.visible ? 'eye' : 'eyeOff'} />
        </button>
        <button className="tap flex items-center justify-center text-down" onClick={() => st.removeIndicator(c.id)} aria-label="เอาออก">
          <Icon name="trash" />
        </button>
      </div>
      {open && <Editor cfg={c} onDone={onToggle} />}
    </li>
  );
}

export function IndicatorsSheet() {
  const close = useUi((s) => s.close);
  const list = useChart((s) => s.indicators);
  const [edit, setEdit] = useState<string | null>(null);
  const st = useChart.getState();
  const panes = list.filter((c) => c.visible && INDICATOR_DEFAULTS[c.kind].pane).length;

  const add = (kind: Kind, params?: Record<string, number>, color?: string) => {
    st.addIndicator(kind, params, color);
    toast(`เพิ่ม ${nameOf({ kind, params: fullParams(kind, params) })} แล้ว`, 'success', 1500);
  };

  return (
    <BottomSheet title="อินดิเคเตอร์" onClose={close}>
      {list.length > 0 && (
        <section className="mb-5">
          <div className="flex items-center justify-between">
            <h3 className="label mb-0">บนกราฟตอนนี้ ({list.length})</h3>
            <button className="min-h-11 px-1 text-sm text-down" onClick={() => st.clearIndicators()}>
              เอาออกทั้งหมด
            </button>
          </div>
          <ul className="rounded-xl bg-panel2/60 px-3">
            {list.map((c) => (
              <ActiveRow key={c.id} c={c} open={edit === c.id} onToggle={() => setEdit(edit === c.id ? null : c.id)} />
            ))}
          </ul>
          {panes > 2 && <p className="mt-2 text-xs text-accent-ink">มีช่องล่าง {panes} ช่อง กราฟหลักจะเตี้ยลง — ซ่อนบางตัวไว้ก็ได้</p>}
        </section>
      )}

      <h3 className="label">ชุดสำเร็จรูป</h3>
      <div className="mb-5 grid grid-cols-3 gap-2">
        {PRESETS.map((pr) => {
          const done = pr.items.every((i) => has(list, i.kind, i.params));
          return (
            <button
              key={pr.name}
              className={`flex min-h-16 flex-col items-start justify-center rounded-xl px-3 py-2 text-left ring-1 ${done ? 'bg-panel2/50 text-muted ring-line' : 'bg-panel2 ring-transparent active:ring-accent'}`}
              disabled={done}
              onClick={() => {
                pr.items.filter((i) => !has(list, i.kind, i.params)).forEach((i) => st.addIndicator(i.kind, i.params, i.color));
                toast(`เพิ่มชุด "${pr.name}" แล้ว`, 'success', 1500);
              }}
            >
              <span className="text-sm font-semibold">{done ? '✓ ' : ''}{pr.name}</span>
              <span className="text-[11px] leading-tight text-muted">{pr.desc}</span>
            </button>
          );
        })}
      </div>

      {GROUPS.map(([g, title]) => (
        <section key={g} className="mb-4">
          <h3 className="label">{title}</h3>
          <ul className="rounded-xl bg-panel2/60">
            {(Object.keys(INDICATOR_DEFAULTS) as Kind[])
              .filter((k) => INDICATOR_DEFAULTS[k].group === g)
              .map((k) => {
                const d = INDICATOR_DEFAULTS[k];
                const n = list.filter((c) => c.kind === k).length;
                return (
                  <li key={k} className="border-b border-line last:border-0">
                    <button className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left" onClick={() => add(k)}>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent-ink">
                        <Icon name="plus" size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="font-semibold">{d.label}</span>
                          <span className="rounded bg-line/70 px-1.5 text-[10px] text-muted">{d.pane ? 'ช่องล่าง' : 'ทับกราฟ'}</span>
                          {n > 0 && <span className="text-[11px] text-up">ใช้อยู่ {n}</span>}
                        </span>
                        <span className="block text-xs leading-snug text-muted">{d.desc}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </BottomSheet>
  );
}

const TYPES: [ChartType, string, string][] = [
  ['candle', 'แท่งเทียน', 'candle'],
  ['heikin', 'Heikin-Ashi', 'candle'],
  ['line', 'เส้น', 'line'],
  ['area', 'พื้นที่', 'area'],
];

export function ChartTypeSheet() {
  const close = useUi((s) => s.close);
  const type = useChart((s) => s.chartType);
  return (
    <BottomSheet title="รูปแบบกราฟ" onClose={close}>
      <div className="grid grid-cols-2 gap-2">
        {TYPES.map(([k, label, icon]) => (
          <button
            key={k}
            className={`btn-ghost justify-start ${type === k ? 'ring-2 ring-fg' : ''}`}
            onClick={() => {
              useChart.getState().setChartType(k);
              close();
            }}
          >
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </div>
    </BottomSheet>
  );
}
