import { COMPARE_COLORS, MAX_COMPARE } from '../../lib/compare';
import { shortName } from '../../lib/data/symbols';
import { useEffect, useRef, useState } from 'react';
import type { ChartType, IndicatorConfig } from '../../types';
import { INDICATOR_DEFAULTS, useChart, type IndicatorDef } from '../../store/chartStore';
import { toast, useUi } from '../../store/uiStore';
import { useSettings } from '../../store/settingsStore';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';
import { COLORS } from '../chart/drawings/DrawingToolbar';
import { Glyph } from './Glyph';

type Kind = IndicatorConfig['kind'];
type Group = IndicatorDef['group'];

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
  level: 'Oversold ≤',
  upper: 'Overbought ≥',
  left: 'Pivot ซ้าย (แท่ง)',
  right: 'Pivot ขวา (แท่ง)',
  min: 'ห่างอย่างน้อย (แท่ง)',
  max: 'ห่างไม่เกิน (แท่ง)',
};
/** on / off params (1 / 0), shown as chips instead of steppers */
const TOGGLES: Record<string, string> = { bull: 'Bull', hbull: 'H Bull (ซ่อน)', bear: 'Bear', hbear: 'H Bear (ซ่อน)' };
const STEP: Record<string, number> = { mult: 0.5 };

/** common periods to pick with one tap */
const QUICK: Partial<Record<Kind, number[]>> = {
  ema: [9, 20, 50, 100, 200],
  sma: [20, 50, 100, 200],
  rsi: [7, 14, 21],
  atr: [7, 14, 21],
};

/** kinds people often stack several of (EMA 20/50/200); the rest open the one already on the chart */
const MULTI: Kind[] = ['ema', 'sma'];

const GROUPS: [Group | 'all', string][] = [
  ['all', 'ทั้งหมด'],
  ['trend', 'แนวโน้ม'],
  ['momentum', 'โมเมนตัม'],
  ['volatility', 'ความผันผวน'],
];

interface Preset {
  name: string;
  desc: string;
  items: { kind: Kind; params?: Record<string, number>; color?: string }[];
}

