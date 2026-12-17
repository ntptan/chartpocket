import { useEffect, useMemo, useRef, useState } from 'react';
import { useWatchlist } from '../../store/watchlistStore';
import { useUi } from '../../store/uiStore';
import { useSettings } from '../../store/settingsStore';
import { fmtPct, fmtPrice, fmtQty, vibrate } from '../../lib/format';
import { isSET, isStock, isUS, marketLabel, shortName } from '../../lib/data/symbols';
import { providerFor } from '../../lib/data/providers';
import { marketSession, openCountdownTh, SESSION_LABEL, SET_LABEL, setHoliday, setSession, type MarketSession } from '../../lib/data/marketClock';
import { useSparkline } from '../../lib/hooks/useSparkline';
import { useMoney, usePortfolioView } from '../../lib/hooks/usePortfolioView';
import { Page, HeadBtn, SectionHead } from '../layout/Page';
import { Tabs } from '../layout/BottomSheet';
import { Sparkline } from '../common/Sparkline';
import { Icon } from '../common/Icon';

type Filter = 'all' | 'held' | 'us' | 'th' | 'crypto';
const ROW = 64;

export function useSessionNow(): MarketSession {
  const [s, setS] = useState(marketSession());
  useEffect(() => {
    const iv = setInterval(() => setS(marketSession()), 30_000);
    return () => clearInterval(iv);
  }, []);
  return s;
}

const SESSION_DOT: Record<MarketSession, string> = { open: 'bg-up', pre: 'bg-accent', post: 'bg-accent', closed: 'bg-muted' };

/** Session of the symbol's market: US / Thai stocks, or "open 24h" for crypto. */
export function MarketBadge({ symbol }: { symbol: string }) {
  if (isUS(symbol)) return <SessionBadge />;
  if (isSET(symbol)) return <SetBadge symbol={symbol} />;
  return <>คริปโต · เปิด 24 ชม.</>;
}

function SetBadge({ symbol }: { symbol: string }) {
  const [s, setS] = useState(setSession());
  const [holiday, setHol] = useState(false);
  useEffect(() => {
    let off = false;
    // a weekday with no trade today after 10:15 = holiday (checked from the last trade's time)
    const check = () => {
      setS(setSession());
      const now = Date.now();
      if (new Date(now + 7 * 3600_000).getUTCDay() % 6 === 0) return setHol(false);
      providerFor(symbol)
        .getQuotes([symbol])
        .then((q) => !off && setHol(setHoliday(q[0]?.time, now)))
        .catch(() => undefined);
    };
    check();
    const iv = setInterval(check, 5 * 60_000);
    return () => {
      off = true;
      clearInterval(iv);
    };
  }, [symbol]);
  const open = s === 'open' && !holiday;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${open ? 'bg-up' : 'bg-muted'}`} />
      {holiday ? 'ตลาดหุ้นไทยปิด · วันหยุด' : SET_LABEL[s]}
      {!open && !holiday && <span className="text-muted">· 10:00–16:30 น.</span>}
    </span>
  );
}

export function SessionBadge() {
  const s = useSessionNow();
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${SESSION_DOT[s]}`} />
      {SESSION_LABEL[s]}
      {s !== 'open' && <span className="text-muted">· {openCountdownTh()}</span>}
    </span>
  );
}

function QuoteRow({ id, sub, onRemove, grip }: { id: string; sub?: string; onRemove?: () => void; grip?: React.ReactNode }) {
  const q = useUi((s) => s.quotes[id]);
  const spark = useSparkline(id);
  const ch = q && q.ref ? ((q.price - q.ref) / q.ref) * 100 : null;
  return (
    <div className="flex items-center gap-1 border-b border-line" style={{ height: ROW }}>
      {grip}
      <button className="flex h-full min-w-0 flex-1 items-center gap-3 text-left" onClick={() => useUi.getState().showChart(id)}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-semibold">{shortName(id)}</span>
          <span className="block truncate text-xs text-muted">{sub ?? marketLabel(id)}</span>
        </span>
        <Sparkline data={spark} last={q?.price} />
        <span className="num w-[92px] shrink-0 text-right">
          <span className="block font-semibold">{fmtPrice(q?.price)}</span>
          <span className={`mt-0.5 inline-block text-xs font-medium ${ch == null ? 'text-muted' : ch >= 0 ? 'pill-up' : 'pill-down'}`}>{fmtPct(ch)}</span>
        </span>
      </button>
      {onRemove && (
        <button className="tap flex items-center justify-center text-down" onClick={onRemove} aria-label={`เอา ${shortName(id)} ออก`}>
          <Icon name="minus" size={20} />
        </button>
      )}
    </div>
  );
}

