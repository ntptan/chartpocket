import { useEffect, useState, type ReactNode } from 'react';
import { useDrawings } from '../../../store/drawingStore';
import { useAlerts } from '../../../store/alertStore';
import { toast, useUi } from '../../../store/uiStore';
import { Icon } from '../../common/Icon';
import { Confirm } from '../../layout/BottomSheet';
import { analyzeWaves, PATTERN_TH, waveBreak, waveLabel, type WaveBreak } from '../../../lib/elliott';
import { fmtPrice } from '../../../lib/format';
import { positionOutcome, positionStats, type PositionKind } from '../../../lib/position';
import { useSettings } from '../../../store/settingsStore';
import type { Candle, Drawing } from '../../../types';

/** Under the toolbar for wave counts: rule check, and the most likely target with a one-tap alert. */
/** What a broken count most likely means, and the fix worth trying first. */
function BrokenInfo({ d, b }: { d: Drawing; b: WaveBreak }) {
  const st = useDrawings.getState();
  const n = d.points.length;
  const abcDone = d.type === 'abc' && n === 4;
  const diag = d.type === 'elliott' && d.variant === 'diagonal';
  // the last point simply isn't the end yet: move it to the new extreme
  const moveLast = (d.type === 'elliott' && n === 5) || (d.type === 'abc' && n >= 3);
  const lastLabel = d.type === 'abc' ? (n === 4 ? 'C' : 'B') : '4';
  const why = abcDone
    ? 'ราคาไปต่อเลยจุด C แปลว่าคลื่น C ยังไม่จบ — ย้ายจุด C ไปที่ปลายใหม่ แล้วเป้ากลับตัวจะคำนวณใหม่'
    : d.type === 'abc'
      ? n === 3
        ? 'ราคาวิ่งเลยจุด B ไปอีก แปลว่าคลื่น B ยังไม่จบ — ย้ายจุด B ไปปลายใหม่ (อาจกลายเป็น Flat)'
        : 'B ไปไกลเกิน 138% ของ A — ไม่ใช่การปรับฐาน แนวโน้มเดิมน่าจะกลับมาแล้ว'
      : diag && n === 4
        ? 'ราคาลงเลยปลายคลื่น 2 — Diagonal ใช้ไม่ได้ ลองนับใหม่'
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
        {d.type === 'elliott' && n === 4 && !diag && (
          <button
            className="flex min-h-9 items-center rounded-full bg-accent/15 px-3 text-xs font-semibold text-accent-ink"
            onClick={() => st.update(d.id, { type: 'abc' })}
          >
            ดูเป็น A–B–C
          </button>
        )}
        {moveLast && (
          <button
            className="flex min-h-9 items-center rounded-full bg-accent/15 px-3 text-xs font-semibold text-accent-ink"
            onClick={() => st.update(d.id, { points: [...d.points.slice(0, n - 1), { time: b.extreme.time, price: b.extreme.price }] })}
          >
            ย้ายจุด {lastLabel} ไป {fmtPrice(b.extreme.price)}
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
  const opts = { diagonal: kind === 'elliott' && d.variant === 'diagonal' };
  const w = analyzeWaves(
    kind,
    d.points.map((p) => p.price),
    opts,
  );
  const strong = w.targets.find((t) => t.strong);
  const broken = waveBreak(kind, d.points, bars(), opts);
  const st = useDrawings.getState();
  const show = { targets: d.show?.targets !== false, ratios: d.show?.ratios !== false, channel: d.show?.channel !== false };
  const toggleShow = (k: keyof typeof show) => st.update(d.id, { show: { ...show, [k]: !show[k] } });
  const done = (kind === 'elliott' && d.points.length === 6) || (kind === 'abc' && d.points.length === 4);
  const linked = useAlerts((s) => s.alerts.find((a) => a.drawingId === d.id && !a.deletedAt));
  // keep the alert on the break level as points move, the count is flipped or turned into A-B-C
  const want = w.invalid;
  const side = w.invalidSide > 0 ? 'up' : 'down';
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
    useDrawings.getState().update(d.id, { type: n.kind, variant: undefined, points: n.points.map((p) => ({ time: p.time, price: p.price })) });
    useDrawings.getState().setSuggestions({ ...sug, i });
  };
  return (
    <div className="absolute inset-x-2 top-[64px] z-10 rounded-xl bg-panel/95 px-3 py-2 text-sm shadow-lg ring-1 ring-line lg:right-auto lg:left-1/2 lg:w-[420px] lg:-translate-x-1/2">
      {sug && (
        <div className="-mt-0.5 mb-1 flex items-center gap-2 border-b border-line pb-1.5 text-xs text-muted">
          <span className="min-w-0 flex-1">
            ร่างจากแอป ลากจุดเพื่อปรับได้
            {sug.list[sug.i]?.reasons.length > 0 && <span className="block text-accent-ink">+ {sug.list[sug.i].reasons.join(' · ')}</span>}
          </span>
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
        <p className="flex items-center gap-2 text-up">
          <span className="min-w-0 flex-1">
            ✓ ผ่านกฎ · <span className="font-semibold">{PATTERN_TH[w.pattern]}</span>
          </span>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              w.confidence === 'high' ? 'bg-up/15 text-up' : w.confidence === 'mid' ? 'bg-yellow-500/15 text-yellow-500' : 'bg-panel2 text-muted'
            }`}
          >
            ความน่าจะเป็น{w.confidence === 'high' ? 'สูง' : w.confidence === 'mid' ? 'กลาง' : 'ต่ำ'}
          </span>
        </p>
      )}
      {!broken && !w.issues.length && w.notes.length > 0 && (
        <ul className="mt-0.5 space-y-0.5 text-xs text-yellow-500">
          {w.notes.map((x, i) => (
            <li key={i}>△ {x.text}</li>
          ))}
        </ul>
      )}
      {!broken && (w.canBeDiagonal || opts.diagonal) && (
        <div className="mt-1 flex items-center gap-2 text-xs text-muted">
          <span className="min-w-0 flex-1">
            {opts.diagonal ? 'นับเป็น Diagonal: คลื่น 4 ทับคลื่น 1 ได้ เส้นสองข้างบีบเข้าหากัน' : 'คลื่น 4 ทับคลื่น 1 แต่อาจเป็น Diagonal (ลิ่ม) ซึ่งทับได้'}
          </span>
          <button
            className="flex min-h-9 shrink-0 items-center rounded-full bg-accent/15 px-3 font-semibold text-accent-ink"
            onClick={() => st.update(d.id, { variant: opts.diagonal ? undefined : 'diagonal' })}
          >
            {opts.diagonal ? 'เป็นคลื่นปกติ' : 'ดูเป็น Diagonal'}
          </button>
        </div>
      )}
      {strong && !broken && show.targets && (
        <div className="mt-1 flex items-center gap-2">
          <span className="min-w-0 flex-1 text-muted">
            {w.next === 'กลับตัว' ? 'เป้ากลับตัวที่พบบ่อย' : `เป้าคลื่น ${w.next} ที่พบบ่อย`}{' '}
            <span className="num font-semibold text-fg">{fmtPrice(strong.price)}</span>
            <span className="num block text-xs">
              ช่วงที่ไปได้ {fmtPrice(Math.min(...w.targets.map((t) => t.price)))} – {fmtPrice(Math.max(...w.targets.map((t) => t.price)))}
            </span>
            {w.zone && (
              <span className="num block text-xs text-accent-ink">
                ◆ โซนน่าจับตา {fmtPrice(w.zone.lo)}
                {w.zone.hi - w.zone.lo > 1e-9 && `–${fmtPrice(w.zone.hi)}`} · {w.zone.why}
              </span>
            )}
          </span>
          <button
            className="flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-accent/15 px-3 text-xs font-semibold text-accent-ink"
            onClick={() => useUi.getState().open('alerts', { createPrice: strong.price })}
          >
            <Icon name="bell" size={14} /> เตือนที่เป้า
          </button>
        </div>
      )}
      {w.invalid != null && !broken && show.targets && (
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
      <div className="mt-1.5 flex items-center gap-1.5 border-t border-line pt-1.5">
        {(
          [
            ['targets', 'เป้า'],
            ['ratios', 'อัตราส่วน'],
            ['channel', 'Channel'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            className={`flex min-h-9 items-center rounded-full px-2.5 text-xs font-semibold ${show[k] ? 'bg-fg/10 text-fg' : 'text-muted line-through'}`}
            aria-pressed={show[k]}
            onClick={() => toggleShow(k)}
          >
            {label}
          </button>
        ))}
        {done && !broken && !w.issues.length && (
          <button
            className="ml-auto flex min-h-9 shrink-0 items-center rounded-full bg-accent px-3 text-xs font-semibold text-on-accent"
            onClick={() => st.continueFrom(d)}
          >
            นับต่อ {kind === 'elliott' ? 'A–B–C' : '1–5'} →
          </button>
        )}
      </div>
    </div>
  );
}

/** Long / short plan: the numbers, the size for the money at risk, and alerts at the target / stop. */
function PositionInfo({ d, bars }: { d: Drawing; bars: () => Candle[] }) {
  const risk = useSettings((s) => s.riskAmount);
  const kind = d.type as PositionKind;
  const [e, stp, tg] = d.points;
  const s = positionStats(kind, e.price, stp.price, tg.price, risk);
  const out = positionOutcome(kind, e.time, stp.time, e.price, stp.price, tg.price, bars());
  const st = useDrawings.getState();
  const alert = (price: number) => useUi.getState().open('alerts', { createPrice: price });
  const flip = () => {
    // mirror the stop and the target around the entry
    const m = (p: number) => 2 * e.price - p;
    st.update(d.id, { type: kind === 'long' ? 'short' : 'long', points: [e, { ...stp, price: m(stp.price) }, { ...tg, price: m(tg.price) }] });
  };
  const status = !s.valid
    ? { t: 'stop หรือเป้าอยู่ผิดฝั่งของจุดเข้า', c: 'text-down' }
    : out.result === 'target'
      ? { t: 'ราคาไปถึงเป้าแล้ว ✓', c: 'text-up' }
      : out.result === 'stop'
        ? { t: 'ราคาโดน stop ก่อนถึงเป้า', c: 'text-down' }
        : out.result === 'open'
          ? { t: 'ราคาผ่านจุดเข้าแล้ว ยังไม่ถึงเป้าหรือ stop', c: 'text-fg' }
          : { t: 'ราคายังไม่มาถึงจุดเข้า', c: 'text-muted' };
  return (
    <div className="absolute inset-x-2 top-[64px] z-10 space-y-2 rounded-xl bg-panel/95 px-3 py-2.5 text-sm shadow-lg ring-1 ring-line lg:right-auto lg:left-1/2 lg:w-[420px] lg:-translate-x-1/2">
      <div className="grid grid-cols-4 gap-1 text-center text-xs">
        <div>
          <span className="block text-muted">เข้า</span>
          <b className="num">{fmtPrice(e.price)}</b>
        </div>
        <div>
          <span className="block text-muted">Stop</span>
          <b className="num text-down">{fmtPrice(stp.price)}</b>
          <span className="num block text-[11px] text-down">−{s.riskPct.toFixed(2)}%</span>
        </div>
        <div>
          <span className="block text-muted">เป้า</span>
          <b className="num text-up">{fmtPrice(tg.price)}</b>
          <span className="num block text-[11px] text-up">+{s.rewardPct.toFixed(2)}%</span>
        </div>
        <div>
          <span className="block text-muted">R:R</span>
          <b className={`num text-base ${s.rr >= 2 ? 'text-up' : s.rr < 1 ? 'text-down' : ''}`}>{s.rr.toFixed(2)}</b>
        </div>
      </div>
      <p className={`text-xs ${status.c}`}>{status.t}</p>
      <div className="flex items-center gap-2 border-t border-line pt-2 text-xs">
        <label className="flex items-center gap-1.5 text-muted">
          ยอมเสีย $
          <input
            className="field num h-9 w-20 px-2 py-0 text-sm"
            inputMode="decimal"
            aria-label="เงินที่ยอมเสียต่อไม้ (ดอลลาร์)"
            value={risk || ''}
            onChange={(ev) => useSettings.getState().set({ riskAmount: Number(ev.target.value) || 0 })}
          />
        </label>
        {s.qty != null && (
          <span className="num min-w-0 flex-1 text-right">
            {kind === 'long' ? 'ซื้อ' : 'ขาย'} <b>{s.qty >= 100 ? Math.floor(s.qty).toLocaleString() : +s.qty.toPrecision(3)}</b> หน่วย · ใช้ ${Math.round(s.cost!).toLocaleString()} · ได้ ${Math.round(s.profit!).toLocaleString()}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button className="flex min-h-9 items-center gap-1 rounded-full bg-up/10 px-3 text-xs font-semibold text-up" onClick={() => alert(tg.price)}>
          <Icon name="bell" size={14} /> เตือนที่เป้า
        </button>
        <button className="flex min-h-9 items-center gap-1 rounded-full bg-down/10 px-3 text-xs font-semibold text-down" onClick={() => alert(stp.price)}>
          <Icon name="bell" size={14} /> เตือนที่ stop
        </button>
        <button className="ml-auto flex min-h-9 items-center rounded-full bg-fg/10 px-3 text-xs font-semibold" onClick={flip}>
          สลับเป็น {kind === 'long' ? 'Short' : 'Long'}
        </button>
      </div>
    </div>
  );
}

export const COLORS = ['#38bdf8', '#22c55e', '#ef4444', '#eab308', '#a855f7', '#f97316', '#e5e7eb'];

/** Small picture of a line style, for the style buttons */
function LineSample({ dash, width, color }: { dash?: Drawing['dash']; width?: Drawing['width']; color: string }) {
  const sw = width === 1 ? 1.2 : width === 3 ? 3.4 : 2;
  const da = dash === 'dashed' ? '6 4' : dash === 'dotted' ? '0.1 4.5' : undefined;
  return (
    <svg width="34" height="10" viewBox="0 0 34 10" aria-hidden>
      <line x1="3" y1="5" x2="31" y2="5" stroke={color} strokeWidth={sw} strokeDasharray={da} strokeLinecap={dash === 'dotted' ? 'round' : 'butt'} />
    </svg>
  );
}

function Seg<T>({ items, value, onPick }: { items: { v: T; label: ReactNode; aria: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="flex flex-1 gap-1 rounded-lg bg-panel2 p-0.5">
      {items.map((it) => (
        <button
          key={it.aria}
          aria-label={it.aria}
          aria-pressed={it.v === value}
          className={`flex min-h-10 flex-1 items-center justify-center rounded-md px-1 text-xs font-semibold ${it.v === value ? 'bg-panel text-fg shadow ring-1 ring-line' : 'text-muted'}`}
          onClick={() => onPick(it.v)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Colour, line style and thickness for any drawing; label format and rings for wave counts. */
function StylePanel({ d }: { d: Drawing }) {
  const st = useDrawings.getState();
  const set = (p: Partial<Drawing>) => st.update(d.id, p);
  const wave = d.type === 'elliott' || d.type === 'abc';
  const kind = d.type === 'abc' ? 'abc' : 'elliott';
  const sample = (style: Drawing['labels']) =>
    [1, 2, 3].map((i) => waveLabel(kind, i, style === undefined ? 'num' : style)).join(' ');
  return (
    <div className="absolute inset-x-2 top-[64px] z-10 space-y-2 rounded-xl bg-panel/95 px-3 py-2.5 text-sm shadow-lg ring-1 ring-line lg:right-auto lg:left-1/2 lg:w-[380px] lg:-translate-x-1/2">
      <div className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto">
        {COLORS.map((c) => (
          <button key={c} className="tap flex shrink-0 items-center justify-center" onClick={() => set({ color: c })} aria-label={`สี ${c}`}>
            <span className={`h-6 w-6 rounded-full ${d.color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel' : ''}`} style={{ background: c }} />
          </button>
        ))}
      </div>
      {d.type === 'text' && (
        <textarea
          className="field min-h-[64px] w-full resize-y text-sm"
          aria-label="ข้อความบนกราฟ"
          value={d.text ?? ''}
          // computer: type straight away; a phone waits for a tap (no keyboard popping up by itself)
          autoFocus={window.matchMedia('(pointer: fine)').matches}
          onFocus={(e) => {
            st.checkpoint([d.id]);
            e.currentTarget.select();
          }}
          onChange={(e) => st.update(d.id, { text: e.target.value }, { silent: true })}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
              e.stopPropagation();
              st.setStyling(false);
            }
          }}
          placeholder="พิมพ์ข้อความ (Enter = ขึ้นบรรทัดใหม่)"
        />
      )}
      <div className={`flex items-center gap-2 ${d.type === 'text' ? 'hidden' : ''}`}>
        <span className="w-12 shrink-0 text-xs text-muted">เส้น</span>
        <Seg<Drawing['dash']>
          value={d.dash}
          onPick={(v) => set({ dash: v })}
          items={[
            { v: undefined, aria: 'เส้นทึบ', label: <LineSample color="currentColor" /> },
            { v: 'dashed', aria: 'เส้นประ', label: <LineSample dash="dashed" color="currentColor" /> },
            { v: 'dotted', aria: 'เส้นจุด', label: <LineSample dash="dotted" color="currentColor" /> },
          ]}
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="w-12 shrink-0 text-xs text-muted">{d.type === 'text' ? 'ขนาด' : 'ความหนา'}</span>
        <Seg<Drawing['width']>
          value={d.width}
          onPick={(v) => set({ width: v })}
          items={
            d.type === 'text'
              ? [
                  { v: 1, aria: 'ตัวเล็ก', label: 'เล็ก' },
                  { v: undefined, aria: 'ตัวปกติ', label: 'ปกติ' },
                  { v: 3, aria: 'ตัวใหญ่', label: 'ใหญ่' },
                ]
              : [
                  { v: 1, aria: 'บาง', label: 'บาง' },
                  { v: undefined, aria: 'ปกติ', label: 'ปกติ' },
                  { v: 3, aria: 'หนา', label: 'หนา' },
                ]
          }
        />
      </div>
      {wave && (
        <>
          <div className="flex items-center gap-2">
            <span className="w-12 shrink-0 text-xs text-muted">ป้ายคลื่น</span>
            <Seg<Drawing['labels']>
              value={d.labels}
              onPick={(v) => set({ labels: v })}
              items={[
                { v: undefined, aria: 'ป้ายแบบตัวเลข', label: sample(undefined) },
                { v: 'minor', aria: 'ป้ายแบบตัวเล็ก', label: sample('minor') },
                { v: 'paren', aria: 'ป้ายแบบวงเล็บ', label: sample('paren') },
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-12 shrink-0 text-xs text-muted">วงกลม</span>
            <Seg
              value={!!d.noRing}
              onPick={(v) => set({ noRing: v || undefined })}
              items={[
                {
                  v: false,
                  aria: 'มีวงกลม',
                  label: (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full px-1 ring-[1.5px]" style={{ color: d.color }}>
                      {waveLabel(kind, 1, d.labels)}
                    </span>
                  ),
                },
                { v: true, aria: 'ไม่มีวงกลม', label: <span style={{ color: d.color }}>{waveLabel(kind, 1, d.labels)}</span> },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}

export function DrawingToolbar({ bars }: { bars: () => Candle[]; tick?: number }) {
  const id = useDrawings((s) => s.selectedId);
  const d = useDrawings((s) => s.drawings.find((x) => x.id === s.selectedId));
  const linked = useAlerts((s) => s.alerts.find((a) => a.drawingId === id && !a.deletedAt));
  const [ask, setAsk] = useState(false);
  const styling = useDrawings((s) => s.styling);
  const setStyling = useDrawings((s) => s.setStyling);
  if (!d) return null;
  const st = useDrawings.getState();

  const wave = d.type === 'elliott' || d.type === 'abc';
  return (
    <>
      {styling ? <StylePanel d={d} /> : wave ? <WaveInfo d={d} bars={bars} /> : (d.type === 'long' || d.type === 'short') && <PositionInfo d={d} bars={bars} />}
      {/* computer: a compact bar floating at the top centre, like desktop chart apps */}
      <div className="absolute inset-x-2 top-2 z-10 flex items-center gap-1 rounded-xl bg-panel/95 p-1 shadow-lg ring-1 ring-line lg:right-auto lg:left-1/2 lg:-translate-x-1/2">
        <button
          className={`flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-xs font-semibold ${styling ? 'bg-accent/15 text-accent-ink' : ''}`}
          aria-label="รูปแบบเส้น"
          aria-expanded={styling}
          onClick={() => setStyling(!styling)}
        >
          <span className="h-5 w-5 shrink-0 rounded-full ring-1 ring-line" style={{ background: d.color }} />
          <span className="hidden min-[360px]:inline">
            <LineSample dash={d.dash} width={d.width} color={d.color} />
          </span>
          รูปแบบ
        </button>
        <div className="flex-1 lg:hidden" />
        <span className="mx-0.5 hidden h-6 w-px bg-line lg:block" />
        {(d.type === 'hline' || d.type === 'trend' || d.type === 'ray') && (
          <button
            className={`tap flex items-center justify-center rounded-lg ${linked ? 'text-yellow-500' : ''}`}
            aria-label={d.type === 'hline' ? 'ตั้งเตือนที่เส้นนี้' : 'เตือนเมื่อราคาตัดเส้นนี้'}
            title={d.type === 'hline' ? 'ตั้งเตือนที่เส้นนี้' : 'เตือนเมื่อราคาตัดเส้นนี้'}
            onClick={() => useUi.getState().open('alerts', { createFromDrawing: d.id })}
          >
            <Icon name="bell" />
          </button>
        )}
        <button
          className="tap flex items-center justify-center rounded-lg"
          aria-label="ซ่อนเส้นนี้"
          onClick={() => {
            st.update(d.id, { off: true });
            st.select(null);
            toast('ซ่อนเส้นแล้ว — แตะ "แสดงเส้นที่ซ่อน" บนกราฟเพื่อเปิดกลับ', 'info', 2500);
          }}
        >
          <Icon name="eyeOff" />
        </button>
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
