import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useDrawings } from '../../../store/drawingStore';
import { useAlerts } from '../../../store/alertStore';
import { toast, useUi } from '../../../store/uiStore';
import { Icon } from '../../common/Icon';
import { Confirm } from '../../layout/BottomSheet';
import {
  analyzeWaves,
  drawingWaveOpts,
  waveName,
  comboIssue,
  COMBO_TH,
  DEGREES,
  degreeOf,
  endWave,
  PATTERN_TH,
  WAVE_LABEL_STYLES,
  WAVE_LABELS,
  waveBreak,
  waveLabel,
  waveRunOn,
  type ComboPart,
  type WaveBreak,
  type WaveKind,
  isWaveType,
} from '../../../lib/elliott';
import { fmtPrice } from '../../../lib/format';
import { positionOutcome, positionStats, type PositionKind } from '../../../lib/position';
import { useSettings } from '../../../store/settingsStore';
import type { Candle, Drawing } from '../../../types';
import { TEXT_ON } from './DrawingsPrimitive';

/**
 * The info / style strip of a selected drawing: low and wide along the bottom of the chart, above the
 * time axis and clear of the attribution logo in the bottom-left corner. Long explanations sit behind "รายละเอียด".
 */
/** The style button (start of the strip) and the line's actions (end), filled in by DrawingToolbar. */
const DockSlots = createContext<{ lead: ReactNode; actions: ReactNode }>({ lead: null, actions: null });

