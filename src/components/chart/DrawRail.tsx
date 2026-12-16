import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDrawings } from '../../store/drawingStore';
import { useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { Icon } from '../common/Icon';
import { Confirm } from '../layout/BottomSheet';
import { TOOLS } from './drawings/DrawSheet';

function RailBtn({ icon, label, on, onClick, tone }: { icon: string; label: string; on?: boolean; onClick: () => void; tone?: 'accent' | 'down' }) {
  // the rail scrolls, which would clip a tooltip inside it: draw the tooltip at <body>, beside the button
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  return (
    <button
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
        on ? 'bg-accent text-on-accent' : tone === 'accent' ? 'text-accent-ink hover:bg-accent/15' : tone === 'down' ? 'text-muted hover:bg-down/10 hover:text-down' : 'text-muted hover:bg-panel2 hover:text-fg'
      }`}
      onClick={onClick}
      onMouseEnter={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTip({ x: r.right + 8, y: r.top + r.height / 2 });
      }}
      onMouseLeave={() => setTip(null)}
      aria-label={label}
      aria-pressed={on}
    >
      <Icon name={icon} size={19} />
      {tip &&
        createPortal(
          <span
            className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-md bg-fg px-2 py-1 text-xs font-medium whitespace-nowrap text-bg shadow-lg"
            style={{ left: tip.x, top: tip.y }}
            role="tooltip"
          >
            {label}
          </span>,
          document.body,
        )}
    </button>
  );
}

/** Computer layout: drawing tools in a column left of the chart, one click each. */
export function DrawRail() {
  const tool = useDrawings((s) => s.tool);
  const magnet = useDrawings((s) => s.magnet);
  const hidden = useDrawings((s) => s.hidden);
  const waveTargets = useDrawings((s) => s.waveTargets);
  const all = useDrawings((s) => s.drawings);
  const symbol = useChart((s) => s.symbol);
  const count = useMemo(() => all.filter((d) => d.symbol === symbol && !d.deletedAt).length, [all, symbol]);
  const [ask, setAsk] = useState(false);
  const st = useDrawings.getState();
  return (
    <div className="no-scrollbar hidden w-[52px] shrink-0 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto border-r border-line bg-panel py-2 lg:flex">
      {TOOLS.map((t) => (
        <RailBtn
          key={t.type}
          icon={t.icon}
          label={t.label}
          on={tool === t.type}
          onClick={() => {
            if (tool === t.type) return st.setTool(null);
            st.setTool(t.type);
            if (hidden) st.setHidden(false);
          }}
        />
      ))}
      <div className="my-1 h-px w-7 bg-line" />
      <RailBtn icon="wave" label="ช่วยนับคลื่น Elliott" tone="accent" onClick={() => st.requestSuggest()} />
      <RailBtn
        icon="target"
        label={waveTargets ? 'เป้าคลื่น Elliott: แสดง (กดเพื่อซ่อน)' : 'เป้าคลื่น Elliott: ซ่อนอยู่ (กดเพื่อแสดง)'}
        on={waveTargets}
        onClick={() => st.setWaveTargets(!waveTargets)}
      />
      <RailBtn icon="magnet" label={magnet ? 'แม่เหล็ก: เปิด' : 'แม่เหล็ก: ปิด'} on={magnet} onClick={() => st.setMagnet(!magnet)} />
      <div className="mt-auto flex flex-col items-center gap-1">
        <RailBtn icon="undo" label="ย้อนกลับ (Ctrl+Z)" onClick={() => st.undo(symbol)} />
        <RailBtn icon={hidden ? 'eyeOff' : 'eye'} label={hidden ? 'แสดงเส้น' : 'ซ่อนเส้น'} onClick={() => st.setHidden(!hidden)} />
        <RailBtn icon="pencil" label={`เส้นทั้งหมด (${count})`} onClick={() => useUi.getState().open('draw')} />
        {count > 0 && <RailBtn icon="trash" label="ลบเส้นทั้งหมด" tone="down" onClick={() => setAsk(true)} />}
      </div>
      {ask && (
        <Confirm
          text={`ลบเส้นทั้งหมดบนกราฟนี้ (${count})?`}
          onNo={() => setAsk(false)}
          onYes={() => {
            st.removeAll(symbol);
            setAsk(false);
          }}
        />
      )}
    </div>
  );
}
