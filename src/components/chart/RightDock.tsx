import { useMemo, type ReactNode } from 'react';
import { useChart, INDICATOR_DEFAULTS } from '../../store/chartStore';
import { useSettings, type SettingsState } from '../../store/settingsStore';
import { useUi } from '../../store/uiStore';
import { useAlerts } from '../../store/alertStore';
import { useDrawings } from '../../store/drawingStore';
import { useWatchlist } from '../../store/watchlistStore';
import { usePortfolioView, useMoney } from '../../lib/hooks/usePortfolioView';
import { fmtPct, fmtPrice, fmtQty, pnlClass } from '../../lib/format';
import { isCrypto, shortName } from '../../lib/data/symbols';
import { Icon } from '../common/Icon';
import { WatchList } from '../markets/WatchPanel';
import { MarketBadge } from '../markets/MarketBadge';
import { describe as describeAlert } from '../alerts/AlertsSheet';
import { describe as describeDrawing, toolOf } from './drawings/DrawSheet';
import { indicatorName } from './ChartLegend';
import { useLast } from './chartState';
import { MoodWindow } from './MoodWindow';
import { tfLabel } from './ChartLegend';

type Panel = NonNullable<SettingsState['deskPanel']>;

const iconBtn = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-panel2 hover:text-fg';

function Head({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-4">
      <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold">{title}</h2>
      {children}
    </div>
  );
}

/* ───────── symbol details + my position ───────── */
function Stat({ k, v, cls = '' }: { k: string; v: ReactNode; cls?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 py-1.5 text-[13px]">
      <span className="text-muted">{k}</span>
      <span className={`num font-semibold ${cls}`}>{v}</span>
    </div>
  );
}

