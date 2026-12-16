import { useEffect, useState } from 'react';
import { useDrawings } from '../../../store/drawingStore';
import { useAlerts } from '../../../store/alertStore';
import { toast, useUi } from '../../../store/uiStore';
import { Icon } from '../../common/Icon';
import { Confirm } from '../../layout/BottomSheet';
import { analyzeWaves, waveBreak, WAVE_LABELS, type WaveBreak } from '../../../lib/elliott';
import { fmtPrice } from '../../../lib/format';
import type { Candle, Drawing } from '../../../types';

/** Under the toolbar for wave counts: rule check, and the most likely target with a one-tap alert. */
/** What a broken count most likely means, and the fix worth trying first. */
function BrokenInfo({ d, b }: { d: Drawing; b: WaveBreak }) {
  const st = useDrawings.getState();
  const n = d.points.length;
  const abcDone = d.type === 'abc' && n === 4;
  const why = abcDone
    ? 'ราคาไปต่อเลยจุด C แปลว่าคลื่น C ยังไม่จบ — ย้ายจุด C ไปที่ปลายใหม่ แล้วเป้ากลับตัวจะคำนวณใหม่'
    : d.type !== 'elliott'
      ? ''
      : n === 3
        ? 'คลื่น 2 ลงเลยจุด 0 แปลว่า 0→1 ไม่ใช่คลื่น 1 — แนวโน้มเดิมอาจยังไม่จบ'
        : n === 4
          ? 'ราคาย่อลงทับโซนคลื่น 1 แปลว่าช่วง 0→3 ไม่ใช่คลื่นขับเคลื่อน 5 คลื่น มักเป็นการปรับฐาน A–B–C ที่จบแล้ว และกำลังกลับทิศ'
          : 'คลื่น 4 ยังไม่จบ ราคาย่อลึกกว่าจุด 4 ที่วางไว้';
  return (
    <div>
      <p className="font-semibold text-down">
        ✕ ราคาผ่าน {fmtPrice(b.level)} ไปแล้ว — {abcDone ? 'คลื่น C ยังวิ่งต่อ' : 'การนับนี้ใช้ไม่ได้'}
      </p>
      {why && <p className="mt-0.5 text-xs text-muted">{why}</p>}
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {d.type === 'elliott' && n === 4 && (
          <button
            className="flex min-h-9 items-center rounded-full bg-accent/15 px-3 text-xs font-semibold text-accent-ink"
            onClick={() => st.update(d.id, { type: 'abc' })}
          >
            ดูเป็น A–B–C
          </button>
        )}
        {((d.type === 'elliott' && n === 5) || abcDone) && (
          <button
            className="flex min-h-9 items-center rounded-full bg-accent/15 px-3 text-xs font-semibold text-accent-ink"
            onClick={() => st.update(d.id, { points: [...d.points.slice(0, n - 1), { time: b.extreme.time, price: b.extreme.price }] })}
          >
            ย้ายจุด {abcDone ? 'C' : '4'} ไป {fmtPrice(b.extreme.price)}
          </button>
        )}
        <button
          className="flex min-h-9 items-center rounded-full bg-panel2 px-3 text-xs font-semibold"
          onClick={() => {
            st.select(null);
            st.requestSuggest(d.points[0].time);
          }}
        >
          ให้แอปช่วยนับใหม่
        </button>
      </div>
    </div>
  );
}

/** The alert that follows a wave count: fires when price crosses the level that breaks it. */
const waveAlert = (id: string) => useAlerts.getState().alerts.find((a) => a.drawingId === id && !a.deletedAt);

