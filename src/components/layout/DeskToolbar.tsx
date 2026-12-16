import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TIMEFRAMES } from '../../types';
import { useChart } from '../../store/chartStore';
import { useSettings } from '../../store/settingsStore';
import { useDrawings } from '../../store/drawingStore';
import { useUi } from '../../store/uiStore';
import { useWatchlist } from '../../store/watchlistStore';
import { useReplay } from '../../store/replayStore';
import { useHover, useLast } from '../chart/ChartView';
import { chartCtl } from '../chart/chartCtl';
import { tfLabel } from '../chart/ChartLegend';
import { CHART_TYPES } from '../indicators/IndicatorsSheet';
import { ReplayControls } from './Header';
import { fmtPct, fmtPrice } from '../../lib/format';
import { isUS, shortName } from '../../lib/data/symbols';
import { SessionBadge } from '../markets/MarketsPage';
import { Icon } from '../common/Icon';

const Div = () => <span className="mx-1 h-6 w-px shrink-0 bg-line" />;

function TBtn({ icon, label, title, onClick, count = 0, on }: { icon: string; label?: string; title: string; onClick: () => void; count?: number; on?: boolean }) {
  return (
    <button
      className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium hover:bg-panel2 ${on ? 'text-accent-ink' : 'text-fg'}`}
      onClick={onClick}
      title={title}
      aria-label={title}
    >
      <Icon name={icon} size={17} />
      {label && <span className="hidden xl:inline">{label}</span>}
      {count > 0 && <span className="num min-w-5 rounded-full bg-accent px-1.5 text-center text-[11px] leading-5 font-semibold text-on-accent">{count}</span>}
    </button>
  );
}

/** A button that opens a small menu under it. */
function Dropdown({ button, children, label }: { button: ReactNode; children: (close: () => void) => ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        className="flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] font-medium hover:bg-panel2"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        aria-label={label}
      >
        {button}
        <Icon name="chevron" size={14} className="text-muted" />
      </button>
      {open && (
        <div role="menu" className="absolute top-full left-0 z-50 mt-1 min-w-[180px] rounded-xl bg-panel p-1.5 shadow-2xl ring-1 ring-line">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function useFullscreen() {
  const [on, setOn] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const f = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  return on;
}

export const toggleFullscreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
};

/** Computer chart page: everything in one row above the chart — symbol, price, timeframes, chart type, tools, view actions. */
export function DeskToolbar() {
  const symbol = useChart((s) => s.symbol);
  const tf = useChart((s) => s.tf);
  const chartType = useChart((s) => s.chartType);
  const nInd = useChart((s) => s.indicators.length);
  const nCmp = useChart((s) => s.compare.length);
  const layout = useSettings((s) => s.deskLayout);
  const price = useLast((s) => s.price);
  const ref = useLast((s) => s.ref);
  const hoverPrice = useHover((s) => s.price);
  const watched = useWatchlist((s) => s.symbols.includes(symbol));
  const replay = useReplay((s) => s.mode);
  const full = useFullscreen();
  const open = useUi((s) => s.open);
  const ch = price != null && ref ? ((price - ref) / ref) * 100 : null;
  const up = (ch ?? 0) >= 0;
  const type = CHART_TYPES.find((t) => t[0] === chartType) ?? CHART_TYPES[0];

  return (
    <header className="hidden h-[52px] shrink-0 items-center gap-0.5 border-b border-line bg-panel px-2 lg:flex">
      <button className="flex h-10 min-w-0 shrink-0 items-center gap-2 rounded-lg px-2.5 hover:bg-panel2" onClick={() => open('search')} title="เปลี่ยนหุ้น ( / )" aria-label="เปลี่ยนหุ้น">
        <Icon name="search" size={16} className="text-muted" />
        <span className="text-[16px] font-bold">{shortName(symbol)}</span>
      </button>
      <button
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-panel2 ${watched ? 'text-accent' : 'text-muted'}`}
        onClick={() => (watched ? useWatchlist.getState().remove(symbol) : useWatchlist.getState().add(symbol))}
        title={watched ? 'เอาออกจากรายการติดตาม' : 'เพิ่มในรายการติดตาม'}
        aria-label={watched ? 'เอาออกจากรายการติดตาม' : 'เพิ่มในรายการติดตาม'}
      >
        <Icon name="star" size={18} className={watched ? 'fill-current' : ''} />
      </button>
      <div className="num mr-1 hidden shrink-0 flex-col items-end leading-tight xl:flex">
        <span className="text-[14px] font-bold">{fmtPrice(price)}</span>
        <span className={`text-[11px] font-medium ${up ? 'text-up' : 'text-down'}`}>{fmtPct(ch)}</span>
      </div>
      <Div />

      {replay === 'off' ? (
        <>
          <div className="flex shrink-0 items-center" role="group" aria-label="timeframe">
            {TIMEFRAMES.map((t, i) => (
              <button
                key={t}
                onClick={() => useChart.getState().setTf(t)}
                aria-pressed={tf === t}
                aria-label={t === '1M' ? '1 เดือน' : undefined}
                title={`${t === '1M' ? '1 เดือน' : tfLabel(t)} (${i + 1})`}
                className={`num h-8 min-w-9 rounded-md px-1.5 text-[13px] font-semibold ${tf === t ? 'bg-accent/15 text-accent-ink' : 'text-muted hover:bg-panel2 hover:text-fg'}`}
              >
                {tfLabel(t)}
              </button>
            ))}
          </div>
          <Div />
          <Dropdown label="รูปแบบกราฟ" button={<Icon name={type[2]} size={18} />}>
            {(close) =>
              CHART_TYPES.map(([k, label, icon]) => (
                <button
                  key={k}
                  role="menuitemradio"
                  aria-checked={chartType === k}
                  className={`flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-panel2 ${chartType === k ? 'text-accent-ink' : ''}`}
                  onClick={() => {
                    useChart.getState().setChartType(k);
                    close();
                  }}
                >
                  <Icon name={icon} size={16} /> {label}
                </button>
              ))
            }
          </Dropdown>
          <TBtn icon="fx" label="อินดิเคเตอร์" title="อินดิเคเตอร์" count={nInd} onClick={() => open('indicators')} />
          <Dropdown label="จำนวนกราฟ" button={<Icon name={layout === 1 ? 'layout1' : layout === 2 ? 'layout2' : 'layout4'} size={18} />}>
            {(close) =>
              ([
                [1, 'กราฟเดียว', 'layout1'],
                [2, '2 กราฟ (ซ้าย–ขวา)', 'layout2'],
                [4, '4 กราฟ', 'layout4'],
              ] as const).map(([n, label, icon]) => (
                <button
                  key={n}
                  role="menuitemradio"
                  aria-checked={layout === n}
                  className={`flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] hover:bg-panel2 ${layout === n ? 'text-accent-ink' : ''}`}
                  onClick={() => {
                    useSettings.getState().set({ deskLayout: n });
                    close();
                  }}
                >
                  <Icon name={icon} size={18} /> {label}
                </button>
              ))
            }
          </Dropdown>
          <TBtn icon="compare" title="เปรียบเทียบกับหุ้นอื่น (%)" count={nCmp} onClick={() => open('search', { compare: true })} />
          <Div />
          <TBtn icon="bell" label="ตั้งเตือน" title="ตั้งเตือน (Alt+A)" onClick={() => open('alerts', { createPrice: hoverPrice ?? price ?? undefined })} />
          <TBtn icon="replay" label="ย้อนดู" title="ย้อนดู (Replay)" onClick={() => useReplay.getState().pick()} />
          <TBtn icon="wallet" label="บันทึกซื้อขาย" title="บันทึกซื้อขาย" onClick={() => open('portfolio', { form: { mode: 'trade', initial: { symbol, type: 'buy' } } })} />
        </>
      ) : replay === 'pick' ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 px-2 text-[13px]">
          <Icon name="replay" size={18} className="shrink-0 text-accent-ink" />
          <span className="min-w-0 flex-1 truncate">คลิกแท่งที่จะเริ่มย้อนดู — แท่งหลังจากนั้นจะถูกซ่อน</span>
          <button className="flex h-8 shrink-0 items-center rounded-lg bg-panel2 px-3 text-xs font-semibold" onClick={() => useReplay.getState().cancelPick()}>
            ยกเลิก
          </button>
        </div>
      ) : (
        <div className="flex max-w-[520px] min-w-0 flex-1 px-2">
          <ReplayControls />
        </div>
      )}

      <div className="ml-auto flex shrink-0 items-center">
        <span className="mr-2 hidden text-[11px] text-muted 2xl:inline">{isUS(symbol) ? <SessionBadge /> : 'คริปโต · เปิด 24 ชม.'}</span>
        <TBtn icon="undo" title="ย้อนกลับ (Ctrl+Z)" onClick={() => useDrawings.getState().undo(symbol)} />
        <TBtn icon="redo" title="ทำซ้ำ (Ctrl+Y)" onClick={() => useDrawings.getState().redo(symbol)} />
        <TBtn icon="camera" title="บันทึกภาพกราฟ (Ctrl+Alt+S)" onClick={() => chartCtl.snapshot()} />
        <TBtn icon={full ? 'shrink' : 'expand'} title={full ? 'ออกจากเต็มจอ (Shift+F)' : 'เต็มจอ (Shift+F)'} onClick={toggleFullscreen} />
      </div>
    </header>
  );
}
