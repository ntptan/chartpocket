import { useMemo, useRef, useState } from 'react';
import { useWatchlist } from '../../store/watchlistStore';
import { useUi } from '../../store/uiStore';
import { useChart } from '../../store/chartStore';
import { usePortfolio } from '../../store/portfolioStore';
import { useSettings } from '../../store/settingsStore';
import { computePortfolio } from '../../lib/portfolio';
import { fmtPct, fmtPrice, vibrate } from '../../lib/format';
import { isUS, shortName } from '../../lib/data/symbols';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';

const ROW = 56;

function Row({ id, held, dragHandle, onRemove }: { id: string; held?: boolean; dragHandle?: React.ReactNode; onRemove?: () => void }) {
  const q = useUi((s) => s.quotes[id]);
  const ch = q && q.ref ? ((q.price - q.ref) / q.ref) * 100 : null;
  const close = useUi((s) => s.close);
  return (
    <div className="flex items-center border-b border-line bg-panel" style={{ height: ROW }}>
      {dragHandle}
      <button
        className="flex h-full min-w-0 flex-1 items-center gap-2 px-1 text-left"
        onClick={() => {
          useChart.getState().setSymbol(id);
          close();
        }}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">
            {shortName(id)}
            {held && <span className="ml-1 rounded bg-purple-500/15 px-1 text-[10px] text-purple-400">HELD</span>}
          </span>
          <span className="block text-[11px] text-muted">{isUS(id) ? 'US stock' : 'Crypto'}</span>
        </span>
        <span className="num text-right">
          <span className="block font-medium">{fmtPrice(q?.price)}</span>
          <span className={`block text-xs ${ch == null ? 'text-muted' : ch >= 0 ? 'text-up' : 'text-down'}`}>{fmtPct(ch)}</span>
        </span>
      </button>
      {onRemove && (
        <button className="tap flex items-center justify-center text-muted" onClick={onRemove} aria-label={`Remove ${shortName(id)}`}>
          <Icon name="x" size={18} />
        </button>
      )}
    </div>
  );
}

export function WatchlistSheet() {
  const close = useUi((s) => s.close);
  const open = useUi((s) => s.open);
  const symbols = useWatchlist((s) => s.symbols);
  const trades = usePortfolio((s) => s.trades);
  const showHeld = useSettings((s) => s.holdingsInWatchlist);
  const held = useMemo(
    () =>
      Object.values(computePortfolio(trades).holdings)
        .filter((h) => h.qty > 0)
        .map((h) => h.symbol),
    [trades],
  );
  const extra = showHeld ? held.filter((h) => !symbols.includes(h)) : [];

  // drag to reorder (pointer events on the grip)
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  const startY = useRef(0);
  const target = drag ? Math.max(0, Math.min(symbols.length - 1, drag.from + Math.round(drag.dy / ROW))) : -1;

  return (
    <BottomSheet
      title="Watchlist"
      onClose={close}
      tall
      right={
        <button className="tap flex items-center justify-center text-accent" onClick={() => open('search')} aria-label="Add symbol">
          <Icon name="plus" />
        </button>
      }
    >
      {symbols.length === 0 && <p className="py-8 text-center text-sm text-muted">Your watchlist is empty. Tap + to add symbols.</p>}
      <div className="relative">
        {symbols.map((id, i) => {
          let offset = 0;
          if (drag) {
            if (i === drag.from) offset = drag.dy;
            else if (drag.from < target && i > drag.from && i <= target) offset = -ROW;
            else if (drag.from > target && i < drag.from && i >= target) offset = ROW;
          }
          return (
            <div
              key={id}
              style={{ transform: `translateY(${offset}px)`, transition: drag && i === drag.from ? 'none' : 'transform .15s' }}
              className={drag?.from === i ? 'relative z-10 shadow-xl' : ''}
            >
              <Row
                id={id}
                held={held.includes(id)}
                onRemove={() => useWatchlist.getState().remove(id)}
                dragHandle={
                  <span
                    className="tap flex touch-none items-center justify-center text-muted"
                    aria-label="Drag to reorder"
                    onPointerDown={(e) => {
                      (e.target as Element).setPointerCapture(e.pointerId);
                      startY.current = e.clientY;
                      setDrag({ from: i, dy: 0 });
                      vibrate(10);
                    }}
                    onPointerMove={(e) => drag && setDrag({ ...drag, dy: e.clientY - startY.current })}
                    onPointerUp={() => {
                      if (drag && target !== drag.from) useWatchlist.getState().move(drag.from, target);
                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)}
                  >
                    <Icon name="grip" />
                  </span>
                }
              />
            </div>
          );
        })}
      </div>
      {extra.length > 0 && (
        <>
          <h3 className="label mt-4">Holdings</h3>
          {extra.map((id) => (
            <Row key={id} id={id} held dragHandle={<span className="w-11" />} />
          ))}
        </>
      )}
    </BottomSheet>
  );
}
