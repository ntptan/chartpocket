import { useState } from 'react';
import { useDrawings } from '../../../store/drawingStore';
import { useAlerts } from '../../../store/alertStore';
import { useUi } from '../../../store/uiStore';
import { Icon } from '../../common/Icon';
import { Confirm } from '../../layout/BottomSheet';
import { analyzeWaves, WAVE_LABELS } from '../../../lib/elliott';
import { fmtPrice } from '../../../lib/format';
import type { Drawing } from '../../../types';

/** Under the toolbar for wave counts: rule check, and the most likely target with a one-tap alert. */
function WaveInfo({ d }: { d: Drawing }) {
  const kind = d.type as 'elliott' | 'abc';
  const w = analyzeWaves(
    kind,
    d.points.map((p) => p.price),
  );
  const strong = w.targets.find((t) => t.strong);
  const sug = useDrawings((s) => (s.suggestions?.id === d.id ? s.suggestions : null));
  const flip = () => {
    if (!sug) return;
    const i = (sug.i + 1) % sug.list.length;
    const n = sug.list[i];
    useDrawings.getState().update(d.id, { type: n.kind, points: n.points.map((p) => ({ time: p.time, price: p.price })) });
    useDrawings.getState().setSuggestions({ ...sug, i });
  };
  return (
    <div className="absolute inset-x-2 top-[64px] z-10 rounded-xl bg-panel/95 px-3 py-2 text-sm shadow-lg ring-1 ring-line">
      {sug && (
        <div className="-mt-0.5 mb-1 flex items-center gap-2 border-b border-line pb-1.5 text-xs text-muted">
          <span className="min-w-0 flex-1">ร่างจากแอป ลากจุดเพื่อปรับได้</span>
          {sug.list.length > 1 && (
            <button className="flex min-h-8 shrink-0 items-center gap-1 rounded-full bg-panel2 px-3 font-semibold text-fg" onClick={flip}>
              แบบอื่น <span className="num text-muted">{sug.i + 1}/{sug.list.length}</span>
            </button>
          )}
        </div>
      )}
      {w.issues.length ? (
        <ul className="space-y-0.5 text-down">
          {w.issues.map((i) => (
            <li key={i.wave}>✕ {i.text}</li>
          ))}
        </ul>
      ) : (
        <p className="text-up">
          ✓ ผ่านกฎ Elliott{kind === 'elliott' ? ' ครบ' : ''} — นับถึง {WAVE_LABELS[kind][d.points.length - 1]}
        </p>
      )}
      {strong && (
        <div className="mt-1 flex items-center gap-2">
          <span className="min-w-0 flex-1 text-muted">
            เป้าคลื่น {w.next} ที่พบบ่อย <span className="num font-semibold text-fg">{fmtPrice(strong.price)}</span>
            {w.invalid != null && <span className="block text-xs">นับผิดถ้าราคาผ่าน {fmtPrice(w.invalid)}</span>}
          </span>
          <button
            className="flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-accent/15 px-3 text-xs font-semibold text-accent-ink"
            onClick={() => useUi.getState().open('alerts', { createPrice: strong.price })}
          >
            <Icon name="bell" size={14} /> เตือนที่เป้า
          </button>
        </div>
      )}
    </div>
  );
}

export const COLORS = ['#38bdf8', '#22c55e', '#ef4444', '#eab308', '#a855f7', '#f97316', '#e5e7eb'];

export function DrawingToolbar() {
  const id = useDrawings((s) => s.selectedId);
  const d = useDrawings((s) => s.drawings.find((x) => x.id === s.selectedId));
  const linked = useAlerts((s) => s.alerts.find((a) => a.drawingId === id && !a.deletedAt));
  const [ask, setAsk] = useState(false);
  if (!d) return null;
  const st = useDrawings.getState();

  const wave = d.type === 'elliott' || d.type === 'abc';
  return (
    <>
      {wave && <WaveInfo d={d} />}
      <div className="absolute inset-x-2 top-2 z-10 flex items-center gap-1 rounded-xl bg-panel/95 p-1 shadow-lg ring-1 ring-line">
        <div className="no-scrollbar flex flex-1 gap-1 overflow-x-auto">
          {COLORS.map((c) => (
            <button key={c} className="tap flex shrink-0 items-center justify-center" onClick={() => st.update(d.id, { color: c })} aria-label={`สี ${c}`}>
              <span className={`h-6 w-6 rounded-full ${d.color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel' : ''}`} style={{ background: c }} />
            </button>
          ))}
        </div>
        {d.type === 'hline' && (
          <button
            className={`tap flex items-center justify-center rounded-lg ${linked ? 'text-yellow-500' : ''}`}
            aria-label="ตั้งเตือนที่เส้นนี้"
            onClick={() => useUi.getState().open('alerts', { createFromDrawing: d.id })}
          >
            <Icon name="bell" />
          </button>
        )}
        <button
          className={`tap flex items-center justify-center rounded-lg ${d.locked ? 'text-accent' : ''}`}
          aria-label="ล็อก"
          onClick={() => st.update(d.id, { locked: !d.locked })}
        >
          <Icon name="lock" />
        </button>
        <button className="tap flex items-center justify-center rounded-lg text-down" aria-label="ลบ" onClick={() => setAsk(true)}>
          <Icon name="trash" />
        </button>
        <button className="tap flex items-center justify-center rounded-lg" aria-label="เสร็จ" onClick={() => st.select(null)}>
          <Icon name="check" />
        </button>
        {ask && (
          <Confirm
            text={linked ? 'ลบเส้นนี้และการแจ้งเตือนของเส้น?' : 'ลบเส้นนี้?'}
            onNo={() => setAsk(false)}
            onYes={() => {
              if (linked) useAlerts.getState().remove(linked.id);
              st.remove(d.id);
              setAsk(false);
            }}
          />
        )}
      </div>
    </>
  );
}
