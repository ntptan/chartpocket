import { useEffect, useMemo, useState } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { INDICATOR_DEFAULTS, useChart } from '../../store/chartStore';
import { useUi, toast } from '../../store/uiStore';
import { Icon } from '../common/Icon';
import { indicatorName } from './ChartLegend';
import { useLegend } from './chartCtl';

interface Box {
  id: string;
  top: number;
}

/**
 * Name + values at the top-left of each indicator pane; its buttons show on hover (computer) or a tap on the name (phone) (RSI, MACD…): move up / down, hide, settings, remove.
 * Panes are laid out by the chart library, so their positions are read from its pane elements.
 */
export function PaneControls({ chart, host, version }: { chart: IChartApi | null; host: HTMLElement | null; version: number }) {
  const indicators = useChart((s) => s.indicators);
  const onPane = useMemo(() => indicators.filter((c) => c.visible && INDICATOR_DEFAULTS[c.kind].pane), [indicators]);
  const [boxes, setBoxes] = useState<Box[]>([]);

  useEffect(() => {
    if (!chart || !host) return;
    const measure = () => {
      const panes = chart.panes();
      const base = host.getBoundingClientRect().top;
      const out: Box[] = [];
      onPane.forEach((c, i) => {
        const el = panes[i + 1]?.getHTMLElement();
        if (el) out.push({ id: c.id, top: el.getBoundingClientRect().top - base });
      });
      setBoxes(out);
    };
    // panes are rebuilt after the indicator effect: measure on the next frame, and whenever a pane is resized
    const raf = requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    for (const p of chart.panes()) {
      const el = p.getHTMLElement();
      if (el) ro.observe(el);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [chart, host, onPane, version]);

  const st = useChart.getState();
  const vals = useLegend((s) => s.ind);
  // phone: tap the name to show the buttons
  const [shown, setShown] = useState<string | null>(null);
  return (
    <>
      {boxes.map((b, i) => {
        const c = onPane.find((x) => x.id === b.id);
        if (!c) return null;
        const v = vals[c.id] ?? [];
        const open = shown === c.id;
        return (
          <div key={b.id} style={{ top: b.top + 6, left: 6 }} className="group absolute z-[6] flex max-w-[calc(100%-90px)] flex-col items-start gap-1 lg:flex-row lg:items-center">
            <button
              className="flex h-6 min-w-0 items-center gap-2 rounded-md bg-bg/60 px-1.5 text-[11px] hover:bg-panel/90"
              onClick={() => setShown(open ? null : c.id)}
              aria-expanded={open}
              aria-label={`${indicatorName(c)} — แตะเพื่อดูปุ่ม`}
            >
              <span className="truncate text-muted">{indicatorName(c)}</span>
              {VALUE_COLORS[c.kind]?.map((col, k) =>
                v[k] == null ? null : (
                  <span key={k} className="num font-medium" style={{ color: col === 'self' ? c.color : col === 'sign' ? ((v[k] as number) >= 0 ? '#22c55e' : '#ef4444') : col }}>
                    {fmtV(v[k] as number)}
                  </span>
                ),
              )}
            </button>
            <div className={`${open ? 'flex' : 'hidden'} items-center rounded-lg bg-panel text-muted shadow-lg ring-1 ring-line lg:group-focus-within:flex lg:group-hover:flex`}>
              {i > 0 && <PaneBtn icon="chevron" up label="ย้ายขึ้น" onClick={() => st.movePane(c.id, -1)} />}
              {i < boxes.length - 1 && <PaneBtn icon="chevron" label="ย้ายลง" onClick={() => st.movePane(c.id, 1)} />}
              <PaneBtn
                icon="eyeOff"
                label="ซ่อน"
                onClick={() => {
                  st.updateIndicator(c.id, { visible: false });
                  const desk = window.matchMedia('(min-width: 1024px)').matches;
                  toast(`ซ่อน ${indicatorName(c)} แล้ว · เปิดกลับได้ที่${desk ? 'รายชื่อมุมซ้ายบนของกราฟ' : 'ปุ่ม "แสดงอินดิเคเตอร์ที่ซ่อน"'}`, 'info', 2200);
                }}
              />
              <PaneBtn icon="gear" label="ปรับค่า" onClick={() => useUi.getState().open('indicators', { edit: c.id })} />
              <PaneBtn icon="x" label="เอาออก" onClick={() => st.removeIndicator(c.id)} />
            </div>
          </div>
        );
      })}
    </>
  );
}

/** value colours per series, in series order: 'self' = the indicator's colour, 'sign' = green / red by sign (MACD histogram) */
const VALUE_COLORS: Partial<Record<string, string[]>> = {
  rsi: ['self'],
  rsidiv: ['self'],
  atr: ['self'],
  macd: ['sign', '#38bdf8', '#f97316'],
  stochrsi: ['#38bdf8', '#f97316'],
};
const fmtV = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(1) : Math.abs(n) >= 1 || Math.abs(n) < 1e-6 ? n.toFixed(2) : n.toPrecision(3));

function PaneBtn({ icon, label, onClick, up }: { icon: string; label: string; onClick: () => void; up?: boolean }) {
  return (
    <button
      className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-panel2 hover:text-fg active:bg-panel2 lg:h-7 lg:w-7"
      onClick={onClick}
      aria-label={`${label} (ช่องอินดิเคเตอร์)`}
      title={label}
    >
      <Icon name={icon} size={14} className={up ? 'rotate-180' : undefined} />
    </button>
  );
}