function InfoPanel() {
  const symbol = useChart((s) => s.symbol);
  const tf = useChart((s) => s.tf);
  const price = useLast((s) => s.price);
  const ref = useLast((s) => s.ref);
  const bar = useLast((s) => s.bar);
  const { rows } = usePortfolioView();
  const money = useMoney();
  const pos = rows.find((r) => r.symbol === symbol);
  const ch = price != null && ref ? price - ref : null;
  const pct = ch != null && ref ? (ch / ref) * 100 : null;
  const open = useUi.getState().open;
  const inRange = bar && bar.high > bar.low && price != null ? Math.min(1, Math.max(0, (price - bar.low) / (bar.high - bar.low))) : null;
  const trade = (type: 'buy' | 'sell') => open('portfolio', { form: { mode: 'trade', initial: { symbol, type, price: price ?? undefined } } });

  return (
    <div className="p-4">
      <p className="text-[20px] leading-tight font-bold">{shortName(symbol)}</p>
      <p className="mt-0.5 text-[12px] text-muted"><MarketBadge symbol={symbol} /></p>
      <p className="num mt-3 text-[28px] leading-none font-bold">{fmtPrice(price)}</p>
      <p className={`num mt-1 text-[13px] font-semibold ${pnlClass(ch)}`}>
        {ch == null ? '—' : `${ch >= 0 ? '+' : ''}${fmtPrice(ch)}`} ({fmtPct(pct)}) <span className="font-normal text-muted">{isCrypto(symbol) ? '24 ชม.' : 'วันนี้'}</span>
      </p>

      {bar && (
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-[11px] text-muted">
            <span>ช่วงแท่งล่าสุด ({tfLabel(tf)})</span>
          </div>
          <div className="relative h-1.5 rounded-full bg-panel2">
            {inRange != null && <span className="absolute -top-1 h-3.5 w-1 -translate-x-1/2 rounded-full bg-fg" style={{ left: `${inRange * 100}%` }} />}
          </div>
          <div className="num mt-1 flex justify-between text-[12px]">
            <span>{fmtPrice(bar.low)}</span>
            <span>{fmtPrice(bar.high)}</span>
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className="btn-primary min-h-10" onClick={() => trade('buy')}>
          ซื้อ
        </button>
        <button className="btn-ghost min-h-10" onClick={() => trade('sell')}>
          ขาย
        </button>
      </div>

      <h3 className="mt-5 mb-1 text-[12px] font-semibold tracking-wide text-muted">พอร์ตของฉัน</h3>
      {pos ? (
        <div className="divide-y divide-line rounded-xl bg-panel2/50 px-3">
          <Stat k="จำนวน" v={fmtQty(pos.h.qty)} />
          <Stat k="ทุนเฉลี่ย" v={fmtPrice(pos.h.avgCost)} />
          <Stat k="มูลค่า" v={money(pos.value)} />
          <Stat k="กำไร/ขาดทุน" v={`${money(pos.pnl, { signed: true })} (${fmtPct(pos.pct)})`} cls={pnlClass(pos.pnl)} />
          <Stat k="วันนี้" v={money(pos.today, { signed: true })} cls={pnlClass(pos.today)} />
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-line px-3 py-3 text-[13px] text-muted">ยังไม่ได้ถือตัวนี้ — กด "ซื้อ" เพื่อบันทึกรายการ</p>
      )}
      {pos && (
        <button className="mt-2 flex h-9 w-full items-center justify-center gap-1 rounded-lg text-[13px] text-accent-ink hover:bg-panel2" onClick={() => open('portfolio', { detail: symbol })}>
          ดูรายละเอียดในพอร์ต <Icon name="next" size={14} />
        </button>
      )}
    </div>
  );
}

/* ───────── this symbol's alerts ───────── */
function AlertsPanel() {
  const symbol = useChart((s) => s.symbol);
  const all = useAlerts((s) => s.alerts);
  const price = useLast((s) => s.price);
  const list = useMemo(() => all.filter((a) => a.symbol === symbol && !a.deletedAt), [all, symbol]);
  const st = useAlerts.getState();
  const open = useUi.getState().open;
  return (
    <div className="p-1.5">
      <button
        className="mb-1 flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line text-[13px] font-medium text-accent-ink hover:bg-panel2"
        onClick={() => open('alerts', { createPrice: price ?? undefined })}
      >
        <Icon name="plus" size={16} /> ตั้งเตือน {shortName(symbol)}
      </button>
      {list.length === 0 ? (
        <p className="px-3 py-6 text-center text-[13px] text-muted">ยังไม่มีการแจ้งเตือนของตัวนี้</p>
      ) : (
        list.map((a) => (
          <div key={a.id} className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 hover:bg-panel2 ${a.active ? '' : 'opacity-55'}`}>
            <button className="min-w-0 flex-1 text-left" onClick={() => open('alerts', { edit: a.id })} title="แก้ไข">
              <span className="block truncate text-[13px] font-medium">{describeAlert(a)}</span>
              <span className="block text-[11px] text-muted">
                {a.active ? (a.repeat === 'every' ? 'เตือนทุกครั้ง' : 'เตือนครั้งเดียว') : 'ปิดอยู่ / เตือนแล้ว'}
              </span>
            </button>
            <button
              className={`${iconBtn} ${a.active ? 'text-accent-ink' : ''}`}
              onClick={() => st.update(a.id, { active: !a.active })}
              aria-label={a.active ? 'ปิดการเตือน' : 'เปิดการเตือน'}
              title={a.active ? 'ปิดการเตือน' : 'เปิดการเตือน'}
            >
              <Icon name="bell" size={15} />
            </button>
            <button className={`${iconBtn} hover:text-down`} onClick={() => st.remove(a.id)} aria-label="ลบ" title="ลบ">
              <Icon name="trash" size={15} />
            </button>
          </div>
        ))
      )}
    </div>
  );
}

/* ───────── drawings + indicators on this chart ───────── */
function ObjectsPanel() {
  const symbol = useChart((s) => s.symbol);
  const indicators = useChart((s) => s.indicators);
  const all = useDrawings((s) => s.drawings);
  const selectedId = useDrawings((s) => s.selectedId);
  const hidden = useDrawings((s) => s.hidden);
  const drawings = useMemo(() => all.filter((d) => d.symbol === symbol && !d.deletedAt).reverse(), [all, symbol]);
  const st = useDrawings.getState();
  const ch = useChart.getState();
  return (
    <div className="p-1.5">
      <p className="px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-muted">เส้น ({drawings.length})</p>
      {drawings.length === 0 && <p className="px-2.5 pb-2 text-[12px] text-muted">ยังไม่มี — เลือกเครื่องมือทางซ้ายแล้วคลิกบนกราฟ</p>}
      {drawings.map((d) => (
        <div
          key={d.id}
          className={`group flex items-center gap-1 rounded-lg py-1 pr-1 pl-2 ${selectedId === d.id ? 'bg-accent/12 ring-1 ring-accent/40' : 'hover:bg-panel2'} ${hidden ? 'opacity-60' : ''}`}
        >
          <button
            className={`flex min-w-0 flex-1 items-center gap-2 text-left ${d.off ? 'opacity-45' : ''}`}
            onClick={() => {
              if (d.off) st.update(d.id, { off: undefined });
              if (hidden) st.setHidden(false);
              st.select(d.id);
            }}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md" style={{ color: d.color, background: d.color + '22' }}>
              <Icon name={toolOf(d.type).icon} size={15} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium">{toolOf(d.type).label}</span>
              <span className="num block truncate text-[11px] text-muted">{describeDrawing(d)}</span>
            </span>
          </button>
          <button
            className={iconBtn}
            onClick={() => {
              if (!d.off && selectedId === d.id) st.select(null);
              st.update(d.id, { off: d.off ? undefined : true });
            }}
            aria-label={d.off ? 'แสดงเส้นนี้' : 'ซ่อนเส้นนี้'}
            title={d.off ? 'แสดง' : 'ซ่อน'}
          >
            <Icon name={d.off ? 'eyeOff' : 'eye'} size={15} />
          </button>
          <button
            className={`${iconBtn} ${d.locked ? 'text-accent-ink' : ''}`}
            onClick={() => st.update(d.id, { locked: !d.locked })}
            aria-label={d.locked ? 'ปลดล็อก' : 'ล็อก'}
            title={d.locked ? 'ปลดล็อก' : 'ล็อก'}
          >
            <Icon name="lock" size={15} />
          </button>
          <button className={`${iconBtn} hover:text-down`} onClick={() => st.remove(d.id)} aria-label="ลบ" title="ลบ">
            <Icon name="trash" size={15} />
          </button>
        </div>
      ))}
      <p className="mt-2 px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-muted">อินดิเคเตอร์ ({indicators.length})</p>
      {indicators.length === 0 && <p className="px-2.5 pb-2 text-[12px] text-muted">ยังไม่มี</p>}
      {indicators.map((c) => (
        <div key={c.id} className="group flex items-center gap-1 rounded-lg py-1 pr-1 pl-2 hover:bg-panel2">
          <button className={`flex min-w-0 flex-1 items-center gap-2 text-left ${c.visible ? '' : 'opacity-45'}`} onClick={() => useUi.getState().open('indicators', { edit: c.id })}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md" style={{ color: c.color, background: c.color + '22' }}>
              <Icon name="fx" size={15} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium">{indicatorName(c)}</span>
              <span className="block truncate text-[11px] text-muted">{INDICATOR_DEFAULTS[c.kind].pane ? 'ช่องล่าง' : 'ทับกราฟ'}</span>
            </span>
          </button>
          <button className={iconBtn} onClick={() => ch.updateIndicator(c.id, { visible: !c.visible })} aria-label={c.visible ? 'ซ่อน' : 'แสดง'} title={c.visible ? 'ซ่อน' : 'แสดง'}>
            <Icon name={c.visible ? 'eye' : 'eyeOff'} size={15} />
          </button>
          <button className={`${iconBtn} hover:text-down`} onClick={() => ch.removeIndicator(c.id)} aria-label="เอาออก" title="เอาออก">
            <Icon name="trash" size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

const PANELS: { k: Panel; icon: string; label: string }[] = [
  { k: 'watch', icon: 'market', label: 'รายการติดตาม' },
  { k: 'info', icon: 'info', label: 'รายละเอียด / พอร์ต' },
  { k: 'alerts', icon: 'bell', label: 'แจ้งเตือนของตัวนี้' },
  { k: 'objects', icon: 'list', label: 'เส้นและอินดิเคเตอร์' },
];

/** Computer chart page, right side: one panel (watchlist / details / alerts / objects) and the icon strip that switches them. */
export function RightDock() {
  const panel = useSettings((s) => s.deskPanel);
  const symbol = useChart((s) => s.symbol);
  const nWatch = useWatchlist((s) => s.symbols.length);
  const alerts = useAlerts((s) => s.alerts);
  const drawings = useDrawings((s) => s.drawings);
  const nInd = useChart((s) => s.indicators.length);
  const counts = useMemo(
    () => ({
      watch: 0,
      info: 0,
      alerts: alerts.filter((a) => a.symbol === symbol && a.active && !a.deletedAt).length,
      objects: drawings.filter((d) => d.symbol === symbol && !d.deletedAt).length + nInd,
    }),
    [alerts, drawings, symbol, nInd],
  );
  const set = useSettings.getState().set;
  const cur = PANELS.find((p) => p.k === panel);

  return (
    <div className="hidden shrink-0 lg:flex">
      {cur && (
        <aside className="flex w-[300px] flex-col border-l border-line bg-panel" aria-label={cur.label}>
          <Head title={cur.k === 'watch' ? <>รายการติดตาม <span className="font-normal text-muted">{nWatch || ''}</span></> : cur.label}>
            {cur.k === 'watch' && (
              <button className={iconBtn} onClick={() => useUi.getState().open('search')} aria-label="เพิ่มหุ้น" title="ค้นหา / เพิ่มหุ้น ( / )">
                <Icon name="plus" size={18} />
              </button>
            )}
            <button className={iconBtn} onClick={() => set({ deskPanel: null })} aria-label="ยุบแผง" title="ยุบ">
              <Icon name="next" size={18} />
            </button>
          </Head>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {cur.k === 'watch' && (
              <div className="p-1.5">
                <WatchList />
              </div>
            )}
            {cur.k === 'info' && <InfoPanel />}
            {cur.k === 'alerts' && <AlertsPanel />}
            {cur.k === 'objects' && <ObjectsPanel />}
          </div>
          <MoodWindow docked className="shrink-0" />
        </aside>
      )}
      <nav className="flex w-12 flex-col items-center gap-1 border-l border-line bg-panel py-2" aria-label="แผงด้านขวา">
        {PANELS.map((p) => {
          const on = panel === p.k;
          const n = counts[p.k];
          return (
            <button
              key={p.k}
              className={`relative flex h-10 w-10 items-center justify-center rounded-lg ${on ? 'bg-accent/15 text-accent-ink' : 'text-muted hover:bg-panel2 hover:text-fg'}`}
              onClick={() => set({ deskPanel: on ? null : p.k })}
              aria-label={p.label}
              aria-pressed={on}
              title={p.label}
            >
              <Icon name={p.icon} size={19} />
              {n > 0 && <span className="num absolute top-0.5 right-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[9px] leading-4 font-bold text-on-accent">{n}</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
