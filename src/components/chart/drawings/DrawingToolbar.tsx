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
import { FIB_LEVELS, TEXT_ON } from './DrawingsPrimitive';
import { TOOLS } from './DrawSheet';
import { FIB_EXT_LEVELS } from '../../../lib/drawGeom';
import { anchorPrice, zoneAlerts } from '../../../lib/drawAlerts';
import { useLast } from '../chartState';

/**
 * The info / style strip of a selected drawing: low and wide along the bottom of the chart, above the
 * time axis and clear of the attribution logo in the bottom-left corner. Long explanations sit behind "รายละเอียด".
 */
/** filled in by DrawingToolbar: style + text buttons (start), the line's actions (end), the style rows (panel) */
const DockSlots = createContext<{ lead: ReactNode; actions: ReactNode; style: ReactNode }>({ lead: null, actions: null, style: null });

/**
 * One toolbar row for every selected drawing — [style] | status + main action | [details] | actions | เสร็จ —
 * every button 32px. Style options and details open in a card above it, never inside the row.
 */
function Dock({
  status,
  children,
  details,
  detailsIcon = 'info',
  detailsLabel = 'รายละเอียด',
  detailsOn,
}: {
  status?: ReactNode;
  children?: ReactNode;
  details?: ReactNode;
  /** the panel button: "info" (details) by default, a bell for the alerts of a zone / Fib */
  detailsIcon?: string;
  detailsLabel?: string;
  /** something in the panel is switched on (a bell with alerts set) */
  detailsOn?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { lead, actions, style } = useContext(DockSlots);
  const styling = useDrawings((s) => s.styling);
  const panel = styling ? style : open ? details : null;
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-[66px] z-10 flex flex-col items-stretch gap-1.5 text-[12px] lg:bottom-9 lg:left-[58px] lg:right-[76px] lg:items-center">
      {panel && (
        <div
          // style: phone = as wide as the bar under it, computer = a small card sized to its controls; details: wide
          className={`pointer-events-auto max-h-[45dvh] overflow-y-auto rounded-xl bg-panel/97 shadow-xl ring-1 ring-line backdrop-blur ${styling ? 'px-3 py-2.5 lg:w-fit lg:self-center' : 'p-3 lg:w-[min(34rem,100%)]'}`}
        >
          {panel}
        </div>
      )}
      <div
        // plain line (nothing to report): no empty middle; the style button says what it is, "เสร็จ" sits at the end
        data-plain={!status && !children ? '' : undefined}
        className="group/bar pointer-events-auto flex min-h-11 min-w-0 flex-wrap items-center gap-1 rounded-xl bg-panel/97 px-1.5 py-1.5 shadow-lg ring-1 ring-line backdrop-blur lg:max-w-full lg:flex-nowrap lg:py-0"
      >
        {lead}
        {(status || children) && <Sep />}
        {(status || children) && (
          <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap lg:flex-none">
            {status}
            {/* mobile: actions of the count get their own line instead of hiding behind a scroll */}
            {children && <div className="flex items-center gap-1.5 max-lg:hidden">{children}</div>}
          </div>
        )}
        {details && (
          <button
            className={`act-sm act-icon ${open && !styling ? 'bg-fg/10 text-fg' : detailsOn ? 'text-yellow-500 hover:bg-panel2' : 'text-muted hover:bg-panel2 hover:text-fg'}`}
            aria-expanded={open && !styling}
            aria-label={detailsLabel}
            title={detailsLabel}
            onClick={() => {
              if (styling) {
                useDrawings.getState().setStyling(false);
                setOpen(true);
              } else setOpen(!open);
            }}
          >
            <Icon name={detailsIcon} size={16} />
          </button>
        )}
        <Sep />
        {actions}
        {children && (
          <div className="no-scrollbar order-last flex basis-full items-center gap-1.5 overflow-x-auto border-t border-line pt-1.5 lg:hidden">{children}</div>
        )}
      </div>
    </div>
  );
}

