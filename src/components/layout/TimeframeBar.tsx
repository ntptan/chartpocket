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
      <div className="no-scrollbar flex flex-1 overflow-x-auto">
        {TIMEFRAMES.map((t) => (
          <button
            key={t}
            onClick={() => setTf(t)}
            className={`tap shrink-0 px-3 text-sm font-medium ${tf === t ? 'text-accent' : 'text-muted'}`}
            aria-pressed={tf === t}
          >
            {t === '1d' ? '1D' : t === '1w' ? '1W' : t}
          </button>
        ))}
      </div>
      <button className="tap flex items-center justify-center border-l border-line text-muted" onClick={() => open('chartType')} aria-label="Chart type">
        <Icon name={TYPE_ICON[chartType]} />
      </button>
    </div>
  );
}
