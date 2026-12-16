import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDrawings } from '../../store/drawingStore';
import { useAlerts } from '../../store/alertStore';
import { useChart } from '../../store/chartStore';
import { toast, useUi } from '../../store/uiStore';
import { fmtPrice } from '../../lib/format';
import { Icon } from '../common/Icon';
import { TOOLS } from './drawings/DrawSheet';
import { chartCtl } from './chartCtl';

export interface MenuAt {
  /** screen position */
  x: number;
  y: number;
  /** price / time under the cursor (null outside the main pane) */
  price: number | null;
  time: number | null;
  /** the drawing that was right-clicked */
  drawingId: string | null;
}

function Item({ icon, children, hint, onClick, danger }: { icon: string; children: ReactNode; hint?: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      role="menuitem"
      className={`flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-panel2 focus:bg-panel2 focus:outline-none ${danger ? 'text-down' : ''}`}
      onClick={onClick}
    >
      <Icon name={icon} size={16} className={danger ? '' : 'text-muted'} />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <kbd className="font-mono text-[11px] text-muted">{hint}</kbd>}
    </button>
  );
}

const Sep = () => <div className="my-1 h-px bg-line" />;

/** Right-click menu on the chart (computer): alert / line / trade at the clicked price, view actions, and the clicked drawing's actions. */
export function ChartMenu({ at, onClose }: { at: MenuAt; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  const d = useDrawings((s) => (at.drawingId ? s.drawings.find((x) => x.id === at.drawingId) : undefined));
  const hidden = useDrawings((s) => s.hidden);

  // keep the menu on screen
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.min(at.x, window.innerWidth - r.width - 8), top: Math.min(at.y, window.innerHeight - r.height - 8) });
  }, [at]);

  useEffect(() => {
    const away = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', away, { passive: true });
    window.addEventListener('resize', onClose);
    window.addEventListener('keydown', key);
    ref.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', away);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);

  const run = (f: () => void) => () => {
    onClose();
    f();
  };
  const symbol = useChart.getState().symbol;
  const st = useDrawings.getState();
  const p = at.price;
  const label = d ? (TOOLS.find((t) => t.type === d.type)?.label ?? 'เส้น') : '';

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="เมนูกราฟ"
      className="fixed z-[60] w-[260px] rounded-xl bg-panel p-1.5 shadow-2xl ring-1 ring-line"
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
    >
      {d && (
        <>
          <p className="truncate px-2.5 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-muted">{label}</p>
          <Item
            icon="eyeOff"
            onClick={run(() => {
              st.update(d.id, { off: true });
              st.select(null);
            })}
          >
            ซ่อนเส้นนี้
          </Item>
          {(d.type === 'hline' || d.type === 'trend' || d.type === 'ray') && (
            <Item icon="bell" onClick={run(() => useUi.getState().open('alerts', { createFromDrawing: d.id }))}>
              {d.type === 'hline' ? 'ตั้งเตือนที่เส้นนี้' : 'เตือนเมื่อราคาตัดเส้นนี้'}
            </Item>
          )}
          <Item icon="lock" onClick={run(() => st.update(d.id, { locked: !d.locked }))}>
            {d.locked ? 'ปลดล็อก' : 'ล็อกไม่ให้ขยับ'}
          </Item>
          <Item
            icon="trash"
            hint="Del"
            danger
            onClick={run(() => {
              const linked = useAlerts.getState().alerts.find((a) => a.drawingId === d.id && !a.deletedAt);
              if (linked) useAlerts.getState().remove(linked.id);
              st.remove(d.id);
            })}
          >
            ลบเส้นนี้
          </Item>
          <Sep />
        </>
      )}
      {p != null && (
        <>
          <Item icon="bell" hint="Alt+A" onClick={run(() => useUi.getState().open('alerts', { createPrice: p }))}>
            ตั้งเตือนที่ <b className="num">{fmtPrice(p)}</b>
          </Item>
          <Item
            icon="hline"
            onClick={run(() => {
              st.setTool('hline');
              if (hidden) st.setHidden(false);
              st.addPoint(symbol, { time: at.time ?? Math.floor(Date.now() / 1000), price: p });
            })}
          >
            เส้นแนวนอนที่ <b className="num">{fmtPrice(p)}</b>
          </Item>
          <Item
            icon="wallet"
            onClick={run(() => useUi.getState().open('portfolio', { form: { mode: 'trade', initial: { symbol, type: 'buy', price: p } } }))}
          >
            บันทึกซื้อที่ <b className="num">{fmtPrice(p)}</b>
          </Item>
          <Sep />
        </>
      )}
      <Item icon="refresh" hint="." onClick={run(() => chartCtl.fitAll())}>
        พอดีจอ
      </Item>
      <Item
        icon={hidden ? 'eye' : 'eyeOff'}
        onClick={run(() => {
          st.setHidden(!hidden);
          toast(hidden ? 'แสดงเส้นทั้งหมดแล้ว' : 'ซ่อนเส้นทั้งหมดแล้ว', 'info', 1500);
        })}
      >
        {hidden ? 'แสดงเส้นทั้งหมด' : 'ซ่อนเส้นทั้งหมด'}
      </Item>
      <Item icon="download" hint="Ctrl+Alt+S" onClick={run(() => chartCtl.snapshot())}>
        บันทึกภาพกราฟ
      </Item>
    </div>,
    document.body,
  );
}
