import { useEffect, useState } from 'react';
import { useChart } from '../../store/chartStore';
import { useSettings } from '../../store/settingsStore';
import { chartCtl, RANGES } from '../chart/chartCtl';

function Clock() {
  const tz = useSettings((s) => s.timezone);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const t = new Date(now).toLocaleTimeString('en-GB', { timeZone: tz, hour12: false });
  const off = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(new Date(now)).find((p) => p.type === 'timeZoneName')?.value;
  return (
    <span className="num px-2 text-[12px] text-muted" title={tz}>
      {t} <span className="text-[11px]">({off?.replace('GMT', 'UTC')})</span>
    </span>
  );
}

const btn = 'num h-7 rounded-md px-2 text-[12px] font-semibold';

/** Computer chart page, under the chart: date ranges on the left; clock and price-axis modes on the right. */
export function DeskBottomBar() {
  const mode = useChart((s) => s.scaleMode);
  const setMode = useChart((s) => s.setScaleMode);
  const [range, setRange] = useState<string | null>(null);
  const tf = useChart((s) => s.tf);
  const symbol = useChart((s) => s.symbol);
  const multi = useSettings((s) => s.deskLayout) > 1;
  // a timeframe or symbol picked by hand: no range is "on" any more
  useEffect(() => {
    setRange((r) => (r && RANGES.find((x) => x.label === r)?.tf === tf ? r : null));
  }, [tf]);
  useEffect(() => setRange(null), [symbol]);

  return (
    <div className="no-scrollbar hidden h-9 shrink-0 items-center gap-0.5 overflow-x-auto border-t border-line bg-panel px-2 lg:flex">
      <div className="flex items-center" role="group" aria-label="ช่วงเวลา">
        {RANGES.map((r) => (
          <button
            key={r.label}
            className={`${btn} ${range === r.label ? 'bg-accent/15 text-accent-ink' : 'text-muted hover:bg-panel2 hover:text-fg'}`}
            aria-pressed={range === r.label}
            title={`ดูย้อนหลัง ${r.label} (กราฟ ${r.tf === '1M' ? '1 เดือน' : r.tf})`}
            onClick={() => {
              setRange(r.label);
              useChart.getState().setTf(r.tf);
              chartCtl.showRange(r.span);
            }}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="ml-auto flex items-center gap-0.5">
        {/* several charts: the main one is narrow, the clock goes */}
        {multi ? null : (
          <>
            <Clock />
            <span className="mx-1 h-5 w-px bg-line" />
          </>
        )}
        <button
          className={`${btn} ${mode === 'pct' ? 'bg-accent/15 text-accent-ink' : 'text-muted hover:bg-panel2 hover:text-fg'}`}
          aria-pressed={mode === 'pct'}
          title="แกนราคาเป็น % จากแท่งแรกบนจอ"
          onClick={() => setMode(mode === 'pct' ? 'normal' : 'pct')}
        >
          %
        </button>
        <button
          className={`${btn} ${mode === 'log' ? 'bg-accent/15 text-accent-ink' : 'text-muted hover:bg-panel2 hover:text-fg'}`}
          aria-pressed={mode === 'log'}
          title="แกนราคาแบบ log (ดูการขึ้นลงเป็นสัดส่วน เหมาะกับช่วงยาว)"
          onClick={() => setMode(mode === 'log' ? 'normal' : 'log')}
        >
          log
        </button>
        <button className={`${btn} text-muted hover:bg-panel2 hover:text-fg`} title="พอดีจอ ( . )" onClick={() => chartCtl.fitAll()}>
          auto
        </button>
      </div>
    </div>
  );
}
