import { useMemo, useState } from 'react';
import type { Drawing, DrawingType } from '../../../types';
import { useDrawings } from '../../../store/drawingStore';
import { useChart } from '../../../store/chartStore';
import { toast, useUi } from '../../../store/uiStore';
import { BottomSheet, Confirm, Switch } from '../../layout/BottomSheet';
import { Icon } from '../../common/Icon';
import { COLORS } from './DrawingToolbar';
import { fmtPrice } from '../../../lib/format';

export const TOOLS: { type: DrawingType; label: string; icon: string; hint: string }[] = [
  { type: 'hline', label: 'แนวนอน', icon: 'hline', hint: 'แนวรับ/แนวต้าน ตั้งเตือนได้' },
  { type: 'trend', label: 'เส้นเทรนด์', icon: 'trend', hint: 'ลากจากจุดถึงจุด' },
  { type: 'ray', label: 'เส้นต่อยาว', icon: 'ray', hint: 'เทรนด์ที่ยืดไปข้างหน้า' },
  { type: 'vline', label: 'แนวตั้ง', icon: 'vline', hint: 'มาร์กวันหรือเวลา' },
  { type: 'rect', label: 'กรอบโซน', icon: 'rect', hint: 'โซนราคาสะสม' },
  { type: 'fib', label: 'Fibonacci', icon: 'fib', hint: 'ระดับย่อตัว 0.382–0.618' },
  { type: 'measure', label: 'วัดระยะ', icon: 'measure', hint: 'ขึ้น/ลงกี่ % กี่แท่ง' },
];

const toolOf = (t: DrawingType) => TOOLS.find((x) => x.type === t)!;

function describe(d: Drawing): string {
  const [a, b] = d.points;
  switch (d.type) {
    case 'hline':
      return fmtPrice(a.price);
    case 'vline':
      return new Date(a.time * 1000).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    case 'rect':
      return `${fmtPrice(Math.min(a.price, b.price))} – ${fmtPrice(Math.max(a.price, b.price))}`;
    case 'measure': {
      const pct = ((b.price - a.price) / a.price) * 100;
      return `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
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
  const color = useDrawings((s) => s.color);
  const magnet = useDrawings((s) => s.magnet);
  const [ask, setAsk] = useState(false);
  const st = useDrawings.getState();

  const pick = (t: DrawingType) => {
    st.setTool(t);
    if (hidden) st.setHidden(false);
    close();
  };

  return (
    <BottomSheet title="วาดเส้น" onClose={close}>
      <div className="grid grid-cols-4 gap-2">
        {TOOLS.map((t) => (
          <button
            key={t.type}
            className="flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl bg-panel2 px-1 py-2 text-center active:ring-2 active:ring-accent"
            onClick={() => pick(t.type)}
          >
            <Icon name={t.icon} size={24} />
            <span className="text-xs leading-tight font-medium">{t.label}</span>
          </button>
        ))}
        <button
          className="flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl bg-panel2 px-1 py-2 text-center text-muted disabled:opacity-40"
          disabled={!drawings.length}
          onClick={() => {
            const d = st.undo(symbol);
            if (d) toast(`ลบ${toolOf(d.type).label}ล่าสุดแล้ว`, 'info', 1500);
          }}
        >
          <Icon name="undo" size={24} />
          <span className="text-xs leading-tight font-medium">ย้อนกลับ</span>
        </button>
      </div>

      <div className="mt-4 rounded-xl bg-panel2/60 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-sm text-muted">สี</span>
          <div className="no-scrollbar ml-auto flex overflow-x-auto">
            {COLORS.map((c) => (
              <button key={c} className="tap flex shrink-0 items-center justify-center" onClick={() => st.setColor(c)} aria-label={`สี ${c}`}>
                <span className={`h-6 w-6 rounded-full ${color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel2' : ''}`} style={{ background: c }} />
              </button>
            ))}
          </div>
        </div>
        <Switch label="แม่เหล็ก — ดูดเข้าราคาเปิด/สูง/ต่ำ/ปิด" hint="วางเส้นตรงยอด-ก้นแท่งได้แม่น ปิดเพื่อวางอิสระ" on={magnet} set={st.setMagnet} />
      </div>

      <div className="mt-4 flex items-center justify-between">
        <h3 className="label mb-0">เส้นบนกราฟนี้ ({drawings.length})</h3>
        {drawings.length > 0 && (
          <button className="flex min-h-11 items-center gap-1 px-1 text-sm text-muted" onClick={() => st.setHidden(!hidden)}>
            <Icon name={hidden ? 'eye' : 'eyeOff'} size={18} /> {hidden ? 'แสดง' : 'ซ่อน'}ทั้งหมด
          </button>
        )}
      </div>
      {drawings.length === 0 ? (
        <p className="rounded-xl bg-panel2/60 px-3 py-4 text-sm text-muted">ยังไม่มีเส้น — เลือกเครื่องมือด้านบน แล้วแตะบนกราฟ (แตะค้างแล้วลากเพื่อเล็งด้วยแว่นขยาย ยกนิ้วเพื่อวาง)</p>
      ) : (
        <ul className={`rounded-xl bg-panel2/60 px-3 ${hidden ? 'opacity-50' : ''}`}>
          {[...drawings].reverse().map((d) => (
            <li key={d.id} className="flex items-center gap-2 border-b border-line last:border-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ color: d.color, background: d.color + '22' }}>
                <Icon name={toolOf(d.type).icon} size={18} />
              </span>
              <button
                className="min-h-12 min-w-0 flex-1 text-left"
                onClick={() => {
                  st.setHidden(false);
                  st.select(d.id);
                  close();
                }}
              >
                <span className="block text-sm font-medium">
                  {toolOf(d.type).label}
                  {d.locked && <Icon name="lock" size={13} className="ml-1 inline text-muted" />}
                </span>
                <span className="num block truncate text-xs text-muted">{describe(d)}</span>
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
