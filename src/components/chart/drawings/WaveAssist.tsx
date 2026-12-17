import { useDrawings, type AssistScope } from '../../../store/drawingStore';
import { useChart } from '../../../store/chartStore';
import { useSettings } from '../../../store/settingsStore';
import { toast } from '../../../store/uiStore';
import { analyzeWaves, waveName } from '../../../lib/elliott';
import { CLEAR_QUALITY, whereNow, type WaveSuggestion } from '../../../lib/elliott/suggest';
import { fmtPrice, vibrate } from '../../../lib/format';
import { TIMEFRAMES, type Timeframe } from '../../../types';
import { Icon } from '../../common/Icon';

const SCOPES: [AssistScope, string, string][] = [
  ['screen', 'บนจอ', 'ค้นแท่งที่เห็นบนจอ'],
  ['more', 'ไกลขึ้น', 'ค้นย้อนไปไกลกว่าที่เห็น (~3 เท่า)'],
  ['all', 'ทั้งหมด', 'ค้นทุกแท่งที่โหลดได้'],
];

const tfName = (t: Timeframe) => (t === '1d' ? '1D' : t === '1w' ? '1W' : t);

const KIND_SHORT = { elliott: '1–2–3', abc: 'A–B–C', triangle: 'Triangle', wxy: 'W–X–Y' } as const;

