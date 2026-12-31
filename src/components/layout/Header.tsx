import { useChart } from '../../store/chartStore';
import { useDrawings } from '../../store/drawingStore';
import { useUi } from '../../store/uiStore';
import { useWatchlist } from '../../store/watchlistStore';
import { useHover, useLast } from '../chart/chartState';
import { chartCtl } from '../chart/chartCtl';
import { fmtPct, fmtPrice, fmtVol } from '../../lib/format';
import { isCrypto, shortName } from '../../lib/data/symbols';
import { MarketBadge } from '../markets/MarketBadge';
import { Icon } from '../common/Icon';
import { useReplay } from '../../store/replayStore';
import { useSettings } from '../../store/settingsStore';

function Tool({ icon, label, onClick, count = 0 }: { icon: string; label: string; onClick: () => void; count?: number }) {
  return (
    <button className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-panel2 px-3 text-[13px] font-medium" onClick={onClick}>
      <Icon name={icon} size={16} />
      {label}
      {count > 0 && <span className="num -mr-1 min-w-5 rounded-full bg-accent px-1.5 text-center text-[11px] leading-5 font-semibold text-on-accent">{count}</span>}
    </button>
  );
}

const ctl = 'flex h-9 w-10 shrink-0 items-center justify-center rounded-full bg-panel2 text-fg active:bg-line';

/** Replay controls, in place of the tool row: back · play/pause · next bar · speed · exit. */
export function ReplayControls() {
  const r = useReplay();
  const tz = useSettings((s) => s.timezone);
  const tf = useChart((s) => s.tf);
  const when =
    r.time == null
      ? ''
      : new Date(r.time * 1000).toLocaleString('th-TH', {
          timeZone: tz,
          day: 'numeric',
          month: 'short',
          year: '2-digit',
          ...(/[mh]$/.test(tf) ? { hour: '2-digit', minute: '2-digit' } : {}),
        });
  return (
    <div className="flex flex-1 items-center gap-1.5 text-fg">
      <button className={ctl} aria-label="ถอยหนึ่งแท่ง" onClick={() => r.send('back')}>
        <Icon name="stepB" size={16} />
      </button>
      <button
        className="flex h-9 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent"
        aria-label={r.playing ? 'หยุด' : 'เล่น'}
        onClick={() => r.set({ playing: !r.playing })}
      >
        <Icon name={r.playing ? 'pause' : 'play'} size={16} className="fill-current" />
      </button>
      <button className={ctl} aria-label="แท่งถัดไป" onClick={() => r.send('step')}>
        <Icon name="stepF" size={16} />
      </button>
      <button className={`${ctl} num w-11 text-xs font-semibold`} aria-label="ความเร็ว" onClick={() => r.set({ speed: r.speed === 1 ? 2 : r.speed === 2 ? 4 : 1 })}>
        {r.speed}×
      </button>
      <span className="min-w-0 flex-1 truncate text-[11px] leading-tight text-muted">
        <b className="block truncate text-fg">{when}</b>
        ซ่อนอยู่ {r.hidden} แท่ง
      </span>
      <button className="act bg-panel2" aria-label="ออกจากโหมดย้อนดู" onClick={() => r.send('exit')}>
        ออก
      </button>
    </div>
  );
}