const PRESETS: Preset[] = [
  {
    name: 'ดูเทรนด์',
    desc: 'EMA 20 / 50 / 200',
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
  const v = c.kind === 'rsidiv' ? [c.params.period] : Object.values(c.params);
  return `${INDICATOR_DEFAULTS[c.kind].label}${v.length ? ' ' + v.join(', ') : ''}`;
};
const swatch = (c: IndicatorConfig | { kind: Kind; color: string }) =>
  c.kind === 'supertrend' ? 'linear-gradient(90deg,#22c55e 50%,#ef4444 50%)' : c.color;

function Stepper({ label, value, step, onChange }: { label: string; value: string; step: number; onChange: (v: string) => void }) {
  const bump = (d: number) => {
    const n = Math.round(((Number(value) || 0) + d) * 100) / 100;
    if (n > 0) onChange(String(n));
  };
  return (
    <label className="block">
      <span className="label">{label}</span>
      <span className="flex items-center rounded-xl border border-line bg-panel2 focus-within:border-accent">
        <button type="button" className="tap flex items-center justify-center text-muted active:text-fg" onClick={() => bump(-step)} aria-label={`ลด${label}`}>
          <Icon name="minus" size={18} />
        </button>
        <input
          className="num min-w-0 flex-1 bg-transparent py-2.5 text-center text-[15px] font-semibold outline-none"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="tap flex items-center justify-center text-muted active:text-fg" onClick={() => bump(step)} aria-label={`เพิ่ม${label}`}>
          <Icon name="plus" size={18} />
        </button>
      </span>
    </label>
  );
}

/** Changes apply as you edit; no separate save step. */
function Editor({ cfg, onDone }: { cfg: IndicatorConfig; onDone: () => void }) {
  // params added to a kind later (e.g. RSI หลาย TF's overbought) get their default
  const [p, setP] = useState<Record<string, string>>(Object.fromEntries(Object.entries(fullParams(cfg.kind, cfg.params)).map(([k, v]) => [k, String(v)])));
  const def = INDICATOR_DEFAULTS[cfg.kind];
  const quick = QUICK[cfg.kind];
  const keys = Object.keys(p).filter((k) => !(k in TOGGLES));
  const toggles = Object.keys(p).filter((k) => k in TOGGLES);
  const st = useChart.getState();

  const apply = (next: Record<string, string>) => {
    setP(next);
    if (Object.entries(next).every(([k, v]) => Number(v) > 0 || (k in TOGGLES && v === '0')))
      st.updateIndicator(cfg.id, { params: Object.fromEntries(Object.entries(next).map(([k, v]) => [k, Number(v)])) });
  };

  return (
    <div className="mx-1 mb-2 space-y-3 rounded-xl bg-panel p-3">
      {quick && (
        <div className="flex flex-wrap gap-1.5">
          {quick.map((n) => (
            <button key={n} className={`chip num ${p.period === String(n) ? 'chip-on' : ''}`} onClick={() => apply({ ...p, period: String(n) })}>
              {n}
            </button>
          ))}
        </div>
      )}
      {keys.length > 0 && (
        <div className={`grid gap-2 ${keys.length > 1 ? 'grid-cols-2' : ''}`}>
          {keys.map((k) => (
            <Stepper key={k} label={PARAM_LABEL[k] ?? k} value={p[k]} step={STEP[k] ?? 1} onChange={(v) => apply({ ...p, [k]: v })} />
          ))}
        </div>
      )}
      {toggles.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {toggles.map((k) => (
            <button key={k} aria-pressed={p[k] === '1'} className={`chip ${p[k] === '1' ? 'chip-on' : ''}`} onClick={() => apply({ ...p, [k]: p[k] === '1' ? '0' : '1' })}>
              {TOGGLES[k]}
            </button>
          ))}
        </div>
      )}
      {!def.pane && cfg.kind !== 'supertrend' && (
        <div className="no-scrollbar -mx-1 flex overflow-x-auto">
          {COLORS.map((c) => (
            <button key={c} className="tap flex shrink-0 items-center justify-center" onClick={() => st.updateIndicator(cfg.id, { color: c })} aria-label={`สี ${c}`}>
              <span className={`h-6 w-6 rounded-full ${cfg.color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel' : ''}`} style={{ background: c }} />
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        <button
          className="btn-ghost px-2 text-sm"
          onClick={() => {
            apply(Object.fromEntries(Object.entries(def.params).map(([k, v]) => [k, String(v)])));
            st.updateIndicator(cfg.id, { color: def.color });
          }}
        >
          ค่าเริ่มต้น
        </button>
        <button className="btn-danger px-2 text-sm" onClick={() => st.removeIndicator(cfg.id)}>
          เอาออก
        </button>
        <button className="btn-primary px-2 text-sm" onClick={onDone}>
          เสร็จ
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
      <div className="flex items-center">
        <button className="flex min-h-13 flex-1 items-center gap-3 pl-3 text-left" onClick={onToggle} aria-expanded={open}>
          <span className={`h-7 w-1.5 shrink-0 rounded-full ${c.visible ? '' : 'opacity-30'}`} style={{ background: swatch(c) }} />
          <span className="min-w-0 flex-1">
            <span className={`block truncate font-semibold ${c.visible ? '' : 'text-muted'}`}>{nameOf(c)}</span>
            <span className="block text-xs text-muted">{c.visible ? (def.pane ? 'ช่องล่าง' : 'ทับกราฟ') : 'ซ่อนอยู่'}</span>
          </span>
        </button>
        <button className="tap flex items-center justify-center text-muted" onClick={() => st.updateIndicator(c.id, { visible: !c.visible })} aria-label={c.visible ? 'ซ่อน' : 'แสดง'}>
          <Icon name={c.visible ? 'eye' : 'eyeOff'} size={20} />
        </button>
        <button className="tap flex items-center justify-center text-muted" onClick={onToggle} aria-label="ปรับค่า">
          <Icon name="chevron" size={18} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && <Editor cfg={c} onDone={onToggle} />}
    </li>
  );
}

export function IndicatorsSheet() {
  const close = useUi((s) => s.close);
  const list = useChart((s) => s.indicators);
  // opened from the chart legend's ⚙: start with that indicator's settings open
  const [edit, setEdit] = useState<string | null>(() => (useUi.getState().sheetArg?.edit as string | undefined) ?? null);
  const [group, setGroup] = useState<Group | 'all'>('all');
  const top = useRef<HTMLElement>(null);
  const st = useChart.getState();
  const compare = useChart((s) => s.compare);
  const templates = useChart((s) => s.templates);
  const mine = useSettings();
  const [tplName, setTplName] = useState('');
  const panes = list.filter((c) => c.visible && INDICATOR_DEFAULTS[c.kind].pane).length;

  // newly added or re-opened indicators show their settings, so bring them into view
  useEffect(() => {
    if (edit) top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [edit]);

  const pickKind = (kind: Kind) => {
    const existing = list.filter((c) => c.kind === kind);
    if (existing.length && !MULTI.includes(kind)) {
      setEdit(existing[0].id);
      return;
    }
    st.addIndicator(kind);
    const added = useChart.getState().indicators.at(-1);
    if (added) setEdit(added.id);
    toast(`เพิ่ม ${nameOf({ kind, params: fullParams(kind) })} แล้ว`, 'success', 1500);
  };

  const kinds = (Object.keys(INDICATOR_DEFAULTS) as Kind[]).filter((k) => group === 'all' || INDICATOR_DEFAULTS[k].group === group);

  return (
    <BottomSheet title="อินดิเคเตอร์" onClose={close}>
      <section ref={top} className="scroll-mt-2">
        {list.length > 0 ? (
          <>
            <div className="flex items-center justify-between">
              <h3 className="label mb-0">บนกราฟ ({list.length})</h3>
              <button className="min-h-11 px-1 text-sm text-muted" onClick={() => st.clearIndicators()}>
                เอาออกทั้งหมด
              </button>
            </div>
            <ul className="rounded-xl bg-panel2/60 px-1">
              {list.map((c) => (
                <ActiveRow key={c.id} c={c} open={edit === c.id} onToggle={() => setEdit(edit === c.id ? null : c.id)} />
              ))}
            </ul>
            {panes > 2 && <p className="mt-2 text-xs text-accent-ink">มีช่องล่าง {panes} ช่อง กราฟหลักจะเตี้ยลง ซ่อนบางตัวไว้ได้</p>}
          </>
        ) : (
          <p className="rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">ยังไม่มีอินดิเคเตอร์บนกราฟ เริ่มจากชุดสำเร็จรูป หรือแตะตัวที่ต้องการด้านล่าง</p>
        )}
      </section>

      <h3 className="label mt-5">พอร์ตของฉันบนกราฟ</h3>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['showTradeMarkers', 'จุดซื้อขาย (B / S)'],
            ['showAvgCostLine', 'เส้นทุนเฉลี่ย (AVG)'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} className={`chip flex items-center gap-1.5 ${mine[k] ? 'chip-on' : ''}`} aria-pressed={mine[k]} onClick={() => mine.set({ [k]: !mine[k] })}>
            <Icon name={mine[k] ? 'eye' : 'eyeOff'} size={14} /> {label}
          </button>
        ))}
      </div>

      <h3 className="label mt-5">เปรียบเทียบกับหุ้นอื่น (เส้น %)</h3>
      <div className="flex flex-wrap gap-2">
        {compare.map((c, i) => (
          <span key={c} className="chip chip-on flex items-center gap-1.5 pr-1">
            <span className="h-2 w-2 rounded-full" style={{ background: COMPARE_COLORS[i % COMPARE_COLORS.length] }} />
            {shortName(c)}
            <button className="flex h-7 w-7 items-center justify-center rounded-full" aria-label={`เลิกเทียบ ${shortName(c)}`} onClick={() => st.removeCompare(c)}>
              <Icon name="x" size={14} />
            </button>
          </span>
        ))}
        {compare.length < MAX_COMPARE && (
          <button className="chip flex items-center gap-1" onClick={() => useUi.getState().open('search', { compare: true })}>
            <Icon name="plus" size={14} /> เพิ่มตัวเทียบ
          </button>
        )}
      </div>

      <h3 className="label mt-5">ชุดสำเร็จรูป</h3>
      <div className="grid grid-cols-3 gap-2">
        {PRESETS.map((pr) => {
          const done = pr.items.every((i) => has(list, i.kind, i.params));
          return (
            <button
              key={pr.name}
              className={`flex min-h-[68px] flex-col items-start justify-between gap-1 rounded-xl px-3 py-2.5 text-left ring-1 ${done ? 'text-muted ring-line' : 'bg-panel2 ring-transparent active:ring-accent'}`}
              disabled={done}
              onClick={() => {
                pr.items.filter((i) => !has(list, i.kind, i.params)).forEach((i) => st.addIndicator(i.kind, i.params, i.color));
                toast(`เพิ่มชุด "${pr.name}" แล้ว`, 'success', 1500);
              }}
            >
              <span className="flex items-center gap-1">
                {pr.items.map((i, n) => (
                  <span key={n} className="h-2 w-2 rounded-full" style={{ background: swatch({ kind: i.kind, color: i.color ?? INDICATOR_DEFAULTS[i.kind].color }) }} />
                ))}
                {done && <Icon name="check" size={14} className="ml-0.5 text-up" />}
              </span>
              <span>
                <span className="block text-sm font-semibold">{pr.name}</span>
                <span className="block text-[11px] leading-tight text-muted">{pr.desc}</span>
              </span>
            </button>
          );
        })}
      </div>

      <h3 className="label mt-5">ชุดของฉัน</h3>
      {templates.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {templates.map((t) => (
            <span key={t.id} className="chip flex items-center gap-1 pr-1">
              <button
                className="min-h-9"
                onClick={() => {
                  st.applyTemplate(t.id);
                  toast(`ใช้ชุด "${t.name}" แล้ว`, 'success', 1500);
                }}
                title={t.items.map((i) => nameOf(i)).join(' · ')}
              >
                {t.name} <span className="text-muted">· {t.items.length}</span>
              </button>
              <button className="flex h-7 w-7 items-center justify-center rounded-full text-muted" aria-label={`ลบชุด ${t.name}`} onClick={() => st.removeTemplate(t.id)}>
                <Icon name="x" size={14} />
              </button>
            </span>
          ))}
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = tplName.trim() || `ชุดที่ ${templates.length + 1}`;
          st.saveTemplate(name);
          setTplName('');
          toast(`บันทึกชุด "${name}" แล้ว`, 'success', 1500);
        }}
      >
        <input className="field min-w-0 flex-1" placeholder="ตั้งชื่อชุด เช่น เทรดสั้น" value={tplName} onChange={(e) => setTplName(e.target.value)} aria-label="ชื่อชุดอินดิเคเตอร์" />
        <button className="btn-primary shrink-0 px-4 disabled:opacity-40" disabled={!list.length}>
          บันทึกชุดที่ใช้อยู่
        </button>
      </form>
      {!list.length && <p className="mt-1 text-xs text-muted">เพิ่มอินดิเคเตอร์บนกราฟก่อน แล้วบันทึกเป็นชุดไว้ใช้ทีหลัง</p>}

      <div className="no-scrollbar -mx-4 mt-5 mb-2 flex gap-1.5 overflow-x-auto px-4">
        {GROUPS.map(([g, label]) => (
          <button key={g} className={`chip shrink-0 ${group === g ? 'chip-on' : ''}`} onClick={() => setGroup(g)} aria-pressed={group === g}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {kinds.map((k) => {
          const d = INDICATOR_DEFAULTS[k];
          const n = list.filter((c) => c.kind === k).length;
          const multi = MULTI.includes(k);
          return (
            <button
              key={k}
              className={`relative flex flex-col items-start rounded-xl p-3 text-left ring-1 active:bg-panel2/70 ${n ? 'bg-panel2 ring-accent/50' : 'bg-panel2/60 ring-transparent'}`}
              onClick={() => pickKind(k)}
            >
              <span className="flex w-full items-start justify-between">
                <Glyph kind={k} />
                {n > 0 ? (
                  <span className="flex h-6 min-w-6 items-center justify-center gap-0.5 rounded-full bg-accent px-1.5 text-xs font-semibold text-on-accent">
                    {n > 1 ? <span className="num">{n}</span> : <Icon name="check" size={13} />}
                  </span>
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent/15 text-accent-ink">
                    <Icon name="plus" size={14} />
                  </span>
                )}
              </span>
              <span className="mt-2 flex w-full flex-wrap items-baseline gap-x-1.5">
                <span className="text-[15px] leading-tight font-semibold">{d.label}</span>
                <span className="text-[11px] whitespace-nowrap text-muted">{d.pane ? 'ช่องล่าง' : 'ทับกราฟ'}</span>
              </span>
              <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted">{d.desc}</span>
              {n > 0 && multi && <span className="mt-1 text-[11px] text-accent-ink">แตะเพื่อเพิ่มอีกเส้น</span>}
            </button>
          );
        })}
      </div>
    </BottomSheet>
  );
}

export const CHART_TYPES: [ChartType, string, string][] = [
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
        {CHART_TYPES.map(([k, label, icon]) => (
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
