import { useMemo, useState } from 'react';
import type { Drawing, DrawingType } from '../../../types';
import { useDrawings } from '../../../store/drawingStore';
import { useChart } from '../../../store/chartStore';
import { toast, useUi } from '../../../store/uiStore';
import { BottomSheet, Confirm, Switch } from '../../layout/BottomSheet';
import { Icon } from '../../common/Icon';
import { COLORS } from './DrawingToolbar';
import { fmtPrice } from '../../../lib/format';
import { analyzeWaves, drawingWaveOpts, WAVE_LABELS, waveName } from '../../../lib/elliott';
import { positionStats } from '../../../lib/position';

export const TOOLS: {
  type: DrawingType;
  label: string;
  icon: string;
  hint: string;
}[] = [
  { type: 'hline', label: 'แนวนอน', icon: 'hline', hint: 'แนวรับ แนวต้าน' },
  {
    type: 'trend',
    label: 'เส้นเทรนด์',
    icon: 'trend',
    hint: 'ลากจากจุดถึงจุด',
  },
  {
    type: 'ray',
    label: 'เส้นต่อยาว',
    icon: 'ray',
    hint: 'เทรนด์ที่ยืดไปข้างหน้า',
  },
  { type: 'vline', label: 'แนวตั้ง', icon: 'vline', hint: 'มาร์กวันหรือเวลา' },
  { type: 'rect', label: 'กรอบโซน', icon: 'rect', hint: 'โซนราคาสะสม' },
  { type: 'brush', label: 'ปากกา', icon: 'brush', hint: 'วาดอิสระด้วยนิ้ว / เมาส์' },
  { type: 'fib', label: 'Fibonacci', icon: 'fib', hint: 'หาจุดย่อตัว' },
  {
    type: 'elliott',
    label: 'คลื่น 1–5',
    icon: 'wave',
    hint: 'Elliott เช็กกฎ + เป้า',
  },
  { type: 'abc', label: 'คลื่น A–B–C', icon: 'abc', hint: 'คลื่นปรับฐาน' },
  { type: 'triangle', label: 'Triangle A–E', icon: 'triangle', hint: 'ปรับฐานสามเหลี่ยม 5 ขา' },
  { type: 'wxy', label: 'คลื่นผสม W–X–Y', icon: 'wxy', hint: 'Double / Triple three' },
  {
    type: 'measure',
    label: 'วัดระยะ',
    icon: 'measure',
    hint: 'ขึ้น/ลงกี่ % กี่แท่ง',
  },
  { type: 'prange', label: 'ช่วงราคา', icon: 'prange', hint: 'ต่างกันกี่บาท/ดอลลาร์ กี่ %' },
  { type: 'arrow', label: 'ลูกศร', icon: 'arrow', hint: 'ชี้จุดสำคัญ' },
  { type: 'text', label: 'ข้อความ', icon: 'text', hint: 'จดโน้ตบนกราฟ' },
  { type: 'channel', label: 'ช่องขนาน', icon: 'channel', hint: 'กรอบเทรนด์ 3 จุด' },
  { type: 'fibext', label: 'Fib ต่อขยาย', icon: 'fibext', hint: 'เป้าจาก 3 จุด A B C' },
  { type: 'long', label: 'แผนซื้อ (Long)', icon: 'long', hint: 'จุดเข้า stop เป้า R:R' },
  { type: 'short', label: 'แผนขาย (Short)', icon: 'short', hint: 'เล่นขาลง stop เป้า' },
];

export const toolOf = (t: DrawingType) => TOOLS.find((x) => x.type === t)!;

/** Tools by category: the computer rail shows one button per category, the phone sheet one section each. */
export const TOOL_GROUPS: { id: string; label: string; tools: DrawingType[] }[] = [
  { id: 'lines', label: 'เส้น', tools: ['trend', 'ray', 'hline', 'vline', 'arrow', 'channel'] },
  { id: 'fib', label: 'Fibonacci', tools: ['fib', 'fibext'] },
  { id: 'wave', label: 'คลื่น Elliott', tools: ['elliott', 'abc', 'triangle', 'wxy'] },
  { id: 'plan', label: 'แผนเทรด & วัดระยะ', tools: ['long', 'short', 'measure', 'prange'] },
  { id: 'note', label: 'กรอบ & ข้อความ', tools: ['rect', 'text', 'brush'] },
];