export function Header() {
  const replay = useReplay((s) => s.mode);
  const symbol = useChart((s) => s.symbol);
  const price = useLast((s) => s.price);
  const ref = useLast((s) => s.ref);
  const bar = useHover((s) => s.bar);
  const hoverPrice = useHover((s) => s.price);
  const open = useUi((s) => s.open);
  const nInd = useChart((s) => s.indicators.length);
  const nDraw = useDrawings((s) => s.drawings.filter((d) => d.symbol === symbol && !d.deletedAt).length);
  const watched = useWatchlist((s) => s.symbols.includes(symbol));
  const ch = price != null && ref ? ((price - ref) / ref) * 100 : null;
  const up = (ch ?? 0) >= 0;

  return (
    <header className="hide-landscape shrink-0 bg-panel px-2 pt-1 lg:hidden">
      <div className="flex items-center gap-1">
        <button className="tap flex min-w-0 items-center gap-1 rounded-lg px-2 text-left" onClick={() => open('search')} aria-label="เปลี่ยนหุ้น">
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-[20px] leading-tight font-bold">
              <span className="truncate">{shortName(symbol)}</span>
              <Icon name="chevron" size={18} className="shrink-0 text-muted" />
            </span>
            <span className="block text-xs text-muted"><MarketBadge symbol={symbol} /></span>
          </span>
        </button>
        <button
          className={`tap flex items-center justify-center ${watched ? 'text-accent' : 'text-muted'}`}
          onClick={() => (watched ? useWatchlist.getState().remove(symbol) : useWatchlist.getState().add(symbol))}
          aria-label={watched ? 'เอาออกจากรายการติดตาม' : 'เพิ่มในรายการติดตาม'}
        >
          <Icon name="star" size={20} className={watched ? 'fill-current' : ''} />
        </button>
        <div className="ml-auto pr-2 text-right">
          <div className="num text-[20px] leading-tight font-bold">{fmtPrice(price)}</div>
          <div className={`num text-xs font-medium ${up ? 'text-up' : 'text-down'}`}>
            {fmtPct(ch)} <span className="font-normal text-muted">{isCrypto(symbol) ? '24 ชม.' : 'วันนี้'}</span>
          </div>
        </div>
      </div>
      <div className="num flex h-11 items-center gap-3 overflow-hidden px-2 text-xs text-muted">
        {replay === 'pick' ? (
          <div className="flex flex-1 items-center gap-2 text-fg">
            <Icon name="replay" size={18} className="shrink-0 text-accent-ink" />
            <span className="min-w-0 flex-1 text-[13px] leading-tight">แตะแท่งที่จะเริ่มย้อนดู — แท่งหลังจากนั้นจะถูกซ่อน</span>
            <button className="act bg-panel2" onClick={() => useReplay.getState().cancelPick()}>
              ยกเลิก
            </button>
          </div>
        ) : replay === 'on' ? (
          <ReplayControls />
        ) : bar ? (
          <>
            {/* clipped on narrow phones so the alert + close buttons always stay on screen */}
            <div className="flex min-w-0 flex-1 gap-2.5 overflow-hidden min-[420px]:gap-3">
            <span>
              เปิด <b className="text-fg">{fmtPrice(bar.open)}</b>
            </span>
            <span>
              สูง <b className="text-fg">{fmtPrice(bar.high)}</b>
            </span>
            <span>
              ต่ำ <b className="text-fg">{fmtPrice(bar.low)}</b>
            </span>
            <span>
              ปิด <b className={bar.close >= bar.open ? 'text-up' : 'text-down'}>{fmtPrice(bar.close)}</b>
            </span>
            <span className="hidden sm:inline">
              Vol <b className="text-fg">{fmtVol(bar.volume)}</b>
            </span>
            </div>
            {hoverPrice != null && (
              <button
                className="flex h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-full bg-accent font-semibold text-on-accent min-[420px]:px-2.5"
                onClick={() => open('alerts', { createPrice: hoverPrice })}
                aria-label={`ตั้งเตือนที่ ${fmtPrice(hoverPrice)}`}
              >
                <Icon name="bell" size={15} /> <span className="hidden min-[420px]:inline">{fmtPrice(hoverPrice)}</span>
              </button>
            )}
            <button
              className={`-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-panel2 text-fg`}
              onClick={() => chartCtl.clearCrosshair()}
              aria-label="ปิดเส้นกากบาท กลับไปที่ปุ่มเครื่องมือ"
            >
              <Icon name="x" size={16} />
            </button>
          </>
        ) : (
          <div className="no-scrollbar -mx-2 flex flex-1 gap-2 overflow-x-auto px-2 text-fg">
            <Tool icon="fx" label="อินดิเคเตอร์" count={nInd} onClick={() => open('indicators')} />
            <Tool icon="pencil" label="วาดเส้น" count={nDraw} onClick={() => open('draw')} />
            <Tool icon="bell" label="ตั้งเตือน" onClick={() => open('alerts', { createPrice: price ?? undefined })} />
            <Tool icon="replay" label="ย้อนดู" onClick={() => useReplay.getState().pick()} />
            <Tool icon="wallet" label="บันทึกซื้อขาย" onClick={() => open('portfolio', { form: { mode: 'trade', initial: { symbol, type: 'buy' } } })} />
          </div>
        )}
      </div>
    </header>
  );
}