function Dock({ children, details }: { children?: ReactNode; details?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { lead, actions } = useContext(DockSlots);
  return (
    <div className="absolute inset-x-2 bottom-[66px] z-10 rounded-xl bg-panel/95 px-2 py-1.5 text-[12px] shadow-lg ring-1 ring-line lg:bottom-9 lg:left-[58px] lg:right-[76px] lg:mx-auto lg:w-fit lg:max-w-[calc(100%-134px)]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {lead}
        {children && <Sep />}
        {children}
        {details && (
          <button className={`act-sm ${open ? 'bg-fg/10 text-fg' : 'text-muted'}`} aria-expanded={open} onClick={() => setOpen(!open)}>
            รายละเอียด <Icon name="chevron" size={12} className={open ? 'rotate-180' : undefined} />
          </button>
        )}
        <div className="ml-auto flex items-center gap-0.5 lg:ml-1 lg:border-l lg:border-line lg:pl-1.5">{actions}</div>
      </div>
      {open && details && <div className="mt-1.5 space-y-0.5 border-t border-line pt-1.5 text-[11.5px] text-muted">{details}</div>}
    </div>
  );
}

/** status dot instead of tick / cross characters */
const Dot = ({ c }: { c: string }) => <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${c}`} aria-hidden />;

/** thin divider between groups in the strip (computer only: on a phone groups wrap) */
const Sep = () => <span className="hidden h-4 w-px bg-line lg:block" />;

/** What a broken count most likely means, and the fixes worth trying. */
function brokenParts(d: Drawing, b: WaveBreak) {
  const st = useDrawings.getState();
  const n = d.points.length;
  const kind = d.type as WaveKind;
  // a finished correction whose last wave is still running ("C ยังไม่จบ")
  const end = endWave(kind, n);
  const diag = kind === 'elliott' && d.variant === 'diagonal';
  // the last point simply isn't the end yet: move it to the new extreme
  const moveLast = (kind === 'elliott' && n === 5) || (kind === 'abc' && n >= 3) || (kind === 'wxy' && n >= 3);
  const lastLabel = WAVE_LABELS[kind][n - 1];
  const why = end
    ? `ราคาไปต่อเลยจุด ${end} แปลว่าคลื่น ${end} ยังไม่จบ — ย้ายจุด ${end} ไปที่ปลายใหม่ แล้วเป้ากลับตัวจะคำนวณใหม่`
    : kind === 'triangle'
      ? `ราคาผ่านปลายคลื่น ${WAVE_LABELS.triangle[n === 6 ? 3 : n - 2]} — ไม่ใช่ Triangle บีบแล้ว อาจเป็น Triangle ขยาย หรือการปรับฐานจบแล้วและราคาไปต่อ`
      : kind === 'wxy'
        ? n === 2
          ? 'X ไปไกลเกิน 138% ของ W — ไม่ใช่คลื่นผสม แนวโน้มเดิมน่าจะกลับมาแล้ว'
          : 'ราคาวิ่งเลยจุด X ไปอีก แปลว่าคลื่น X ยังไม่จบ — ย้ายจุด X ไปปลายใหม่'
        : kind === 'abc'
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
  const head = (
    <span className="flex items-center gap-1.5 font-semibold text-down">
      <Dot c="bg-down" />
      หลุด <span className="num">{fmtPrice(b.level)}</span> แล้ว · {end ? `${end} ยังวิ่งต่อ` : 'นับนี้ใช้ไม่ได้'}
    </span>
  );
  const actions = (
    <>
      {kind === 'elliott' && n === 4 && !diag && (
        <button className="act-sm bg-accent/15 text-accent-ink" onClick={() => st.update(d.id, { type: 'abc' })}>
          ดูเป็น A–B–C
        </button>
      )}
      {moveLast && (
        <button
          className="act-sm bg-accent/15 text-accent-ink"
          onClick={() => st.update(d.id, { points: [...d.points.slice(0, n - 1), { time: b.extreme.time, price: b.extreme.price }] })}
        >
          ย้ายจุด {lastLabel} ไป <span className="num">{fmtPrice(b.extreme.price)}</span>
        </button>
      )}
      <button
        className="act-sm bg-fg/10 text-fg"
        onClick={() => {
          st.select(null);
          st.requestSuggest(d.points[0].time);
        }}
      >
        ให้แอปช่วยนับใหม่
      </button>
    </>
  );
  return { head, actions, why };
}

/** The alert that follows a wave count: fires when price crosses the level that breaks it. */
const waveAlert = (id: string) => useAlerts.getState().alerts.find((a) => a.drawingId === id && !a.deletedAt);

function WaveInfo({ d, bars }: { d: Drawing; bars: () => Candle[] }) {
  const kind = d.type as WaveKind;
  const n = d.points.length;
  const opts = drawingWaveOpts(d);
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
  const end = endWave(kind, n);
  // a finished count that can be carried on: 1-5 → A-B-C, A-B-C / W-X-Y → a new 1-5
  const done = (kind === 'elliott' && n === 6) || (kind === 'abc' && n === 4) || !!(kind === 'wxy' && end);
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
      note: end ? `ราคาผ่านจุด ${end} — คลื่น ${end} ยังไม่จบ` : 'การนับคลื่น Elliott หลุด — ลองนับใหม่',
      drawingId: d.id,
    });
    toast(`จะเตือนเมื่อราคา${side === 'down' ? 'ลง' : 'ขึ้น'}ผ่าน ${fmtPrice(want)} · ย้ายจุดแล้วราคาเตือนย้ายตาม`, 'success', 2600);
  };
  const sug = useDrawings((s) => (s.suggestions?.id === d.id ? s.suggestions : null));
  const flip = () => {
    if (!sug) return;
    const i = (sug.i + 1) % sug.list.length;
    const n = sug.list[i];
    useDrawings.getState().update(d.id, { type: n.kind, variant: n.variant, points: n.points.map((p) => ({ time: p.time, price: p.price })) });
    useDrawings.getState().setSuggestions({ ...sug, i });
  };
  const br = broken ? brokenParts(d, broken) : null;
  // the last wave went on past its point: it isn't over yet
  const runOn = broken ? null : waveRunOn(kind, d.points, bars(), opts);
  const runLabel = runOn ? waveLabel(kind, n - 1, d.labels) : '';
  const moveRun = () => runOn && st.update(d.id, { points: [...d.points.slice(0, n - 1), { time: runOn.time, price: runOn.price }] });
  const reasons = sug?.list[sug.i]?.reasons ?? [];
  const diagHint = !broken && (w.canBeDiagonal || opts.diagonal);
  const conf = w.confidence === 'high' ? 'สูง' : w.confidence === 'mid' ? 'กลาง' : 'ต่ำ';
  // W-X-Y: what W / Y / Z are made of (the user's pick, else a guess from the pattern)
  const slots = kind === 'wxy' ? (n > 4 ? 3 : n > 2 ? 2 : 0) : 0;
  const guess: ComboPart = w.pattern === 'doubleZigzag' || w.pattern === 'tripleZigzag' ? 'zigzag' : 'flat';
  const parts: ComboPart[] = Array.from({ length: slots }, (_, i) => d.parts?.[i] ?? guess);
  const setPart = (i: number, v: ComboPart) => st.update(d.id, { parts: parts.map((x, j) => (j === i ? v : x)) });
  const combo = slots ? comboIssue(parts) : null;
  const fmtDay = (t: number) => new Date(t * 1000).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
  const nextName = w.next === 'กลับตัว' ? 'เป้ากลับตัว' : w.next === 'พุ่งออก' ? 'เป้าพุ่งออก' : `เป้า ${w.next}`;

  const details = (
    <>
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <span className="mr-0.5">แสดงบนกราฟ</span>
        {(
          [
            ['targets', 'เป้า'],
            ['ratios', 'อัตราส่วน'],
            ['channel', 'Channel'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} className={`act-sm ${show[k] ? 'bg-accent/15 text-accent-ink' : 'text-muted ring-1 ring-line ring-inset'}`} aria-pressed={show[k]} onClick={() => toggleShow(k)}>
            {label}
          </button>
        ))}
      </div>
      {slots > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
          <span>แต่ละส่วนคือ{!d.parts && <span className="text-muted/70"> (เดาให้)</span>}</span>
          {parts.map((v, i) => (
            <span key={i} className="flex items-center gap-1">
              <b className="text-fg">{waveLabel('wxy', [1, 3, 5][i], d.labels)}</b>
              <Seg<ComboPart>
                value={v}
                onPick={(x) => setPart(i, x)}
                items={(['zigzag', 'flat', 'triangle'] as ComboPart[])
                  // a triangle can only come last
                  .filter((x) => x !== 'triangle' || i === slots - 1)
                  .map((x) => ({ v: x, aria: COMBO_TH[x], label: COMBO_TH[x] }))}
              />
            </span>
          ))}
        </div>
      )}
      {combo && (
        <p className="flex items-baseline gap-1.5 text-down">
          <Dot c="bg-down -translate-y-px" />
          {combo}
        </p>
      )}
      <p>
        โครงสร้างย่อย <b className="num text-fg">{w.structure}</b>
        <span className="text-muted/80"> — 5 = แบ่งย่อยเป็น 5 คลื่น · 3 = แบ่งย่อยเป็น 3 คลื่น</span>
      </p>
      {!broken &&
        w.facts.map((x, i) => (
          <p key={`f${i}`} className="flex items-baseline gap-1.5">
            <Dot c="bg-accent -translate-y-px" />
            {x}
          </p>
        ))}
      {!broken && w.cap != null && (
        <p className="num">
          คลื่น 5 ไม่ควรเกิน <b className="text-fg">{fmtPrice(w.cap)}</b>
        </p>
      )}
      {!broken && w.timeTargets.length > 0 && w.next && (
        <p className="num">
          จังหวะเวลา: คลื่น {w.next} อาจจบราว {fmtDay(w.timeTargets[0].time)} – {fmtDay(w.timeTargets[w.timeTargets.length - 1].time)}
          <span className="text-muted/80"> (เส้นประแนวตั้ง = 1.0 เท่าของเวลาคลื่นอ้างอิง)</span>
        </p>
      )}
      {sug && <p>ร่างจากแอป ลากจุดเพื่อปรับได้{reasons.length > 0 && <span className="text-accent-ink"> · + {reasons.join(' · ')}</span>}</p>}
      {br && <p>{br.why}</p>}
      {runOn && (
        <p className="flex items-baseline gap-1.5 text-yellow-500">
          <Dot c="bg-yellow-500 -translate-y-px" />
          ราคาไปเลยจุด {runLabel} แล้ว ({fmtPrice(runOn.price)}) — คลื่น {runLabel} น่าจะยังไม่จบ ย้ายจุดไปปลายใหม่ แล้วเป้ากับจุดนับผิดจะคำนวณใหม่
        </p>
      )}
      {!broken &&
        w.issues.map((i) => (
          <p key={i.wave} className="flex items-baseline gap-1.5 text-down">
            <Dot c="bg-down -translate-y-px" />
            {i.text}
          </p>
        ))}
      {!broken &&
        !w.issues.length &&
        w.notes.map((x, i) => (
          <p key={i} className="flex items-baseline gap-1.5 text-yellow-500">
            <Dot c="bg-yellow-500 -translate-y-px" />
            {x.text}
          </p>
        ))}
      {diagHint && <p>{opts.diagonal ? 'นับเป็น Diagonal: คลื่น 4 ทับคลื่น 1 ได้ เส้นสองข้างบีบเข้าหากัน' : 'คลื่น 4 ทับคลื่น 1 แต่อาจเป็น Diagonal (ลิ่ม) ซึ่งทับได้'}</p>}
      {strong && !broken && (
        <p className="num">
          ช่วงเป้าที่ไปได้ {fmtPrice(Math.min(...w.targets.map((t) => t.price)))} – {fmtPrice(Math.max(...w.targets.map((t) => t.price)))}
          {w.zone && (
            <span className="text-accent-ink">
              {' '}
              · โซนน่าจับตา {fmtPrice(w.zone.lo)}
              {w.zone.hi - w.zone.lo > 1e-9 && `–${fmtPrice(w.zone.hi)}`} · {w.zone.why}
            </span>
          )}
        </p>
      )}
    </>
  );

  return (
    <Dock details={details}>
      {/* status */}
      {br ? (
        br.head
      ) : w.issues.length ? (
        <span className="flex min-w-0 max-w-[18rem] items-center gap-1.5 font-semibold text-down" title={w.issues.map((i) => i.text).join('\n')}>
          <Dot c="bg-down" />
          <span className="truncate">{w.issues[0].text}</span>
          {w.issues.length > 1 && <span className="shrink-0 font-normal">+{w.issues.length - 1}</span>}
        </span>
      ) : (
        <span className="flex items-center gap-1.5 font-semibold text-up">
          <Dot c="bg-up" />
          <span title={PATTERN_TH[w.pattern]}>{waveName(kind, w, { ...opts, parts: d.parts ? parts : undefined })}</span>
          <span
            className={`rounded-full px-1.5 py-px text-[10.5px] ${w.confidence === 'high' ? 'bg-up/15 text-up' : w.confidence === 'mid' ? 'bg-yellow-500/15 text-yellow-500' : 'bg-panel2 text-muted'}`}
            title="ความน่าจะเป็นของการนับนี้"
          >
            {conf}
          </span>
          {w.notes.length > 0 && (
            <span className="rounded-full bg-yellow-500/10 px-1.5 py-px text-[10.5px] text-yellow-500" title={w.notes.map((x) => x.text).join('\n')}>
              หมายเหตุ {w.notes.length}
            </span>
          )}
        </span>
      )}
      {br?.actions}
      {runOn && (
        <button className="act-sm bg-yellow-500/15 text-yellow-500" onClick={moveRun} title={`คลื่น ${runLabel} ยังวิ่งต่อ — ย้ายจุดไปปลายใหม่`}>
          {runLabel} ยังวิ่ง · ย้ายไป <span className="num">{fmtPrice(runOn.price)}</span>
        </button>
      )}
      {opts.diagonal && !broken && (
        <Seg<'leading' | 'ending' | undefined>
          value={d.role}
          onPick={(v) => st.update(d.id, { role: v === d.role ? undefined : v })}
          items={[
            { v: 'leading', aria: 'Leading: คลื่น 1 หรือ A', label: 'Leading' },
            { v: 'ending', aria: 'Ending: คลื่น 5 หรือ C', label: 'Ending' },
          ]}
        />
      )}
      {diagHint && (
        <button className="act-sm bg-accent/15 text-accent-ink" onClick={() => st.update(d.id, { variant: opts.diagonal ? undefined : 'diagonal' })}>
          {opts.diagonal ? 'เป็นคลื่นปกติ' : 'ดูเป็น Diagonal'}
        </button>
      )}
      {strong && !broken && show.targets && (
        <>
          <Sep />
          <span className="text-muted">
            {nextName} <b className="num text-fg">{fmtPrice(strong.price)}</b>
          </span>
          <button className="act-sm act-icon bg-accent/15 text-accent-ink" aria-label="เตือนที่เป้า" title="เตือนที่เป้า" onClick={() => useUi.getState().open('alerts', { createPrice: strong.price })}>
            <Icon name="bell" size={13} />
          </button>
        </>
      )}
      {w.invalid != null && !broken && show.targets && (
        <>
          <Sep />
          <span className="text-muted">
            {end ? `${end} ยังไม่จบถ้าผ่าน` : 'ผิดถ้าผ่าน'} <b className="num text-down">{fmtPrice(w.invalid)}</b>
          </span>
          <button
            className={`act-sm act-icon ${linked ? 'bg-down text-white' : 'bg-down/10 text-down'}`}
            aria-pressed={!!linked}
            aria-label={linked ? 'เตือนถ้าหลุดอยู่ — แตะเพื่อยกเลิก' : 'เตือนถ้าหลุด'}
            title={linked ? 'เตือนอยู่ — คลิกเพื่อยกเลิก' : 'เตือนถ้าหลุด'}
            onClick={toggleAlert}
          >
            <Icon name="bell" size={13} />
          </button>
        </>
      )}
      <Sep />
      {sug && sug.list.length > 1 && (
        <button className="act-sm bg-fg/10 text-fg" onClick={flip}>
          แบบอื่น <span className="num text-muted">{sug.i + 1}/{sug.list.length}</span>
        </button>
      )}
      {done && !broken && !w.issues.length && (
        <button className="act-sm bg-accent text-on-accent" onClick={() => st.continueFrom(d)}>
          นับต่อ {kind === 'elliott' ? 'A–B–C' : '1–5'} <Icon name="next" size={12} />
        </button>
      )}
    </Dock>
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
    ? { t: 'stop/เป้าผิดฝั่ง', c: 'text-down' }
    : out.result === 'target'
      ? { t: 'ถึงเป้าแล้ว', c: 'text-up' }
      : out.result === 'stop'
        ? { t: 'โดน stop', c: 'text-down' }
        : out.result === 'open'
          ? { t: 'เข้าแล้ว รอผล', c: 'text-fg' }
          : { t: 'ยังไม่ถึงจุดเข้า', c: 'text-muted' };
  return (
    <Dock>
      <span className={`font-semibold ${kind === 'long' ? 'text-up' : 'text-down'}`}>{kind === 'long' ? 'Long' : 'Short'}</span>
      <span className="num text-muted">
        เข้า <b className="text-fg">{fmtPrice(e.price)}</b>
      </span>
      <span className="num text-muted">
        Stop <b className="text-down">{fmtPrice(stp.price)}</b> <span className="text-down">−{s.riskPct.toFixed(2)}%</span>
      </span>
      <span className="num text-muted">
        เป้า <b className="text-up">{fmtPrice(tg.price)}</b> <span className="text-up">+{s.rewardPct.toFixed(2)}%</span>
      </span>
      <span className="num text-muted">
        R:R <b className={s.rr >= 2 ? 'text-up' : s.rr < 1 ? 'text-down' : 'text-fg'}>{s.rr.toFixed(2)}</b>
      </span>
      <span className={status.c}>· {status.t}</span>
      <Sep />
      <label className="flex items-center gap-1 text-muted">
        ยอมเสีย $
        <input
          className="field num h-8 w-16 rounded-lg px-1.5 py-0 text-[12px] lg:h-7"
          inputMode="decimal"
          aria-label="เงินที่ยอมเสียต่อไม้ (ดอลลาร์)"
          value={risk || ''}
          onChange={(ev) => useSettings.getState().set({ riskAmount: Number(ev.target.value) || 0 })}
        />
      </label>
      {s.qty != null && (
        <span className="num text-muted" title={`ใช้ $${Math.round(s.cost!).toLocaleString()} · ได้ $${Math.round(s.profit!).toLocaleString()} ถ้าถึงเป้า`}>
          {kind === 'long' ? 'ซื้อ' : 'ขาย'} <b className="text-fg">{s.qty >= 100 ? Math.floor(s.qty).toLocaleString() : +s.qty.toPrecision(3)}</b> หน่วย · ใช้ $
          {Math.round(s.cost!).toLocaleString()}
        </span>
      )}
      <Sep />
      <button className="act-sm bg-up/10 text-up" onClick={() => alert(tg.price)}>
        <Icon name="bell" size={13} /> เป้า
      </button>
      <button className="act-sm bg-down/10 text-down" onClick={() => alert(stp.price)}>
        <Icon name="bell" size={13} /> stop
      </button>
      <button className="act-sm bg-fg/10 text-fg" onClick={flip}>
        สลับเป็น {kind === 'long' ? 'Short' : 'Long'}
      </button>
    </Dock>
  );
}

export const COLORS = ['#38bdf8', '#22c55e', '#ef4444', '#eab308', '#a855f7', '#f97316', '#e5e7eb'];

/** Small picture of a line style, for the style buttons */
function LineSample({ dash, width, color }: { dash?: Drawing['dash']; width?: Drawing['width']; color: string }) {
  const sw = width === 1 ? 1.2 : width === 3 ? 3.4 : 2;
  const da = dash === 'dashed' || dash === 'none' ? '6 4' : dash === 'dotted' ? '0.1 4.5' : undefined;
  return (
    <svg width="26" height="10" viewBox="0 0 34 10" aria-hidden opacity={dash === 'none' ? 0.3 : undefined}>
      <line x1="3" y1="5" x2="31" y2="5" stroke={color} strokeWidth={sw} strokeDasharray={da} strokeLinecap={dash === 'dotted' ? 'round' : 'butt'} />
    </svg>
  );
}

function Seg<T>({ items, value, onPick }: { items: { v: T; label: ReactNode; aria: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <div className="flex gap-0.5 rounded-lg bg-panel2 p-0.5">
      {items.map((it) => (
        <button
          key={it.aria}
          aria-label={it.aria}
          aria-pressed={it.v === value}
          title={it.aria}
          className={`flex h-8 min-w-9 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold lg:h-7 ${it.v === value ? 'bg-panel text-fg shadow ring-1 ring-line' : 'text-muted'}`}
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
  const wave = isWaveType(d.type);
  const kind: WaveKind = isWaveType(d.type) ? d.type : 'elliott';
  const deg = degreeOf(d.labels, d.noRing);
  return (
    <Dock>
      {(d.type === 'text' || TEXT_ON.has(d.type)) && (
        <textarea
          className="field min-h-8 w-full resize-y rounded-lg px-2 py-1 text-[13px] lg:w-64"
          rows={1}
          aria-label="ข้อความบนกราฟ"
          value={d.text ?? ''}
          // computer: type straight away; a phone waits for a tap (no keyboard popping up by itself)
          autoFocus={d.type === 'text' && window.matchMedia('(pointer: fine)').matches}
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
          placeholder={d.type === 'text' ? 'พิมพ์ข้อความ (Enter = ขึ้นบรรทัดใหม่)' : 'ข้อความบนเส้น (ไม่ใส่ก็ได้)'}
        />
      )}
      <div className="flex items-center">
        {COLORS.map((c) => (
          <button key={c} className="flex h-8 w-7 shrink-0 items-center justify-center lg:h-7" onClick={() => set({ color: c })} aria-label={`สี ${c}`} title="สี">
            <span className={`h-4.5 w-4.5 rounded-full ${d.color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-panel' : ''}`} style={{ background: c }} />
          </button>
        ))}
      </div>
      {d.type !== 'text' && (
        <>
          <Sep />
          <Seg<Drawing['dash']>
            value={d.dash}
            onPick={(v) => set({ dash: v })}
            items={[
              { v: undefined, aria: 'เส้นทึบ', label: <LineSample color="currentColor" /> },
              { v: 'dashed', aria: 'เส้นประ', label: <LineSample dash="dashed" color="currentColor" /> },
              { v: 'dotted', aria: 'เส้นจุด', label: <LineSample dash="dotted" color="currentColor" /> },
              ...(wave ? [{ v: 'none' as const, aria: 'ไม่มีเส้น (เหลือแต่ป้ายคลื่น)', label: 'ไม่มีเส้น' }] : []),
            ]}
          />
        </>
      )}
      <Sep />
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
                { v: 1, aria: 'บาง', label: <LineSample width={1} color="currentColor" /> },
                { v: undefined, aria: 'ปกติ', label: <LineSample color="currentColor" /> },
                { v: 3, aria: 'หนา', label: <LineSample width={3} color="currentColor" /> },
              ]
        }
      />
      {wave && (
        <>
          <Sep />
          <label className="flex items-center gap-1 text-muted">
            ระดับ
            <select
              className="field h-8 w-auto! max-w-[11rem] rounded-lg px-1.5 py-0 lg:h-7 lg:text-[12px]!"
              aria-label="ระดับคลื่น (degree)"
              value={deg}
              onChange={(e) => {
                const x = DEGREES[Number(e.target.value)];
                if (x) set({ labels: x.labels === 'num' ? undefined : x.labels, noRing: x.ring ? undefined : true });
              }}
            >
              {deg < 0 && <option value={-1}>กำหนดเอง</option>}
              {DEGREES.map((x, i) => (
                <option key={x.en} value={i}>
                  {x.en} {waveLabel('elliott', 1, x.labels)} {waveLabel('abc', 1, x.labels)}
                  {x.ring ? ' วง' : ''} — {x.th}
                </option>
              ))}
            </select>
          </label>
          <select
            className="field h-8 w-auto! max-w-[11rem] rounded-lg px-1.5 py-0 lg:h-7 lg:text-[12px]!"
            aria-label="รูปแบบป้ายคลื่น"
            title="รูปแบบป้ายคลื่น"
            value={d.labels ?? 'num'}
            onChange={(e) => {
              const v = e.target.value as NonNullable<Drawing['labels']> | 'num';
              set({ labels: v === 'num' ? undefined : v });
            }}
          >
            {WAVE_LABEL_STYLES.map(([v, motive, corr]) => (
              <option key={v} value={v}>
                {kind === 'elliott' ? motive : corr}
              </option>
            ))}
          </select>
          <Seg
            value={!!d.noRing}
            onPick={(v) => set({ noRing: v || undefined })}
            items={[
              {
                v: false,
                aria: 'มีวงกลม',
                label: (
                  <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-0.5 text-[10px] ring-[1.5px]" style={{ color: d.color }}>
                    {waveLabel(kind, 1, d.labels)}
                  </span>
                ),
              },
              { v: true, aria: 'ไม่มีวงกลม', label: <span style={{ color: d.color }}>{waveLabel(kind, 1, d.labels)}</span> },
            ]}
          />
        </>
      )}
    </Dock>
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

  const wave = isWaveType(d.type);
  const icon = 'act-sm act-icon text-fg hover:bg-panel2';
  const lead = (
    <button
      className={`act-sm gap-1.5 ${styling ? 'bg-accent/15 text-accent-ink' : 'bg-fg/10 text-fg'}`}
      aria-label="รูปแบบเส้น"
      aria-expanded={styling}
      onClick={() => setStyling(!styling)}
    >
      <span className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-line" style={{ background: d.color }} />
      <LineSample dash={d.dash} width={d.width} color={d.color} />
      รูปแบบ
    </button>
  );
  const actions = (
    <>
      {(d.type === 'hline' || d.type === 'trend' || d.type === 'ray') && (
        <button
          className={`${icon} ${linked ? 'text-yellow-500' : ''}`}
          aria-label={d.type === 'hline' ? 'ตั้งเตือนที่เส้นนี้' : 'เตือนเมื่อราคาตัดเส้นนี้'}
          title={d.type === 'hline' ? 'ตั้งเตือนที่เส้นนี้' : 'เตือนเมื่อราคาตัดเส้นนี้'}
          onClick={() => useUi.getState().open('alerts', { createFromDrawing: d.id })}
        >
          <Icon name="bell" size={16} />
        </button>
      )}
      <button
        className={icon}
        aria-label="ซ่อนเส้นนี้"
        title="ซ่อนเส้นนี้"
        onClick={() => {
          st.update(d.id, { off: true });
          st.select(null);
          toast('ซ่อนเส้นแล้ว — แตะ "แสดงเส้นที่ซ่อน" บนกราฟเพื่อเปิดกลับ', 'info', 2500);
        }}
      >
        <Icon name="eyeOff" size={16} />
      </button>
      <button className={`${icon} ${d.locked ? 'bg-accent/15 !text-accent-ink' : ''}`} aria-label="ล็อก" aria-pressed={!!d.locked} title={d.locked ? 'ปลดล็อก' : 'ล็อก'} onClick={() => st.update(d.id, { locked: !d.locked })}>
        <Icon name="lock" size={16} />
      </button>
      <button className={`${icon} !text-down`} aria-label="ลบ" title="ลบ" onClick={() => setAsk(true)}>
        <Icon name="trash" size={16} />
      </button>
      <button className="act-sm ml-1 bg-accent px-3 text-on-accent" title="เสร็จ (Esc)" onClick={() => st.select(null)}>
        เสร็จ
      </button>
    </>
  );
  return (
    <DockSlots.Provider value={{ lead, actions }}>
      {styling ? (
        <StylePanel d={d} />
      ) : wave ? (
        <WaveInfo d={d} bars={bars} />
      ) : d.type === 'long' || d.type === 'short' ? (
        <PositionInfo d={d} bars={bars} />
      ) : (
        <Dock />
      )}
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
    </DockSlots.Provider>
  );
}