export function describe(d: Drawing): string {
  const [a, b] = d.points;
  switch (d.type) {
    case 'hline':
      return fmtPrice(a.price);
    case 'vline':
      return new Date(a.time * 1000).toLocaleString('th-TH', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    case 'rect':
      return `${fmtPrice(Math.min(a.price, b.price))} – ${fmtPrice(Math.max(a.price, b.price))}`;
    case 'text':
      return d.text || 'ข้อความ';
    case 'long':
    case 'short': {
      const s = positionStats(d.type, a.price, b.price, d.points[2].price);
      return `เข้า ${fmtPrice(a.price)} · R:R ${s.rr.toFixed(2)}`;
    }
    case 'prange':
    case 'measure': {
      const pct = ((b.price - a.price) / a.price) * 100;
      return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
    }
    case 'elliott':
    case 'abc':
    case 'triangle':
    case 'wxy': {
      const opts = drawingWaveOpts(d);
      const w = analyzeWaves(
        d.type,
        d.points.map((p) => p.price),
        opts,
      );
      const last = WAVE_LABELS[d.type][d.points.length - 1];
      const strong = w.targets.find((t) => t.strong);
      const head = w.issues.length ? `ผิดกฎ ${w.issues.length} ข้อ` : `${waveName(d.type, w, opts)} · นับถึง ${last}`;
      return strong ? `${head} · เป้า ${w.next} ${fmtPrice(strong.price)}` : head;
    }
    case 'brush': {
      const ps = d.points.map((p) => p.price);
      return `${fmtPrice(Math.min(...ps))} – ${fmtPrice(Math.max(...ps))}`;
    }
    default:
      return `${fmtPrice(a.price)} → ${fmtPrice(b.price)}`;
  }
}

export function DrawSheet() {
  const close = useUi((s) => s.close);
  const symbol = useChart((s) => s.symbol);
  const all = useDrawings((s) => s.drawings);
  const drawings = useMemo(() => all.filter((d) => d.symbol === symbol && !d.deletedAt), [all, symbol]);
  const hidden = useDrawings((s) => s.hidden);
  const canUndo = useDrawings((s) => s.past.some((e) => e.symbol === symbol) || s.drawings.some((d) => d.symbol === symbol && !d.deletedAt));
  const canRedo = useDrawings((s) => s.future.some((e) => e.symbol === symbol));
  const color = useDrawings((s) => s.color);
  const magnet = useDrawings((s) => s.magnet);
  const waveTargets = useDrawings((s) => s.waveTargets);
  const [ask, setAsk] = useState(false);
  const st = useDrawings.getState();

  const pick = (t: DrawingType) => {
    st.setTool(t);
    if (hidden) st.setHidden(false);
    close();
  };

  return (
    <BottomSheet title="วาดเส้น" onClose={close}>
      {TOOL_GROUPS.map((g, gi) => (
        <section key={g.id} className={gi ? 'mt-3' : ''}>
          <h3 className="mb-1.5 px-1 text-[11px] font-semibold tracking-wide text-muted">{g.label}</h3>
          <div className="grid grid-cols-2 gap-2">
            {g.tools.map(toolOf).map((t, i) => (
              <button
                key={t.type}
                className={`flex min-h-[60px] items-center gap-3 rounded-xl bg-panel2 px-3 py-2 text-left active:ring-2 active:ring-accent ${i === g.tools.length - 1 && g.tools.length % 2 ? 'col-span-2' : ''}`}
                onClick={() => pick(t.type)}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-panel" style={{ color }}>
                  <Icon name={t.icon} size={20} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm leading-tight font-semibold">{t.label}</span>
                  <span className="block text-[11px] leading-snug text-muted">{t.hint}</span>
                </span>
              </button>
            ))}
          </div>
          {g.id === 'wave' && (
          <button
            className="mt-2 flex min-h-[56px] w-full items-center gap-3 rounded-xl bg-accent/12 px-3 py-2 text-left ring-1 ring-accent/40 active:bg-accent/20"
            onClick={() => {
              if (hidden) st.setHidden(false);
              close();
              st.requestSuggest();
            }}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent">
              <Icon name="wave" size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm leading-tight font-semibold text-accent-ink">ช่วยนับคลื่น Elliott</span>
              <span className="block text-[11px] leading-snug text-muted">หาจุดกลับตัวจากกราฟช่วงที่เห็น แล้ววางร่างให้ปรับต่อ</span>
            </span>
          </button>
          )}
        </section>
      ))}

      <div className="mt-3 flex items-center gap-1 rounded-xl bg-panel2/60 py-1 pr-1 pl-3">
        <span className="shrink-0 text-sm text-muted">สีเส้นใหม่</span>
        <div className="no-scrollbar ml-auto flex overflow-x-auto">
          {COLORS.map((c) => (
            <button key={c} className="flex h-11 w-9 shrink-0 items-center justify-center" onClick={() => st.setColor(c)} aria-label={`สี ${c}`} aria-pressed={color === c}>
              <span className={`h-5 w-5 rounded-full ${color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel2' : ''}`} style={{ background: c }} />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 divide-y divide-line rounded-xl bg-panel2/60 px-3">
        <Switch label="แม่เหล็ก" hint="ดูดจุดเข้าราคาเปิด/สูง/ต่ำ/ปิดของแท่ง" on={magnet} set={st.setMagnet} />
        <Switch
          label="เป้าคลื่น Elliott"
          hint="เส้นเป้า / จุดนับผิด ของคลื่นที่เลือกอยู่ (หรือที่แก้ล่าสุด) ทีละอัน"
          on={waveTargets}
          set={st.setWaveTargets}
        />
      </div>

      <div className="mt-5 flex items-center gap-1">
        <h3 className="label mb-0 flex-1">เส้นบนกราฟนี้ ({drawings.length})</h3>
        {canUndo && (
          <button
            className="flex min-h-11 items-center gap-1 px-2 text-sm text-muted"
            aria-label="ย้อนกลับ"
            onClick={() => {
              if (st.undo(symbol)) toast('ย้อนกลับแล้ว', 'info', 1500);
            }}
          >
            <Icon name="undo" size={18} /> ย้อน
          </button>
        )}
        {canRedo && (
          <button className="flex min-h-11 items-center gap-1 px-2 text-sm text-muted" aria-label="ทำซ้ำ" onClick={() => st.redo(symbol)}>
            <Icon name="redo" size={18} /> ทำซ้ำ
          </button>
        )}
        {drawings.length > 0 && (
          <>
            <button className="flex min-h-11 items-center gap-1 px-2 text-sm text-muted" onClick={() => st.setHidden(!hidden)}>
              <Icon name={hidden ? 'eye' : 'eyeOff'} size={18} /> {hidden ? 'แสดง' : 'ซ่อน'}
            </button>
          </>
        )}
      </div>
      {drawings.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">
          ยังไม่มีเส้น เลือกเครื่องมือแล้วแตะหรือคลิกบนกราฟ · บนมือถือแตะค้างแล้วลากเพื่อเล็งด้วยแว่นขยาย ยกนิ้วเพื่อวางจุด
        </p>
      ) : (
        <ul className={`rounded-xl bg-panel2/60 px-3 ${hidden ? 'opacity-50' : ''}`}>
          {[...drawings].reverse().map((d) => (
            <li key={d.id} className="flex items-center gap-2 border-b border-line last:border-0">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${d.off ? 'opacity-40' : ''}`}
                style={{ color: d.color, background: d.color + '22' }}
              >
                <Icon name={toolOf(d.type).icon} size={18} />
              </span>
              <button
                className={`min-h-12 min-w-0 flex-1 text-left ${d.off ? 'opacity-50' : ''}`}
                onClick={() => {
                  st.setHidden(false);
                  if (d.off) st.update(d.id, { off: undefined });
                  st.select(d.id);
                  close();
                }}
              >
                <span className="block text-sm font-medium">
                  {toolOf(d.type).label}
                  {d.locked && <Icon name="lock" size={13} className="ml-1 inline text-muted" />}
                  {d.off && <span className="ml-1.5 text-xs font-normal text-muted">· ซ่อนอยู่</span>}
                </span>
                <span className="num block truncate text-xs text-muted">{describe(d)}</span>
              </button>
              <button
                className={`tap flex items-center justify-center ${d.off ? 'text-muted' : ''}`}
                onClick={() => {
                  if (!d.off && st.selectedId === d.id) st.select(null);
                  st.update(d.id, { off: d.off ? undefined : true });
                }}
                aria-label={d.off ? 'แสดงเส้นนี้' : 'ซ่อนเส้นนี้'}
                aria-pressed={!d.off}
              >
                <Icon name={d.off ? 'eyeOff' : 'eye'} />
              </button>
              <button className="tap flex items-center justify-center text-down" onClick={() => st.remove(d.id)} aria-label="ลบ">
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {drawings.length > 1 && (
        <button className="btn-danger mt-3 w-full" onClick={() => setAsk(true)}>
          <Icon name="trash" /> ลบทั้งหมด {drawings.length} เส้น
        </button>
      )}
      {ask && (
        <Confirm
          text={`ลบเส้นทั้ง ${drawings.length} เส้นบนกราฟนี้?`}
          onNo={() => setAsk(false)}
          onYes={() => {
            st.removeAll(symbol);
            setAsk(false);
          }}
        />
      )}
    </BottomSheet>
  );
}
