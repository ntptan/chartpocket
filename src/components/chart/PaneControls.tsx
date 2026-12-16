import { useEffect, useMemo, useState } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { INDICATOR_DEFAULTS, useChart } from '../../store/chartStore';
import { useUi, toast } from '../../store/uiStore';
import { Icon } from '../common/Icon';
import { indicatorName } from './ChartLegend';

interface Box {
  id: string;
  top: number;
}

/**
 * Buttons at the top-right of each indicator pane (RSI, MACD…): move up / down, hide, settings, remove.
 * Panes are laid out by the chart library, so their positions are read from its pane elements.
 */
export function PaneControls({ chart, host, version }: { chart: IChartApi | null; host: HTMLElement | null; version: number }) {
  const indicators = useChart((s) => s.indicators);
  const onPane = useMemo(() => indicators.filter((c) => c.visible && INDICATOR_DEFAULTS[c.kind].pane), [indicators]);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [right, setRight] = useState(60);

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
      setRight(chart.priceScale('right').width() + 6);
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
  return (
    <>
      {boxes.map((b, i) => {
        const c = onPane.find((x) => x.id === b.id);
        if (!c) return null;
        return (
          <div
            key={b.id}
            style={{ top: b.top + 4, right }}
            className="absolute z-[6] flex items-center gap-0.5 rounded-lg bg-panel/90 p-0.5 text-muted shadow ring-1 ring-line lg:opacity-70 lg:hover:opacity-100"
          >
            <span className="num max-w-[9rem] truncate px-1.5 text-[11px] font-semibold text-fg">{indicatorName(c)}</span>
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
        );
      })}
    </>
  );
}

function PaneBtn({ icon, label, onClick, up }: { icon: string; label: string; onClick: () => void; up?: boolean }) {
  return (
    <button
      className="flex h-10 w-10 items-center lg:h-8 lg:w-8 justify-center rounded-md hover:bg-panel2 hover:text-fg active:bg-panel2"
      onClick={onClick}
      aria-label={`${label} (ช่องอินดิเคเตอร์)`}
      title={label}
    >
      <Icon name={icon} size={15} className={up ? 'rotate-180' : undefined} />
    </button>
  );
}
