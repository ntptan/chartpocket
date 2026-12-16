import { useMemo, useState } from 'react';
import type { DrawingType } from '../../../types';
import { useDrawings } from '../../../store/drawingStore';
import { useChart } from '../../../store/chartStore';
import { useUi } from '../../../store/uiStore';
import { BottomSheet, Confirm } from '../../layout/BottomSheet';
import { Icon } from '../../common/Icon';
import { COLORS } from './DrawingToolbar';
import { fmtPrice } from '../../../lib/format';

const TOOLS: [DrawingType, string, string][] = [
  ['hline', 'เส้นแนวนอน', 'hline'],
  ['trend', 'เส้นแนวโน้ม', 'trend'],
  ['rect', 'กรอบโซนราคา', 'rect'],
  ['fib', 'Fibonacci', 'fib'],
];

export function DrawSheet() {
  const close = useUi((s) => s.close);
  const symbol = useChart((s) => s.symbol);
  const all = useDrawings((s) => s.drawings);
  const drawings = useMemo(() => all.filter((d) => d.symbol === symbol && !d.deletedAt), [all, symbol]);
  const hidden = useDrawings((s) => s.hidden);
  const color = useDrawings((s) => s.color);
  const [ask, setAsk] = useState(false);
  const st = useDrawings.getState();

  return (
    <BottomSheet title="วาดเส้น" onClose={close}>
      <div className="grid grid-cols-2 gap-2">
        {TOOLS.map(([k, label, icon]) => (
          <button
            key={k}
            className="btn-ghost justify-start"
            onClick={() => {
              st.setTool(k);
              if (hidden) st.setHidden(false);
              close();
            }}
          >
            <Icon name={icon} /> {label}
          </button>
        ))}
      </div>
      <h3 className="label mt-4">สีของเส้นใหม่</h3>
      <div className="flex gap-1">
        {COLORS.map((c) => (
          <button key={c} className="tap flex items-center justify-center" onClick={() => st.setColor(c)} aria-label={c}>
            <span className={`h-6 w-6 rounded-full ${color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel' : ''}`} style={{ background: c }} />
          </button>
        ))}
      </div>
      <h3 className="label mt-4">เส้นบนกราฟนี้ ({drawings.length})</h3>
      <ul className="mb-3">
        {drawings.map((d) => (
          <li key={d.id} className="flex items-center border-b border-line">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: d.color }} />
            <button
              className="min-h-11 flex-1 px-2 text-left text-sm"
              onClick={() => {
                st.select(d.id);
                close();
              }}
            >
              {TOOLS.find((t) => t[0] === d.type)?.[1]} · {fmtPrice(d.points[0].price)}
              {d.locked && ' 🔒'}
            </button>
            <button className="tap flex items-center justify-center text-down" onClick={() => st.remove(d.id)} aria-label="ลบ">
              <Icon name="trash" />
            </button>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-ghost" onClick={() => st.setHidden(!hidden)}>
          <Icon name={hidden ? 'eye' : 'eyeOff'} /> {hidden ? 'แสดงทั้งหมด' : 'ซ่อนทั้งหมด'}
        </button>
        <button className="btn-danger" disabled={!drawings.length} onClick={() => setAsk(true)}>
          <Icon name="trash" /> ลบทั้งหมด
        </button>
      </div>
      <p className="mt-3 text-xs text-muted">เลือกเครื่องมือ แล้วแตะจุดบนกราฟ — แตะค้างแล้วลากเพื่อเล็งด้วยแว่นขยาย ยกนิ้วเพื่อวาง</p>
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