/** Watchlist in edit mode: drag the grip to reorder, − to remove. */
function EditList({ symbols }: { symbols: string[] }) {
  const all = useWatchlist((s) => s.symbols);
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  const startY = useRef(0);
  const target = drag ? Math.max(0, Math.min(symbols.length - 1, drag.from + Math.round(drag.dy / ROW))) : -1;
  return (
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
            className={`bg-bg ${drag?.from === i ? 'relative z-10 shadow-xl' : ''}`}
          >
            <QuoteRow
              id={id}
              onRemove={() => useWatchlist.getState().remove(id)}
              grip={
                <span
                  className="tap flex touch-none items-center justify-center text-muted"
                  aria-label="ลากเพื่อเรียง"
                  onPointerDown={(e) => {
                    (e.target as Element).setPointerCapture(e.pointerId);
                    startY.current = e.clientY;
                    setDrag({ from: i, dy: 0 });
                    vibrate(10);
                  }}
                  onPointerMove={(e) => drag && setDrag({ ...drag, dy: e.clientY - startY.current })}
                  onPointerUp={() => {
                    if (drag && target !== drag.from) useWatchlist.getState().move(all.indexOf(symbols[drag.from]), all.indexOf(symbols[target]));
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
  );
}

export function MarketsPage() {
  const symbols = useWatchlist((s) => s.symbols);
  const showHeld = useSettings((s) => s.holdingsInWatchlist);
  const { rows } = usePortfolioView();
  const money = useMoney();
  const open = useUi((s) => s.open);
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState(false);

  const held = useMemo(() => rows.map((r) => r.symbol), [rows]);
  // in "ทั้งหมด" a held symbol shows once, under ที่ถืออยู่ (edit mode still lists the whole watchlist)
  const skipHeld = filter === 'all' && showHeld && !editing;
  const us = symbols.filter((s) => isUS(s) && !(skipHeld && held.includes(s)));
  const th = symbols.filter((s) => isSET(s) && !(skipHeld && held.includes(s)));
  const crypto = symbols.filter((s) => !isStock(s) && !(skipHeld && held.includes(s)));
  const heldSub = (id: string) => {
    const r = rows.find((x) => x.symbol === id);
    return r ? `ถือ ${fmtQty(r.h.qty)} · ${money(r.value)}` : undefined;
  };

  const section = (title: string, list: string[], editable: boolean) =>
    list.length > 0 && (
      <div>
        <SectionHead
          right={
            editable &&
            filter !== 'held' && (
              <button className="min-h-9 px-1 text-sm font-medium text-accent-ink" onClick={() => setEditing(!editing)}>
                {editing ? 'เสร็จ' : 'แก้ไข'}
              </button>
            )
          }
        >
          {editable ? `ติดตาม · ${title}` : title} <span className="font-normal text-muted">{list.length || ''}</span>
        </SectionHead>
        {editing && editable ? <EditList symbols={list} /> : list.map((id) => <QuoteRow key={id} id={id} sub={heldSub(id)} />)}
      </div>
    );

  return (
    <Page
      title="ตลาด"
      sub={<SessionBadge />}
      right={
        <HeadBtn onClick={() => open('search')} label="ค้นหา / เพิ่มหุ้น" primary>
          <Icon name="search" size={20} />
        </HeadBtn>
      }
    >
      <div className="mt-1">
        <Tabs
          value={filter}
          onChange={(f) => {
            setFilter(f);
            setEditing(false);
          }}
          items={[
            ['all', 'ทั้งหมด'],
            ['held', `ที่ถืออยู่ ${held.length || ''}`],
            ['us', 'หุ้น US'],
            ...(symbols.some(isSET) || filter === 'th' ? ([['th', 'หุ้นไทย']] as [Filter, string][]) : []),
            ['crypto', 'คริปโต'],
          ]}
        />
      </div>
      {/* computer: sections side by side */}
      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-10 xl:grid-cols-3">
        {(filter === 'all' || filter === 'held') && showHeld && section('ที่ถืออยู่', held, false)}
        {(filter === 'all' || filter === 'us') && section('หุ้น US', us, true)}
        {(filter === 'all' || filter === 'th') && section('หุ้นไทย', th, true)}
        {(filter === 'all' || filter === 'crypto') && section('คริปโต', crypto, true)}
      </div>
      {filter === 'all' && !editing && symbols.length > 0 && !us.length && !th.length && !crypto.length && (
        <button className="mt-4 flex min-h-12 w-full items-center justify-center rounded-2xl border border-dashed border-line text-sm text-muted" onClick={() => setEditing(true)}>
          แก้ไขรายการติดตาม ({symbols.length})
        </button>
      )}
      {((filter === 'us' && !us.length) || (filter === 'th' && !th.length) || (filter === 'crypto' && !crypto.length) || (filter === 'held' && !held.length) || (filter === 'all' && !symbols.length && !held.length)) && (
        <div className="py-10 text-center">
          <p className="text-sm text-muted">{filter === 'held' ? 'ยังไม่มีหุ้นในพอร์ต' : 'ยังไม่มีรายการ'}</p>
          <button className="btn-primary mt-3" onClick={() => (filter === 'held' ? open('portfolio', { form: { mode: 'opening' } }) : open('search'))}>
            <Icon name="plus" size={18} /> {filter === 'held' ? 'เพิ่มหุ้นที่ถืออยู่' : 'ค้นหาแล้วกด ☆ เพื่อเพิ่ม'}
          </button>
        </div>
      )}
    </Page>
  );
}