function Option({ s }: { s: WaveSuggestion }) {
  const tz = useSettings((x) => x.timezone);
  const st = useDrawings.getState();
  const w = analyzeWaves(
    s.kind,
    s.points.map((p) => p.price),
    { diagonal: s.variant === 'diagonal' },
  );
  const strong = w.targets.find((t) => t.strong);
  const { title, now } = whereNow(s);
  const day = (t: number) => new Date(t * 1000).toLocaleDateString('th-TH', { timeZone: tz, day: 'numeric', month: 'short' });
  const first = (s.parent ?? s.prior ?? s).points[0].time;
  const conf = s.conf;
  return (
    <div>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-tight font-semibold">{title}</p>
          <p className="mt-0.5 text-[13px] text-accent-ink">{now}</p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            conf === 'high' ? 'bg-up/15 text-up' : conf === 'mid' ? 'bg-yellow-500/15 text-yellow-500' : 'bg-panel2 text-muted'
          }`}
          title={`คะแนนรวม ${Math.round(s.quality * 100)}/100 จากอัตราส่วน ระยะเวลา คลื่นย่อย และความชัดหลายขนาด`}
        >
          น่าจะเป็น{conf === 'high' ? 'สูง' : conf === 'mid' ? 'กลาง' : 'ต่ำ'}
        </span>
      </div>
      <p className="num mt-1 text-[12px] text-muted">
        {s.parent &&
          `${waveName(s.parent.kind, analyzeWaves(s.parent.kind, s.parent.points.map((p) => p.price), { diagonal: s.parent.variant === 'diagonal' }), { diagonal: s.parent.variant === 'diagonal', parts: s.parent.combo })} › ย่อย `}
        {waveName(s.kind, w, { diagonal: s.variant === 'diagonal', parts: s.combo })} · {day(first)} – {day(s.points[s.points.length - 1].time)}
      </p>
      {(s.parent ? s.parentAlt : s.alt) && (
        <button className="act-sm mt-1.5 bg-fg/10 text-fg" onClick={() => st.flipAssistKind()} title="จุดชุดเดียวกันอ่านได้สองแบบ — นี่คือจุดที่การนับ Elliott กำกวมที่สุด">
          อ่าน{s.parent ? 'คลื่นใหญ่' : ''}เป็น {KIND_SHORT[(s.parent ? s.parentAlt : s.alt)!]} แทน
        </button>
      )}
      {strong && (
        <p className="mt-1.5 text-[13px]">
          <span className="text-muted">{w.next === 'กลับตัว' ? 'เป้ากลับตัว' : w.next === 'พุ่งออก' ? 'เป้าพุ่งออก' : `เป้าคลื่น ${s.parent ? `(${w.next})` : w.next}`} ที่พบบ่อย </span>
          <b className="num">{fmtPrice(strong.price)}</b>
          {w.invalid != null && (
            <span className="text-muted">
              {' '}
              · ผิดถ้าผ่าน <b className="num text-down">{fmtPrice(w.invalid)}</b>
            </span>
          )}
        </p>
      )}
      {s.reasons.length > 0 && (
        <p className="mt-1 flex items-baseline gap-1.5 text-[12px] text-up">
          <span className="inline-block h-1.5 w-1.5 shrink-0 -translate-y-px rounded-full bg-up" aria-hidden />
          {s.reasons.slice(0, 3).join(' · ')}
        </p>
      )}
      {s.doubts.length > 0 && (
        <p className="mt-0.5 flex items-baseline gap-1.5 text-[12px] text-yellow-500">
          <span className="inline-block h-1.5 w-1.5 shrink-0 -translate-y-px rounded-full bg-yellow-500" aria-hidden />
          {s.doubts.slice(0, 2).join(' · ')}
        </p>
      )}
    </div>
  );
}

/** "Help me count": the counts found, one at a time as a dashed draft on the chart; keep one or close. */
export function WaveAssist() {
  const assist = useDrawings((s) => s.assist);
  const scope = useDrawings((s) => s.assistScope);
  const tf = useChart((s) => s.tf);
  const symbol = useChart((s) => s.symbol);
  const st = useDrawings.getState();
  if (!assist) return null;
  const list = typeof assist === 'object' ? assist.list : [];
  const i = typeof assist === 'object' ? assist.i : 0;
  const bigger = TIMEFRAMES[TIMEFRAMES.indexOf(tf) + 1] as Timeframe | undefined;
  const go = (k: number) => {
    st.pickAssist((i + k + list.length) % list.length);
    vibrate(8);
  };

  return (
    <div
      className="absolute inset-x-2 top-2 z-10 rounded-xl bg-panel/97 p-2.5 text-sm shadow-xl ring-1 ring-line lg:right-auto lg:left-3 lg:w-[380px] lg:p-3"
      role="region"
      aria-label="ช่วยนับคลื่น"
    >
      <div className="flex items-center gap-1.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent" title="ช่วยนับคลื่น">
          <Icon name="wave" size={16} />
        </span>
        <h2 className="hidden text-[15px] font-semibold min-[400px]:block lg:mr-1">ช่วยนับคลื่น</h2>
        <div className="flex min-w-0 flex-1 items-center gap-1" role="group" aria-label="ค้นในช่วง">
          {SCOPES.map(([k, label, hint]) => (
            <button
              key={k}
              aria-pressed={scope === k}
              title={hint}
              className={`flex min-h-8 shrink-0 items-center rounded-full px-2.5 text-[12px] font-semibold ${scope === k ? 'bg-fg text-bg' : 'bg-panel2 text-muted hover:text-fg'}`}
              onClick={() => scope !== k && st.requestSuggest(undefined, k)}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-panel2" aria-label="ปิด" onClick={() => st.setAssist(null)}>
          <Icon name="x" size={18} />
        </button>
      </div>

      {assist === 'loading' ? (
        <p className="mt-3 py-4 text-center text-[13px] text-muted">กำลังหาจุดกลับตัวและลองนับ…</p>
      ) : assist === 'empty' ? (
        <div className="mt-3">
          <p className="font-semibold">ไม่เจอรูปคลื่นที่ผ่านกฎในช่วงนี้</p>
          <p className="mt-0.5 text-[12px] text-muted">แอปเลือกเฉพาะการนับที่ผ่านกฎ Elliott และยังไม่ถูกราคาล่าสุดหักล้าง ลองค้นย้อนไกลขึ้น หรือดูกราฟ timeframe ใหญ่ขึ้น</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {scope !== 'all' && (
              <button className="act bg-accent/15 text-accent-ink" onClick={() => st.requestSuggest(undefined, scope === 'screen' ? 'more' : 'all')}>
                {scope === 'screen' ? 'ย้อนไกลขึ้น' : 'ค้นทั้งหมด'}
              </button>
            )}
            {bigger && (
              <button
                className="act bg-accent/15 text-accent-ink"
                onClick={() => {
                  useChart.getState().setTf(bigger);
                  st.requestSuggest(undefined, scope);
                }}
              >
                ลองกราฟ {tfName(bigger)}
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {list[0].quality < CLEAR_QUALITY && (
            <p className="mt-2 rounded-lg bg-yellow-500/10 px-2.5 py-1.5 text-[12px] text-yellow-500">
              <b>ยังไม่เห็นรูปคลื่นชัด</b> — ราคาช่วงนี้ไม่ค่อยเป็นโครงสร้าง Elliott ร่างด้านล่างเป็นแค่ความเป็นไปได้ ลองค้นไกลขึ้นหรือดู timeframe ใหญ่ขึ้น
            </p>
          )}
          <div className="mt-2 rounded-lg bg-panel2/60 p-2.5">
            <Option s={list[i]} />
          </div>
          {list.length > 1 && (
            <div className="mt-1.5 flex items-center justify-center gap-1.5" aria-label={`แบบที่ ${i + 1} จาก ${list.length}`}>
              <span className="num mr-1 text-[12px] text-muted">
                แบบที่ {i + 1}/{list.length}
              </span>
              {list.map((_, k) => (
                <button
                  key={k}
                  className={`h-2 rounded-full transition-all ${k === i ? 'w-5 bg-accent' : 'w-2 bg-line hover:bg-muted'}`}
                  aria-label={`แบบที่ ${k + 1}`}
                  onClick={() => st.pickAssist(k)}
                />
              ))}
            </div>
          )}
          <p className="mt-1.5 hidden text-[11px] text-muted lg:block">เส้นประบนกราฟคือร่าง ยังไม่บันทึก · เรียงตามคะแนนรวม: อัตราส่วน Fibonacci, ระยะเวลา, คลื่นย่อย</p>
          <div className="mt-2 flex items-center gap-1.5">
            {list.length > 1 && (
              <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-panel2 hover:bg-line" aria-label="แบบก่อนหน้า" onClick={() => go(-1)}>
                <Icon name="back" size={18} />
              </button>
            )}
            <button className="btn-ghost min-h-11 flex-1 px-2" onClick={() => st.setAssist(null)}>
              ยกเลิก
            </button>
            <button
              className="btn-primary min-h-11 flex-[2] px-2"
              onClick={() => {
                const d = st.acceptAssist(symbol);
                if (d) toast('บันทึกการนับแล้ว — ลากจุดเพื่อปรับได้', 'success', 2200);
              }}
            >
              <Icon name="check" size={18} /> ใช้แบบนี้
            </button>
            {list.length > 1 && (
              <button className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-panel2 hover:bg-line" aria-label="แบบถัดไป" onClick={() => go(1)}>
                <Icon name="next" size={18} />
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