/** a titled block inside the panel */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-2.5 first:border-t-0 first:pt-0 [&+&]:mt-2.5">
      <h4 className="mb-1.5 text-[11px] font-semibold text-muted">{title}</h4>
      {children}
    </section>
  );
}

/** status dot instead of tick / cross characters */
const Dot = ({ c }: { c: string }) => <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${c}`} aria-hidden />;

/** thin divider between groups in the toolbar */
const Sep = () => <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden />;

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
    <span className="flex shrink-0 items-center gap-1.5 font-semibold whitespace-nowrap text-down">
      <Dot c="bg-down" />
      หลุด <span className="num">{fmtPrice(b.level)}</span> แล้ว · {end ? `${end} ยังวิ่งต่อ` : 'นับนี้ใช้ไม่ได้'}
    </span>
  );
  // most likely fix first: it goes on the toolbar, all of them in the details panel
  const fixes: ReactNode[] = [];
  if (moveLast)
    fixes.push(
      <button
        key="move"
        className="act-sm bg-accent/15 text-accent-ink"
        onClick={() => st.update(d.id, { points: [...d.points.slice(0, n - 1), { time: b.extreme.time, price: b.extreme.price }] })}
      >
        ย้ายจุด {lastLabel} ไป <span className="num">{fmtPrice(b.extreme.price)}</span>
      </button>,
    );
  if (kind === 'elliott' && n === 4 && !diag)
    fixes.push(
      <button key="abc" className="act-sm bg-accent/15 text-accent-ink" onClick={() => st.update(d.id, { type: 'abc' })}>
        ดูเป็น A–B–C
      </button>,
    );
  fixes.push(
    <button
      key="again"
      className="act-sm bg-fg/10 text-fg"
      onClick={() => {
        st.select(null);
        st.requestSuggest(d.points[0].time);
      }}
    >
      ให้แอปช่วยนับใหม่
    </button>,
  );
  return { head, fixes, why };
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

  const note = (c: string, text: ReactNode, key?: string | number) => (
    <p key={key} className="flex items-baseline gap-1.5">
      <Dot c={`${c} -translate-y-px`} />
      <span>{text}</span>
    </p>
  );
  const runBtn = runOn ? (
    <button key="run" className="act-sm shrink-0 bg-yellow-500/15 text-yellow-500" onClick={moveRun}>
      {runLabel} ยังวิ่ง · ย้ายไป <span className="num">{fmtPrice(runOn.price)}</span>
    </button>
  ) : null;
  // the first fix already sits in the toolbar, so the panel lists only the rest
  const primary = br ? br.fixes[0] : runBtn;
  const fixRow = [
    ...(br ? br.fixes.slice(1) : []),
    ...(br && runBtn ? [runBtn] : []),
    ...(diagHint
      ? [
          <button key="diag" className="act-sm bg-fg/10 text-fg" onClick={() => st.update(d.id, { variant: opts.diagonal ? undefined : 'diagonal' })}>
            {opts.diagonal ? 'เป็นคลื่นปกติ' : 'ดูเป็น Diagonal'}
          </button>,
        ]
      : []),
  ];

  const details = (
    <>
      {(fixRow.length > 0 || (opts.diagonal && !broken)) && (
        <Section title="แก้การนับ">
          <div className="flex flex-wrap items-center gap-1.5">
            {fixRow}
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
          </div>
        </Section>
      )}
      <Section title="แสดงบนกราฟ">
        <div className="flex flex-wrap gap-1.5">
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
      </Section>
      {slots > 0 && (
        <Section title={`แต่ละส่วนคือ${d.parts ? '' : ' (เดาให้)'}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {parts.map((v, i) => (
              <span key={i} className="flex items-center gap-1.5">
                <b className="w-3 text-fg">{waveLabel('wxy', [1, 3, 5][i], d.labels)}</b>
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
          {combo && <div className="mt-1.5 text-down">{note('bg-down', combo)}</div>}
        </Section>
      )}
      <Section title="ข้อมูลการนับ">
        <div className="space-y-1 leading-relaxed text-muted">
          {br && note('bg-down', <span className="text-fg">{br.why}</span>)}
          {runOn && note('bg-yellow-500', `ราคาไปเลยจุด ${runLabel} แล้ว (${fmtPrice(runOn.price)}) — คลื่น ${runLabel} น่าจะยังไม่จบ ย้ายจุดไปปลายใหม่ แล้วเป้ากับจุดนับผิดจะคำนวณใหม่`)}
          {!broken && w.issues.map((i) => note('bg-down', <span className="text-down">{i.text}</span>, `i${i.wave}`))}
          {!broken && !w.issues.length && w.notes.map((x, i) => note('bg-yellow-500', x.text, `n${i}`))}
          {!broken && w.facts.map((x, i) => note('bg-accent', x, `f${i}`))}
          {diagHint && note('bg-muted', opts.diagonal ? 'นับเป็น Diagonal: คลื่น 4 ทับคลื่น 1 ได้ เส้นสองข้างบีบเข้าหากัน' : 'คลื่น 4 ทับคลื่น 1 แต่อาจเป็น Diagonal (ลิ่ม) ซึ่งทับได้')}
          <p>
            โครงสร้างย่อย <b className="num text-fg">{w.structure}</b> <span className="text-muted/80">(5 = แบ่งย่อยเป็น 5 คลื่น · 3 = แบ่งเป็น 3)</span>
          </p>
          {!broken && strong && (
            <p className="num">
              ช่วงเป้า <b className="text-fg">{fmtPrice(Math.min(...w.targets.map((t) => t.price)))} – {fmtPrice(Math.max(...w.targets.map((t) => t.price)))}</b>
              {w.zone && (
                <span className="text-accent-ink">
                  {' '}
                  · โซนน่าจับตา {fmtPrice(w.zone.lo)}
                  {w.zone.hi - w.zone.lo > 1e-9 && `–${fmtPrice(w.zone.hi)}`} ({w.zone.why})
                </span>
              )}
            </p>
          )}
          {!broken && w.cap != null && (
            <p className="num">
              คลื่น 5 ไม่ควรเกิน <b className="text-fg">{fmtPrice(w.cap)}</b>
            </p>
          )}
          {!broken && w.timeTargets.length > 0 && w.next && (
            <p className="num">
              คลื่น {w.next} อาจจบราว <b className="text-fg">{fmtDay(w.timeTargets[0].time)} – {fmtDay(w.timeTargets[w.timeTargets.length - 1].time)}</b>
              <span className="text-muted/80"> (เส้นประแนวตั้ง)</span>
            </p>
          )}
          {sug && <p>ร่างจากแอป ลากจุดเพื่อปรับได้{reasons.length > 0 && <span className="text-accent-ink"> · {reasons.join(' · ')}</span>}</p>}
        </div>
      </Section>
    </>
  );

  const status = br ? (
    br.head
  ) : w.issues.length ? (
    <span className="flex min-w-0 items-center gap-1.5 font-semibold text-down lg:max-w-[16rem]" title={w.issues.map((i) => i.text).join('\n')}>
      <Dot c="bg-down" />
      <span className="truncate">{w.issues[0].text}</span>
      {w.issues.length > 1 && <span className="shrink-0 font-normal">+{w.issues.length - 1}</span>}
    </span>
  ) : (
    <span className="flex shrink-0 items-center gap-1.5 font-semibold whitespace-nowrap text-fg" title={PATTERN_TH[w.pattern]}>
      <Dot c={w.confidence === 'high' ? 'bg-up' : w.confidence === 'mid' ? 'bg-yellow-500' : 'bg-muted'} />
      {waveName(kind, w, { ...opts, parts: d.parts ? parts : undefined })}
      <span className="font-normal text-muted max-lg:hidden">· น่าจะเป็น{conf}</span>
    </span>
  );

  // toolbar: status, the one most useful action, then target / break levels as alert buttons
  return (
    <Dock status={status} details={details}>
      {primary}
      {!broken && strong && show.targets && (
        <button
          className="act-sm shrink-0 bg-up/10 text-up"
          title={`${nextName} — แตะเพื่อตั้งเตือน`}
          aria-label={`${nextName} ${fmtPrice(strong.price)} — ตั้งเตือน`}
          onClick={() => useUi.getState().open('alerts', { createPrice: strong.price })}
        >
          <Icon name="bell" size={13} />
          {nextName} <span className="num">{fmtPrice(strong.price)}</span>
        </button>
      )}
      {!broken && w.invalid != null && show.targets && (
        <button
          className={`act-sm shrink-0 ${linked ? 'bg-down text-white' : 'bg-down/10 text-down'}`}
          aria-pressed={!!linked}
          title={linked ? 'เตือนถ้าหลุดอยู่ — แตะเพื่อยกเลิก' : 'แตะเพื่อเตือนถ้าราคาผ่านจุดนี้'}
          onClick={toggleAlert}
        >
          <Icon name="bell" size={13} />
          {end ? `${end} ยังไม่จบถ้าผ่าน` : 'ผิดถ้าผ่าน'} <span className="num">{fmtPrice(w.invalid)}</span>
        </button>
      )}
      {sug && sug.list.length > 1 && (
        <button className="act-sm shrink-0 bg-fg/10 text-fg" onClick={flip}>
          แบบอื่น <span className="num text-muted">{sug.i + 1}/{sug.list.length}</span>
        </button>
      )}
      {done && !broken && !w.issues.length && (
        <button className="act-sm shrink-0 bg-accent text-on-accent" onClick={() => st.continueFrom(d)}>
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
  const num = (label: string, v: ReactNode, cls = 'text-fg') => (
    <div>
      <div className="text-[10.5px] text-muted">{label}</div>
      <div className={`num text-[13px] font-semibold ${cls}`}>{v}</div>
    </div>
  );
  const details = (
    <>
      <Section title="แผน">
        <p className={`mb-2 lg:hidden ${status.c}`}>{status.t}</p>
        <div className="grid grid-cols-4 gap-2">
          {num('เข้า', fmtPrice(e.price))}
          {num('Stop', <>{fmtPrice(stp.price)} <span className="text-[11px] font-normal">−{s.riskPct.toFixed(2)}%</span></>, 'text-down')}
          {num('เป้า', <>{fmtPrice(tg.price)} <span className="text-[11px] font-normal">+{s.rewardPct.toFixed(2)}%</span></>, 'text-up')}
          {num('R:R', s.rr.toFixed(2), s.rr >= 2 ? 'text-up' : s.rr < 1 ? 'text-down' : 'text-fg')}
        </div>
      </Section>
      <Section title="ขนาดไม้">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <label className="flex items-center gap-1.5 text-muted">
            ยอมเสียต่อไม้ $
            <input
              className="field num h-8 w-20 rounded-md px-2 py-0 text-[12px]"
              inputMode="decimal"
              aria-label="เงินที่ยอมเสียต่อไม้ (ดอลลาร์)"
              value={risk || ''}
              onChange={(ev) => useSettings.getState().set({ riskAmount: Number(ev.target.value) || 0 })}
            />
          </label>
          {s.qty != null ? (
            <span className="num text-muted">
              {kind === 'long' ? 'ซื้อ' : 'ขาย'} <b className="text-fg">{s.qty >= 100 ? Math.floor(s.qty).toLocaleString() : +s.qty.toPrecision(3)}</b> หน่วย · ใช้ $
              {Math.round(s.cost!).toLocaleString()} · ได้ ${Math.round(s.profit!).toLocaleString()} ถ้าถึงเป้า
            </span>
          ) : (
            <span className="text-muted">ใส่จำนวนเงินเพื่อคำนวณจำนวนหน่วย</span>
          )}
        </div>
      </Section>
      <Section title="จัดการ">
        <div className="flex flex-wrap gap-1.5">
          <button className="act-sm bg-up/10 text-up" onClick={() => alert(tg.price)}>
            <Icon name="bell" size={13} /> เตือนที่เป้า
          </button>
          <button className="act-sm bg-down/10 text-down" onClick={() => alert(stp.price)}>
            <Icon name="bell" size={13} /> เตือนที่ stop
          </button>
          <button className="act-sm bg-fg/10 text-fg" onClick={flip}>
            สลับเป็น {kind === 'long' ? 'Short' : 'Long'}
          </button>
        </div>
      </Section>
    </>
  );
  return (
    <Dock
      details={details}
      status={
        <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <b className={kind === 'long' ? 'text-up' : 'text-down'}>{kind === 'long' ? 'Long' : 'Short'}</b>
          <span className="num text-muted">
            R:R <b className={s.rr >= 2 ? 'text-up' : s.rr < 1 ? 'text-down' : 'text-fg'}>{s.rr.toFixed(2)}</b>
          </span>
          <span className={`${status.c} max-lg:hidden`}>· {status.t}</span>
        </span>
      }
    />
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
    <div className="flex h-7 shrink-0 gap-0.5 rounded-md bg-panel2 p-0.5">
      {items.map((it) => (
        <button
          key={it.aria}
          aria-label={it.aria}
          aria-pressed={it.v === value}
          title={it.aria}
          className={`flex h-6 min-w-9 items-center justify-center rounded-[5px] px-1.5 text-[11.5px] font-medium ${it.v === value ? 'bg-panel text-fg shadow ring-1 ring-line' : 'text-muted hover:text-fg'}`}
          onClick={() => onPick(it.v)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

// the levels offered as chips; any custom one the user added shows up too
const FIB_CHOICES = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.414, 1.618, 2, 2.618, 3.618, 4.236];

/** Fibonacci levels: tap a chip to show / hide it, type your own, back to the defaults */
function FibLevels({ d }: { d: Drawing }) {
  const defaults = d.type === 'fib' ? FIB_LEVELS : FIB_EXT_LEVELS;
  const cur = d.levels ?? defaults;
  const [draft, setDraft] = useState('');
  const save = (next: number[]) => {
    const sorted = [...new Set(next)].sort((a, b) => a - b);
    const same = sorted.length === defaults.length && sorted.every((x, i) => x === defaults[i]);
    restyle(d, { levels: same ? undefined : sorted });
    // a level taken off the drawing takes its alert with it (else it fires at a line you can't see)
    const al = useAlerts.getState();
    for (const a of al.alerts)
      if (a.drawingId === d.id && !a.deletedAt && a.params.level != null && !sorted.includes(a.params.level)) al.remove(a.id);
  };
  const add = () => {
    const v = Number(draft.replace(',', '.'));
    // a level is a ratio of the move: keep it to something that still lands near the chart
    if (!draft.trim() || !Number.isFinite(v) || Math.abs(v) > 10) return toast('ใส่ตัวเลขระหว่าง -10 ถึง 10 เช่น 1.414');
    save([...cur, Math.round(v * 1000) / 1000]);
    setDraft('');
  };
  const choices = [...new Set([...FIB_CHOICES, ...cur])].sort((a, b) => a - b);
  return (
    <Row label="ระดับ" top>
      <div className="flex max-w-[19.75rem] flex-wrap items-center gap-1">
        {choices.map((v) => {
          const on = cur.includes(v);
          return (
            <button
              key={v}
              aria-pressed={on}
              aria-label={`ระดับ ${v}`}
              // keep one level at least, or the drawing would vanish
              onClick={() => (on ? cur.length > 1 && save(cur.filter((x) => x !== v)) : save([...cur, v]))}
              className={`h-6 min-w-10 rounded px-1 text-[11px] font-medium tabular-nums ${on ? 'bg-accent/20 text-accent-ink ring-1 ring-accent/40' : 'text-muted ring-1 ring-line hover:text-fg'}`}
            >
              {v}
            </button>
          );
        })}
        <input
          className="field h-6 w-[4.5rem] rounded px-1.5 py-0 text-[16px] tabular-nums lg:text-[11.5px]!"
          inputMode="decimal"
          placeholder="+ ระดับ"
          aria-label="เพิ่มระดับเอง เช่น 1.13"
          title="พิมพ์ระดับเอง เช่น 1.13 แล้วกด Enter"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') add();
          }}
        />
        {draft.trim() && (
          <button className="flex h-6 w-6 items-center justify-center rounded bg-accent text-on-accent" onClick={add} aria-label="เพิ่มระดับ" title="เพิ่มระดับ">
            <Icon name="plus" size={13} />
          </button>
        )}
        {d.levels && (
          <button className="h-6 px-1 text-[11px] text-muted underline-offset-2 hover:text-fg hover:underline" onClick={() => restyle(d, { levels: undefined })}>
            ค่าเริ่มต้น
          </button>
        )}
      </div>
    </Row>
  );
}

/** Alerts of a zone (price comes into it) or of Fib levels (tap a level); they move with the drawing. */
function LevelAlerts({ d }: { d: Drawing }) {
  const all = useAlerts((s) => s.alerts);
  const mine = all.filter((a) => a.drawingId === d.id && !a.deletedAt);
  const last = useLast((s) => s.price);
  const add = (p: { price: number; direction: 'up' | 'down'; edge?: 'top' | 'bottom'; level?: number }, note: string) =>
    useAlerts.getState().add({ symbol: d.symbol, type: 'hline', drawingId: d.id, repeat: 'once', note, params: p });
  if (d.type === 'rect') {
    const on = mine.filter((a) => a.params.edge);
    const plan = last != null ? zoneAlerts(d, last) : [];
    const top = anchorPrice(d, { edge: 'top' })!;
    const bot = anchorPrice(d, { edge: 'bottom' })!;
    const zone = `${fmtPrice(bot)}–${fmtPrice(top)}`;
    const enter = plan[0]?.enter ?? true;
    return (
      <Section title="ตั้งเตือน">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 leading-snug">
            <span className="block font-medium">{enter ? 'เมื่อราคาเข้าโซน' : 'เมื่อราคาออกจากโซน'}</span>
            <span className="num block text-[11px] text-muted">{on.length ? on.map((a) => `${a.params.direction === 'up' ? 'ขึ้นถึง' : 'ลงถึง'} ${fmtPrice(a.params.price)}`).join(' · ') : zone}</span>
          </span>
          <button
            className={`act-sm shrink-0 ${on.length ? 'bg-accent text-on-accent' : 'bg-panel2 text-fg'}`}
            aria-pressed={on.length > 0}
            aria-label={on.length ? 'ยกเลิกเตือนโซนนี้' : 'ตั้งเตือนโซนนี้'}
            disabled={!on.length && !plan.length}
            onClick={() => {
              if (on.length) return on.forEach((a) => useAlerts.getState().remove(a.id));
              for (const z of plan) add({ price: z.price, direction: z.direction, edge: z.edge }, `${z.enter ? 'เข้าโซน' : 'ออกจากโซน'} ${zone}`);
              toast(plan[0]?.enter ? 'ตั้งเตือนเมื่อราคาเข้าโซนแล้ว' : 'ตั้งเตือนเมื่อราคาออกจากโซนแล้ว', 'success');
            }}
          >
            <Icon name="bell" size={13} /> {on.length ? 'เปิดอยู่' : 'ตั้งเตือน'}
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-muted">ย้าย/ขยายกรอบแล้วราคาเตือนตามไปเอง</p>
      </Section>
    );
  }
  const levels = d.levels ?? (d.type === 'fib' ? FIB_LEVELS : FIB_EXT_LEVELS);
  return (
    <Section title="ตั้งเตือนที่ระดับ — แตะระดับที่ต้องการ">
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
        {levels.map((lv) => {
          const price = anchorPrice(d, { level: lv });
          if (price == null) return null;
          const a = mine.find((x) => x.params.level === lv);
          return (
            <button
              key={lv}
              aria-pressed={!!a}
              className={`flex h-8 items-center gap-1.5 rounded-md px-2 text-left text-[11.5px] tabular-nums ${a ? 'bg-accent/20 text-accent-ink ring-1 ring-accent/40' : 'ring-1 ring-line hover:bg-panel2'}`}
              onClick={() => {
                if (a) return useAlerts.getState().remove(a.id);
                if (last == null) return toast('ยังไม่มีราคาล่าสุด ลองอีกครั้ง');
                add({ price, direction: price >= last ? 'up' : 'down', level: lv }, `Fib ${lv}`);
              }}
            >
              <Icon name="bell" size={12} />
              <span className="font-semibold">{lv}</span>
              <span className="ml-auto text-muted">{fmtPrice(price)}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-[11px] text-muted">เตือนครั้งเดียวเมื่อราคาถึงระดับ · ย้ายเส้นแล้วราคาเตือนตามไปเอง</p>
    </Section>
  );
}

/** change a drawing's style; its tool remembers it for the next drawing */
function restyle(d: Drawing, p: Partial<Drawing>) {
  const st = useDrawings.getState();
  st.update(d.id, p);
  st.rememberLook(d.type, p);
}

/** one row of the style panel: a short label on the left, its controls on the right (both cells of the grid) */
function Row({ label, top, children }: { label: string; top?: boolean; children: ReactNode }) {
  return (
    <>
      <span className={`text-[11px] font-medium whitespace-nowrap text-muted ${top ? 'self-start pt-1' : ''}`}>{label}</span>
      <div className="min-w-0">{children}</div>
    </>
  );
}

const selectCls = 'field h-7 w-auto! max-w-[13rem] rounded-md px-2 py-0 lg:text-[12px]!';

/** Style panel (opens above the toolbar): text, colour, line, thickness; labels and degree for wave counts. */
function StyleRows({ d }: { d: Drawing }) {
  const st = useDrawings.getState();
  const set = (p: Partial<Drawing>) => restyle(d, p);
  const look = useDrawings((s) => s.toolLook[d.type]);
  const wave = isWaveType(d.type);
  const kind: WaveKind = isWaveType(d.type) ? d.type : 'elliott';
  const isText = d.type === 'text';
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      {(isText || TEXT_ON.has(d.type)) && (
        <Row label="ข้อความ" top={isText}>
          <textarea
            className="field block min-h-7 w-full resize-none rounded-md px-2 py-1 text-[16px] leading-snug lg:text-[12.5px]"
            rows={isText ? 2 : 1}
            aria-label="ข้อความบนกราฟ"
            value={d.text ?? ''}
            // computer: type straight away; a phone waits for a tap (no keyboard popping up by itself)
            autoFocus={isText && window.matchMedia('(pointer: fine)').matches}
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
            placeholder={isText ? 'พิมพ์ข้อความ (Enter = ขึ้นบรรทัดใหม่)' : 'ข้อความบนเส้น (ไม่ใส่ก็ได้)'}
          />
        </Row>
      )}
      <Row label="สี">
        <div className="-mx-1 flex">
          {COLORS.map((c) => (
            <button key={c} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-panel2" onClick={() => set({ color: c })} aria-label={`สี ${c}`} aria-pressed={d.color === c}>
              <span className={`rounded-full transition-all ${d.color === c ? 'h-4.5 w-4.5 ring-2 ring-fg/90 ring-offset-2 ring-offset-panel' : 'h-4.5 w-4.5'}`} style={{ background: c }} />
            </button>
          ))}
        </div>
      </Row>
      <Row label={isText ? 'ขนาด' : 'เส้น'}>
        <div className="flex flex-wrap items-center gap-1.5">
          {!isText && (
          <Seg<Drawing['dash']>
            value={d.dash}
            onPick={(v) => set({ dash: v })}
            items={[
              { v: undefined, aria: 'เส้นทึบ', label: <LineSample color="currentColor" /> },
              { v: 'dashed', aria: 'เส้นประ', label: <LineSample dash="dashed" color="currentColor" /> },
              { v: 'dotted', aria: 'เส้นจุด', label: <LineSample dash="dotted" color="currentColor" /> },
              ...(wave ? [{ v: 'none' as const, aria: 'ไม่มีเส้น (เหลือแต่ป้ายคลื่น)', label: 'ไม่มี' }] : []),
            ]}
          />
          )}
        <Seg<Drawing['width']>
          value={d.width}
          onPick={(v) => set({ width: v })}
          items={
            isText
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
        </div>
      </Row>
      {(d.type === 'fib' || d.type === 'fibext') && <FibLevels d={d} />}
      {wave && (
        <>
          <Row label="ป้าย">
            <div className="flex items-center gap-1.5">
            <select
              className={selectCls}
              aria-label="รูปแบบป้ายคลื่น"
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
            </div>
          </Row>
        </>
      )}
      {look && (
        <p className="col-span-2 -mb-0.5 flex items-center gap-2 border-t border-line pt-2 text-[11px] text-muted">
          <span className="flex-1">{TOOLS.find((t) => t.type === d.type)?.label ?? 'เส้น'}ที่วาดใหม่จะใช้รูปแบบนี้</span>
          <button className="h-6 px-1 text-muted underline-offset-2 hover:text-fg hover:underline" onClick={() => st.rememberLook(d.type, { color: undefined, dash: undefined, width: undefined, levels: undefined, labels: undefined, noRing: undefined })}>
            ใช้ค่าเดิม
          </button>
        </p>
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

  const wave = isWaveType(d.type);
  const icon = 'act-sm act-icon text-muted hover:bg-panel2 hover:text-fg';
  const lead = (
    <button
      className={`act-sm act-icon gap-1.5 group-data-plain/bar:w-auto group-data-plain/bar:px-2 ${styling ? 'bg-accent/15' : 'hover:bg-panel2'}`}
      aria-label="สีและรูปแบบเส้น"
      title={TEXT_ON.has(d.type) ? 'สี / รูปแบบ / ข้อความ' : 'สีและรูปแบบ'}
      aria-expanded={styling}
      onClick={() => setStyling(!styling)}
    >
      <span className="h-4.5 w-4.5 shrink-0 rounded-full ring-2 ring-fg/15" style={{ background: d.color }} />
      <span className="hidden pr-1 text-xs font-medium text-fg group-data-plain/bar:inline">รูปแบบ</span>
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
      {TEXT_ON.has(d.type) && (
        <button className={`${icon} ${d.text ? '!text-fg' : ''}`} aria-label="ข้อความบนเส้น" title="ข้อความบนเส้น" onClick={() => setStyling(true)}>
          <span className="text-[13px] font-bold">T</span>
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
      <button className="act-sm ml-0.5 bg-accent px-3.5 text-on-accent group-data-plain/bar:ml-auto" title="เสร็จ (Esc)" onClick={() => st.select(null)}>
        เสร็จ
      </button>
    </>
  );
  return (
    <DockSlots.Provider value={{ lead, actions, style: <StyleRows d={d} /> }}>
      {wave ? (
        <WaveInfo d={d} bars={bars} />
      ) : d.type === 'long' || d.type === 'short' ? (
        <PositionInfo d={d} bars={bars} />
      ) : d.type === 'rect' || d.type === 'fib' || d.type === 'fibext' ? (
        <Dock details={<LevelAlerts d={d} />} detailsIcon="bell" detailsLabel="ตั้งเตือน" detailsOn={!!linked} />
      ) : (
        <Dock />
      )}
      {ask && (
        <Confirm
          text={linked ? 'ลบเส้นนี้และการแจ้งเตือนของเส้น?' : 'ลบเส้นนี้?'}
          onNo={() => setAsk(false)}
          onYes={() => {
            useAlerts.getState().removeLinked(d.id);
            st.remove(d.id);
            setAsk(false);
          }}
        />
      )}
    </DockSlots.Provider>
  );
}
