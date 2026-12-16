import { useState } from 'react';
import type { ChartType, IndicatorConfig } from '../../types';
import { INDICATOR_DEFAULTS, useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';
import { COLORS } from '../chart/drawings/DrawingToolbar';

const PARAM_LABEL: Record<string, string> = {
  period: 'จำนวนแท่ง',
  mult: 'ส่วนเบี่ยงเบน',
  fast: 'เร็ว',
  slow: 'ช้า',
  signal: 'สัญญาณ',
  rsi: 'RSI length',
  stoch: 'ความยาว Stoch',
  k: '%K smoothing',
  d: '%D smoothing',
};

function Editor({ cfg, onDone }: { cfg: IndicatorConfig; onDone: () => void }) {
  const [p, setP] = useState<Record<string, string>>(Object.fromEntries(Object.entries(cfg.params).map(([k, v]) => [k, String(v)])));
  const [color, setColor] = useState(cfg.color);
  const valid = Object.values(p).every((v) => Number(v) > 0);
  return (
    <div className="space-y-3 rounded-xl bg-panel2 p-3">
      {Object.keys(cfg.params).map((k) => (
        <label key={k} className="block">
          <span className="label">{PARAM_LABEL[k] ?? k}</span>
          <input className="field" inputMode="decimal" value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} />
        </label>
      ))}
      {!INDICATOR_DEFAULTS[cfg.kind].pane && (
        <div className="flex gap-1">
          {COLORS.map((c) => (
            <button key={c} className="tap flex items-center justify-center" onClick={() => setColor(c)} aria-label={c}>
              <span className={`h-6 w-6 rounded-full ${color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel2' : ''}`} style={{ background: c }} />
            </button>
          ))}
        </div>
      )}
      <button
        className="btn-primary w-full"
        disabled={!valid}
        onClick={() => {
          useChart.getState().updateIndicator(cfg.id, {
            params: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Number(v)])),
            color,
          });
          onDone();
        }}
      >
        Apply
      </button>
    </div>
  );
}

export function IndicatorsSheet() {
  const close = useUi((s) => s.close);
  const list = useChart((s) => s.indicators);
  const [edit, setEdit] = useState<string | null>(null);
  const st = useChart.getState();
  const label = (c: IndicatorConfig) => `${INDICATOR_DEFAULTS[c.kind].label} ${Object.values(c.params).join(', ')}`;

  return (
    <BottomSheet title="อินดิเคเตอร์" onClose={close}>
      {list.length > 0 && (
        <>
          <h3 className="label">บนกราฟตอนนี้</h3>
          <ul className="mb-4 space-y-2">
            {list.map((c) => (
              <li key={c.id}>
                <div className="flex items-center gap-1">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: c.color }} />
                  <button className="min-h-11 flex-1 truncate px-2 text-left" onClick={() => setEdit(edit === c.id ? null : c.id)}>
                    {label(c)}
                  </button>
                  <button className="tap flex items-center justify-center text-muted" onClick={() => st.updateIndicator(c.id, { visible: !c.visible })} aria-label="ซ่อน/แสดง">
                    <Icon name={c.visible ? 'eye' : 'eyeOff'} />
                  </button>
                  <button className="tap flex items-center justify-center text-down" onClick={() => st.removeIndicator(c.id)} aria-label="เอาออก">
                    <Icon name="trash" />
                  </button>
                </div>
                {edit === c.id && <Editor cfg={c} onDone={() => setEdit(null)} />}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 className="label">เพิ่ม</h3>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(INDICATOR_DEFAULTS) as IndicatorConfig['kind'][]).map((k) => (
          <button key={k} className="btn-ghost justify-start" onClick={() => st.addIndicator(k)}>
            <Icon name="plus" size={18} />
            {INDICATOR_DEFAULTS[k].label}
            <span className="ml-auto text-[10px] text-muted">{INDICATOR_DEFAULTS[k].pane ? 'ช่องล่าง' : 'ทับกราฟ'}</span>
          </button>
        ))}
      </div>
    </BottomSheet>
  );
}

const TYPES: [ChartType, string, string][] = [
  ['candle', 'แท่งเทียน', 'candle'],
  ['heikin', 'Heikin-Ashi', 'candle'],
  ['line', 'เส้น', 'line'],
  ['area', 'พื้นที่', 'area'],
];

export function ChartTypeSheet() {
  const close = useUi((s) => s.close);
  const type = useChart((s) => s.chartType);
  return (
    <BottomSheet title="รูปแบบกราฟ" onClose={close}>
      <div className="grid grid-cols-2 gap-2">
        {TYPES.map(([k, label, icon]) => (
          <button
            key={k}
            className={`btn-ghost justify-start ${type === k ? 'ring-2 ring-fg' : ''}`}
            onClick={() => {
              useChart.getState().setChartType(k);
              close();
            }}
          >
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </div>
    </BottomSheet>
  );
}
