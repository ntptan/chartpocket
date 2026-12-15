import { useEffect, useState } from 'react';
import { useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { useHover, useLast } from '../chart/ChartView';
import { fmtPct, fmtPrice, fmtVol } from '../../lib/format';
import { isUS, shortName } from '../../lib/data/symbols';
import { marketSession, SESSION_LABEL, type MarketSession } from '../../lib/data/marketClock';
import { Icon } from '../common/Icon';

function useSession(active: boolean): MarketSession | null {
  const [s, setS] = useState<MarketSession | null>(active ? marketSession() : null);
  useEffect(() => {
    if (!active) return setS(null);
    setS(marketSession());
    const iv = setInterval(() => setS(marketSession()), 30_000);
    return () => clearInterval(iv);
  }, [active]);
  return s;
}

const SESSION_COLOR: Record<MarketSession, string> = {
  open: 'bg-up',
  pre: 'bg-yellow-500',
  post: 'bg-yellow-500',
  closed: 'bg-muted',
};

export function Header() {
  const symbol = useChart((s) => s.symbol);
  const price = useLast((s) => s.price);
  const ref = useLast((s) => s.ref);
  const bar = useHover((s) => s.bar);
  const hoverPrice = useHover((s) => s.price);
  const open = useUi((s) => s.open);
  const session = useSession(isUS(symbol));
  const ch = price != null && ref ? ((price - ref) / ref) * 100 : null;
  const up = (ch ?? 0) >= 0;

  return (
    <header className="hide-landscape shrink-0 border-b border-line bg-panel px-2">
      <div className="flex items-center gap-1">
        <button className="tap flex min-w-0 items-center gap-1 rounded-lg px-2 text-lg font-bold" onClick={() => open('search')}>
          <span className="truncate">{shortName(symbol)}</span>
          <Icon name="chevron" size={18} className="shrink-0 text-muted" />
        </button>
        {session && (
          <span className="flex items-center gap-1 text-xs text-muted">
            <span className={`h-2 w-2 rounded-full ${SESSION_COLOR[session]}`} />
            {SESSION_LABEL[session]}
          </span>
        )}
        <div className="ml-auto pr-2 text-right">
          <div className={`num text-lg leading-tight font-semibold ${up ? 'text-up' : 'text-down'}`}>{fmtPrice(price)}</div>
          <div className={`num text-xs ${up ? 'text-up' : 'text-down'}`}>
            {fmtPct(ch)} <span className="text-muted">{isUS(symbol) ? 'today' : '24h'}</span>
          </div>
        </div>
      </div>
      <div className="num flex h-7 items-center gap-3 overflow-hidden px-2 text-xs text-muted">
        {bar ? (
          <>
            <span>
              O <b className="text-fg">{fmtPrice(bar.open)}</b>
            </span>
            <span>
              H <b className="text-fg">{fmtPrice(bar.high)}</b>
            </span>
            <span>
              L <b className="text-fg">{fmtPrice(bar.low)}</b>
            </span>
            <span>
              C <b className={bar.close >= bar.open ? 'text-up' : 'text-down'}>{fmtPrice(bar.close)}</b>
            </span>
            <span className="hidden sm:inline">
              V <b className="text-fg">{fmtVol(bar.volume)}</b>
            </span>
            {hoverPrice != null && (
              <button
                className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-yellow-500/15 px-2 py-0.5 font-medium text-yellow-500"
                onClick={() => open('alerts', { createPrice: hoverPrice })}
              >
                <Icon name="bell" size={14} /> {fmtPrice(hoverPrice)}
              </button>
            )}
          </>
        ) : (
          <span>Long-press the chart for OHLC · double-tap to reset zoom</span>
        )}
      </div>
    </header>
  );
}
