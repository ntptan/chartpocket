import { useMemo } from 'react';
import { useWatchlist } from '../../store/watchlistStore';
import { useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { useSettings } from '../../store/settingsStore';
import { usePortfolioView } from '../../lib/hooks/usePortfolioView';
import { useSparkline } from '../../lib/hooks/useSparkline';
import { fmtPct, fmtPrice } from '../../lib/format';
import { isUS, shortName } from '../../lib/data/symbols';
import { Sparkline } from '../common/Sparkline';
import { Icon } from '../common/Icon';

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
        <span className="block truncate text-[11px] text-muted">{isUS(id) ? 'หุ้น US' : 'คริปโต'}</span>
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

/** Computer layout: the watchlist in a column right of the chart; click a row to chart it. */
export function WatchPanel() {
  const symbols = useWatchlist((s) => s.symbols);
  const current = useChart((s) => s.symbol);
  const open = useSettings((s) => s.deskWatch);
  const { rows } = usePortfolioView();
  const held = useMemo(() => rows.map((r) => r.symbol).filter((s) => !symbols.includes(s)), [rows, symbols]);
  const set = useSettings.getState().set;

  if (!open)
    return (
      <div className="hidden w-11 shrink-0 flex-col items-center border-l border-line bg-panel pt-2 lg:flex">
        <button
          className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:bg-panel2 hover:text-fg"
          onClick={() => set({ deskWatch: true })}
          aria-label="แสดงรายการติดตาม"
          title="แสดงรายการติดตาม"
        >
          <Icon name="market" size={19} />
        </button>
      </div>
    );

  return (
    <aside className="hidden w-[300px] shrink-0 flex-col border-l border-line bg-panel lg:flex">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-4">
        <h2 className="flex-1 text-[14px] font-semibold">
          รายการติดตาม <span className="font-normal text-muted">{symbols.length || ''}</span>
        </h2>
        <button
          className="flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-panel2 hover:text-fg"
          onClick={() => useUi.getState().open('search')}
          aria-label="เพิ่มหุ้น"
          title="ค้นหา / เพิ่มหุ้น ( / )"
        >
          <Icon name="plus" size={18} />
        </button>
        <button
          className="flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-panel2 hover:text-fg"
          onClick={() => set({ deskWatch: false })}
          aria-label="ยุบรายการติดตาม"
          title="ยุบ"
        >
          <Icon name="next" size={18} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {symbols.length === 0 && held.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted">
            ยังไม่มีรายการติดตาม
            <br />
            กด ☆ ข้างชื่อหุ้นบนกราฟเพื่อเพิ่ม
          </p>
        ) : (
          <>
            {symbols.map((id) => (
              <Row key={id} id={id} active={id === current} />
            ))}
            {held.length > 0 && (
              <>
                <p className="px-2.5 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-muted">ในพอร์ต</p>
                {held.map((id) => (
                  <Row key={id} id={id} active={id === current} />
                ))}
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
