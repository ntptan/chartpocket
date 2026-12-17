import { useMemo, useRef, useState } from 'react';
import { useWatchlist } from '../../store/watchlistStore';
import { useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { usePortfolioView } from '../../lib/hooks/usePortfolioView';
import { useSparkline } from '../../lib/hooks/useSparkline';
import { fmtPct, fmtPrice, vibrate } from '../../lib/format';
import { marketLabel, shortName } from '../../lib/data/symbols';
import { Sparkline } from '../common/Sparkline';

function Row({ id, active }: { id: string; active: boolean }) {
  const q = useUi((s) => s.quotes[id]);
  const spark = useSparkline(id);
  const ch = q && q.ref ? ((q.price - q.ref) / q.ref) * 100 : null;
  return (
    <button
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${active ? 'bg-accent/12 ring-1 ring-accent/40' : 'hover:bg-panel2'}`}
      onClick={() => useUi.getState().showChart(id)}
      aria-current={active ? 'true' : undefined}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold">{shortName(id)}</span>
        <span className="block truncate text-[11px] text-muted">{marketLabel(id)}</span>
      </span>
      <span className="w-[64px] shrink-0 opacity-90">
        <Sparkline data={spark} last={q?.price} />
      </span>
      <span className="num w-[84px] shrink-0 text-right">
        <span className="block text-[13px] font-semibold">{fmtPrice(q?.price)}</span>
        <span className={`text-[11px] font-medium ${ch == null ? 'text-muted' : ch >= 0 ? 'text-up' : 'text-down'}`}>{fmtPct(ch)}</span>
      </span>
    </button>
  );
}

/** Computer layout: the watchlist (right panel of the chart page); click a row to chart it. */
export function WatchList() {
  const symbols = useWatchlist((s) => s.symbols);
  const current = useChart((s) => s.symbol);
  const { rows } = usePortfolioView();
  const held = useMemo(() => rows.map((r) => r.symbol).filter((s) => !symbols.includes(s)), [rows, symbols]);
  // press and hold a row (350 ms), then drag it to a new place
  const [drag, setDrag] = useState<{ from: number; dy: number; h: number } | null>(null);
  const press = useRef<{ i: number; y: number; timer: number } | null>(null);
  const eatClick = useRef(false);
  const target = drag ? Math.max(0, Math.min(symbols.length - 1, drag.from + Math.round(drag.dy / drag.h))) : -1;
  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  const handlers = (i: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const el = e.currentTarget;
      const pid = e.pointerId;
      const y = e.clientY;
      endPress();
      press.current = {
        i,
        y,
        timer: window.setTimeout(() => {
          el.setPointerCapture(pid);
          // row pitch = distance to the next row (includes any gap)
          const next = el.nextElementSibling as HTMLElement | null;
          setDrag({ from: i, dy: 0, h: next ? next.offsetTop - el.offsetTop : el.offsetHeight });
          vibrate(10);
        }, 350),
      };
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (drag) return setDrag({ ...drag, dy: e.clientY - (press.current?.y ?? e.clientY) });
      // moved before the hold finished: a scroll / normal move, not a reorder
      if (press.current && Math.abs(e.clientY - press.current.y) > 6) endPress();
    },
    onPointerUp: () => {
      if (drag) {
        eatClick.current = true;
        if (target !== drag.from) useWatchlist.getState().move(drag.from, target);
        setDrag(null);
      }
      endPress();
    },
    onPointerCancel: () => {
      setDrag(null);
      endPress();
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!eatClick.current) return;
      eatClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
    onContextMenu: (e: React.MouseEvent) => (press.current || drag) && e.preventDefault(),
  });
  return symbols.length === 0 && held.length === 0 ? (
    <p className="px-3 py-8 text-center text-sm text-muted">
      ยังไม่มีรายการติดตาม
      <br />
      กด ☆ ข้างชื่อหุ้นบนกราฟเพื่อเพิ่ม
    </p>
  ) : (
    <>
      {symbols.map((id, i) => {
        let offset = 0;
        if (drag) {
          if (i === drag.from) offset = drag.dy;
          else if (drag.from < target && i > drag.from && i <= target) offset = -drag.h;
          else if (drag.from > target && i < drag.from && i >= target) offset = drag.h;
        }
        return (
          <div
            key={id}
            {...handlers(i)}
            title="กดค้างแล้วลากเพื่อเรียง"
            style={{ transform: offset ? `translateY(${offset}px)` : undefined, transition: drag && i === drag.from ? 'none' : 'transform .15s' }}
            className={`select-none ${drag ? 'touch-none' : ''} ${drag?.from === i ? 'relative z-10 cursor-grabbing rounded-lg bg-panel shadow-xl ring-1 ring-accent/50' : ''}`}
          >
            <Row id={id} active={id === current} />
          </div>
        );
      })}
      {held.length > 0 && (
        <>
          <p className="px-2.5 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-muted">ในพอร์ต</p>
          {held.map((id) => (
            <Row key={id} id={id} active={id === current} />
          ))}
        </>
      )}
    </>
  );
}
