import { useState } from 'react';
import { useDrawings } from '../../../store/drawingStore';
import { useAlerts } from '../../../store/alertStore';
import { useUi } from '../../../store/uiStore';
import { Icon } from '../../common/Icon';
import { Confirm } from '../../layout/BottomSheet';

export const COLORS = ['#38bdf8', '#22c55e', '#ef4444', '#eab308', '#a855f7', '#f97316', '#e5e7eb'];

export function DrawingToolbar() {
  const id = useDrawings((s) => s.selectedId);
  const d = useDrawings((s) => s.drawings.find((x) => x.id === s.selectedId));
  const linked = useAlerts((s) => s.alerts.find((a) => a.drawingId === id && !a.deletedAt));
  const [ask, setAsk] = useState(false);
  if (!d) return null;
  const st = useDrawings.getState();

  return (
    <div className="absolute inset-x-2 top-2 z-10 flex items-center gap-1 rounded-xl bg-panel/95 p-1 shadow-lg ring-1 ring-line">
      <div className="no-scrollbar flex flex-1 gap-1 overflow-x-auto">
        {COLORS.map((c) => (
          <button key={c} className="tap flex shrink-0 items-center justify-center" onClick={() => st.update(d.id, { color: c })} aria-label={`Color ${c}`}>
            <span className={`h-6 w-6 rounded-full ${d.color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel' : ''}`} style={{ background: c }} />
          </button>
        ))}
      </div>
      {d.type === 'hline' && (
        <button
          className={`tap flex items-center justify-center rounded-lg ${linked ? 'text-yellow-500' : ''}`}
          aria-label="Alert on this line"
          onClick={() => useUi.getState().open('alerts', { createFromDrawing: d.id })}
        >
          <Icon name="bell" />
        </button>
      )}
      <button
        className={`tap flex items-center justify-center rounded-lg ${d.locked ? 'text-accent' : ''}`}
        aria-label="Lock"
        onClick={() => st.update(d.id, { locked: !d.locked })}
      >
        <Icon name="lock" />
      </button>
      <button className="tap flex items-center justify-center rounded-lg text-down" aria-label="Delete" onClick={() => setAsk(true)}>
        <Icon name="trash" />
      </button>
      <button className="tap flex items-center justify-center rounded-lg" aria-label="Done" onClick={() => st.select(null)}>
        <Icon name="check" />
      </button>
      {ask && (
        <Confirm
          text={linked ? 'Delete this line and its alert?' : 'Delete this drawing?'}
          onNo={() => setAsk(false)}
          onYes={() => {
            if (linked) useAlerts.getState().remove(linked.id);
            st.remove(d.id);
            setAsk(false);
          }}
        />
      )}
    </div>
  );
}