function WaveInfo({ d, bars }: { d: Drawing; bars: () => Candle[] }) {
  const kind = d.type as 'elliott' | 'abc';
  const w = analyzeWaves(
    kind,
    d.points.map((p) => p.price),
  );
  const strong = w.targets.find((t) => t.strong);
  const broken = waveBreak(kind, d.points, bars());
  const linked = useAlerts((s) => s.alerts.find((a) => a.drawingId === d.id && !a.deletedAt));
  // keep the alert on the break level as points move, the count is flipped or turned into A-B-C
  const want = w.invalid;
  const side = w.dir > 0 ? 'down' : 'up';
  useEffect(() => {
    const a = waveAlert(d.id);
    if (!a) return;
    if (want == null) useAlerts.getState().remove(a.id);
    else if (a.params.price !== want || a.params.direction !== side)
      useAlerts.getState().update(a.id, { params: { ...a.params, price: want, direction: side }, lastPrice: undefined, active: true });
  }, [d.id, want, side]);
  const toggleAlert = () => {
    if (linked) {
      useAlerts.getState().remove(linked.id);
      toast('ยกเลิกเตือนการนับหลุดแล้ว', 'info', 1800);
      return;
    }
    if (want == null) return;
    useAlerts.getState().add({
      symbol: d.symbol,
      type: 'price',
      params: { price: want, direction: side },
      repeat: 'once',
      note: kind === 'abc' ? 'ราคาผ่านจุด C — คลื่น C ยังไม่จบ' : 'การนับคลื่น Elliott หลุด — ลองนับใหม่',
      drawingId: d.id,
    });
    toast(`จะเตือนเมื่อราคา${side === 'down' ? 'ลง' : 'ขึ้น'}ผ่าน ${fmtPrice(want)} · ย้ายจุดแล้วราคาเตือนย้ายตาม`, 'success', 2600);
  };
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
      {broken ? (
        <BrokenInfo d={d} b={broken} />
      ) : w.issues.length ? (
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
      {strong && !broken && (
        <div className="mt-1 flex items-center gap-2">
          <span className="min-w-0 flex-1 text-muted">
            {w.next === 'กลับตัว' ? 'เป้ากลับตัวที่พบบ่อย' : `เป้าคลื่น ${w.next} ที่พบบ่อย`}{' '}
            <span className="num font-semibold text-fg">{fmtPrice(strong.price)}</span>
            <span className="num block text-xs">
              ช่วงที่ไปได้ {fmtPrice(Math.min(...w.targets.map((t) => t.price)))} – {fmtPrice(Math.max(...w.targets.map((t) => t.price)))}
            </span>
          </span>
          <button
            className="flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-accent/15 px-3 text-xs font-semibold text-accent-ink"
            onClick={() => useUi.getState().open('alerts', { createPrice: strong.price })}
          >
            <Icon name="bell" size={14} /> เตือนที่เป้า
          </button>
        </div>
      )}
      {w.invalid != null && !broken && (
        <div className="mt-1 flex items-center gap-2">
          <span className="min-w-0 flex-1 text-xs text-muted">
            {kind === 'abc' && d.points.length === 4 ? 'C ยังไม่จบถ้าราคาผ่าน' : 'นับผิดถ้าราคาผ่าน'} <span className="num font-semibold text-down">{fmtPrice(w.invalid)}</span>
          </span>
          <button
            className={`flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold ${linked ? 'bg-down text-white' : 'bg-down/10 text-down'}`}
            aria-pressed={!!linked}
            onClick={toggleAlert}
          >
            <Icon name="bell" size={14} /> {linked ? 'เตือนอยู่ ✓' : 'เตือนถ้าหลุด'}
          </button>
        </div>
      )}
    </div>
  );
}

export const COLORS = ['#38bdf8', '#22c55e', '#ef4444', '#eab308', '#a855f7', '#f97316', '#e5e7eb'];

export function DrawingToolbar({ bars }: { bars: () => Candle[]; tick?: number }) {
  const id = useDrawings((s) => s.selectedId);
  const d = useDrawings((s) => s.drawings.find((x) => x.id === s.selectedId));
  const linked = useAlerts((s) => s.alerts.find((a) => a.drawingId === id && !a.deletedAt));
  const [ask, setAsk] = useState(false);
  if (!d) return null;
  const st = useDrawings.getState();

  const wave = d.type === 'elliott' || d.type === 'abc';
  return (
    <>
      {wave && <WaveInfo d={d} bars={bars} />}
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
