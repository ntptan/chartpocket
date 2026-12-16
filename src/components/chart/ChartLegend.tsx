import { COMPARE_COLORS } from '../../lib/compare';
import { useChart, INDICATOR_DEFAULTS } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { fmtPrice, fmtVol } from '../../lib/format';
import { isUS, shortName } from '../../lib/data/symbols';
import { Icon } from '../common/Icon';
import { useHover, useLast } from './ChartView';
import { useLegend } from './chartCtl';
import type { IndicatorConfig, Timeframe } from '../../types';

export const tfLabel = (t: Timeframe) => (t === '1d' ? '1D' : t === '1w' ? '1W' : t);

/** "EMA 50", "MACD 12 26 9" */
export function indicatorName(c: IndicatorConfig): string {
  const params = Object.values(c.params);
  return `${INDICATOR_DEFAULTS[c.kind].label}${params.length ? ' ' + params.join(' ') : ''}`;
}

const fmtV = (v: number | null) => (v == null ? '–' : Math.abs(v) >= 1000 ? v.toFixed(2) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toPrecision(3));

function Btn({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button
      className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-panel2 hover:text-fg"
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <Icon name={icon} size={14} />
    </button>
  );
}

/** Computer: symbol + OHLC of the hovered (or latest) bar, and one row per indicator with its values and hide / settings / remove. */
export function ChartLegend() {
  const symbol = useChart((s) => s.symbol);
  const tf = useChart((s) => s.tf);
  const indicators = useChart((s) => s.indicators);
  const hover = useHover((s) => s.bar);
  const last = useLast((s) => s.bar);
  const vals = useLegend((s) => s.ind);
  const bar = hover ?? last;
  const ch = bar && bar.open ? ((bar.close - bar.open) / bar.open) * 100 : null;
  const up = (ch ?? 0) >= 0;
  const st = useChart.getState();
  const compare = useChart((s) => s.compare);

  return (
    <div className="pointer-events-none absolute top-2 left-3 z-[5] hidden max-w-[calc(100%-120px)] text-[12px] lg:block">
      <div className="num flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <span className="text-[13px] font-semibold text-fg">
          {shortName(symbol)} <span className="font-normal text-muted">· {tfLabel(tf)} · {isUS(symbol) ? 'หุ้น US' : 'คริปโต'}</span>
        </span>
        {bar && (
          <>
            <span className="text-muted">
              O <b className={up ? 'text-up' : 'text-down'}>{fmtPrice(bar.open)}</b>
            </span>
            <span className="text-muted">
              H <b className={up ? 'text-up' : 'text-down'}>{fmtPrice(bar.high)}</b>
            </span>
            <span className="text-muted">
              L <b className={up ? 'text-up' : 'text-down'}>{fmtPrice(bar.low)}</b>
            </span>
            <span className="text-muted">
              C <b className={up ? 'text-up' : 'text-down'}>{fmtPrice(bar.close)}</b>
            </span>
            <b className={up ? 'text-up' : 'text-down'}>
              {bar.close - bar.open >= 0 ? '+' : ''}
              {fmtPrice(bar.close - bar.open)} ({ch == null ? '–' : `${up ? '+' : ''}${ch.toFixed(2)}%`})
            </b>
            <span className="text-muted">
              Vol <b className="text-fg">{fmtVol(bar.volume)}</b>
            </span>
          </>
        )}
      </div>
      {compare.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {compare.map((c, i) => (
            <li key={c} className="group pointer-events-auto flex w-fit items-center gap-2 rounded-md py-0.5 pr-1 pl-1.5 hover:bg-panel/90">
              <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: COMPARE_COLORS[i % COMPARE_COLORS.length] }} />
              <span className="text-fg">
                เทียบ <b>{shortName(c)}</b> <span className="text-muted">(%)</span>
              </span>
              <span className="flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <Btn icon="x" label="เลิกเทียบ" onClick={() => st.removeCompare(c)} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {indicators.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {indicators.map((c) => (
            <li key={c.id} className="group pointer-events-auto flex w-fit items-center gap-2 rounded-md py-0.5 pr-1 pl-1.5 hover:bg-panel/90">
              <button
                className={`num flex items-center gap-2 ${c.visible ? '' : 'opacity-45'}`}
                onClick={() => useUi.getState().open('indicators', { edit: c.id })}
                title="ปรับค่า"
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c.color }} />
                <span className="text-fg">{indicatorName(c)}</span>
                {c.visible &&
                  (vals[c.id] ?? []).map((v, i) => (
                    <span key={i} className="font-semibold" style={{ color: c.color }}>
                      {fmtV(v)}
                    </span>
                  ))}
              </button>
              <span className="flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <Btn icon={c.visible ? 'eye' : 'eyeOff'} label={c.visible ? 'ซ่อน' : 'แสดง'} onClick={() => st.updateIndicator(c.id, { visible: !c.visible })} />
                <Btn icon="gear" label="ปรับค่า" onClick={() => useUi.getState().open('indicators', { edit: c.id })} />
                <Btn icon="x" label="เอาออก" onClick={() => st.removeIndicator(c.id)} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
