import { TIMEFRAMES } from '../../types';
import { useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { Icon } from '../common/Icon';

const TYPE_ICON = { candle: 'candle', heikin: 'candle', line: 'line', area: 'area' } as const;

export function TimeframeBar() {
  const tf = useChart((s) => s.tf);
  const setTf = useChart((s) => s.setTf);
  const chartType = useChart((s) => s.chartType);
  const open = useUi((s) => s.open);
  return (
    <div className="hide-landscape flex shrink-0 items-center border-t border-line bg-panel">
      <div className="no-scrollbar flex flex-1 overflow-x-auto px-1">
        {TIMEFRAMES.map((t) => (
          <button
            key={t}
            onClick={() => setTf(t)}
            className={`tap shrink-0 px-1 text-sm font-medium`}
            aria-pressed={tf === t}
            aria-label={t === '1M' ? '1 เดือน' : undefined}
          >
            <span className={`inline-flex min-h-8 min-w-10 items-center justify-center rounded-lg px-2 ${tf === t ? 'bg-fg text-bg' : 'text-muted'}`}>
              {t === '1d' ? '1D' : t === '1w' ? '1W' : t === '1M' ? '1เดือน' : t}
            </span>
          </button>
        ))}
      </div>
      <button className="tap flex items-center justify-center border-l border-line text-muted" onClick={() => open('chartType')} aria-label="รูปแบบกราฟ">
        <Icon name={TYPE_ICON[chartType]} />
      </button>
    </div>
  );
}
