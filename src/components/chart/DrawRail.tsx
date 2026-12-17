import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDrawings } from '../../store/drawingStore';
import { useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { Icon } from '../common/Icon';
import { Confirm } from '../layout/BottomSheet';
import { TOOL_GROUPS, toolOf } from './drawings/DrawSheet';
import { TOOL_KEYS } from '../../lib/shortcuts';
import type { DrawingType } from '../../types';

const KEY_OF = Object.fromEntries(Object.entries(TOOL_KEYS).map(([k, t]) => [t, `Alt+${k.toUpperCase()}`])) as Partial<Record<DrawingType, string>>;
const withKey = (t: DrawingType) => (KEY_OF[t] ? `${toolOf(t).label} (${KEY_OF[t]})` : toolOf(t).label);

// the tool each category button shows: the one used last in that category
const LAST_KEY = 'cp-rail-last';
const readLast = (): Record<string, DrawingType> => {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}');
  } catch {
    return {};
  }
};

/** All tools of one category, beside the rail. */
function Flyout({ group, at, onPick, onClose }: { group: (typeof TOOL_GROUPS)[number]; at: { x: number; y: number }; onPick: (t: DrawingType) => void; onClose: () => void }) {
  const tool = useDrawings((s) => s.tool);
  const waveTargets = useDrawings((s) => s.waveTargets);
  // Escape closes just the menu (not the active tool too): caught before the app's shortcuts, with a
  // listener that stays put while the rail re-renders
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const st = useDrawings.getState();
  const row = 'flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px]';
  const extra = group.id === 'wave' ? 2 : 0;
  // keep it on screen
  const top = Math.max(8, Math.min(at.y, window.innerHeight - (group.tools.length + extra) * 38 - 56));
  return createPortal(
    <>
      <div className="fixed inset-0 z-40" onPointerDown={onClose} />
      <div role="menu" aria-label={group.label} className="fixed z-50 w-64 rounded-xl bg-panel p-1.5 shadow-2xl ring-1 ring-line" style={{ left: at.x, top }}>
        <div className="px-2 pt-0.5 pb-1 text-[11px] font-semibold tracking-wide text-muted">{group.label}</div>
        {group.tools.map((t) => {
          const x = toolOf(t);
          return (
            <button key={t} role="menuitem" className={`${row} ${tool === t ? 'bg-accent/15 text-accent-ink' : 'text-fg hover:bg-panel2'}`} onClick={() => onPick(t)}>
              <Icon name={x.icon} size={18} />
              <span className="flex-1 truncate">{x.label}</span>
              {KEY_OF[t] && <span className="num text-[11px] text-muted">{KEY_OF[t]}</span>}
            </button>
          );
        })}
        {group.id === 'wave' && (
          <>
            <div className="mx-2 my-1 h-px bg-line" />
            <button
              role="menuitem"
              className={`${row} text-accent-ink hover:bg-accent/15`}
              onClick={() => {
                onClose();
                st.requestSuggest();
              }}
            >
              <Icon name="wave" size={18} />
              <span className="flex-1">ช่วยนับคลื่นให้</span>
            </button>
            <button role="menuitemcheckbox" aria-checked={waveTargets} className={`${row} text-fg hover:bg-panel2`} onClick={() => st.setWaveTargets(!waveTargets)}>
              <Icon name="target" size={18} />
              <span className="flex-1">แสดงเป้าคลื่น</span>
              <span className={`h-4 w-7 rounded-full p-0.5 transition-colors ${waveTargets ? 'bg-accent' : 'bg-line'}`}>
                <span className={`block h-3 w-3 rounded-full bg-white transition-transform ${waveTargets ? 'translate-x-3' : ''}`} />
              </span>
            </button>
          </>
        )}
      </div>
    </>,
    document.body,
  );
}

function RailBtn({
  icon,
  label,
  on,
  onClick,
  onMenu,
  tone,
  soft,
}: {
  icon: string;
  label: string;
  on?: boolean;
  onClick: () => void;
  /** right-click or press-and-hold: open the category menu */
  onMenu?: (el: HTMLElement) => void;
  tone?: 'accent' | 'down';
  /** a setting that stays on (magnet): a light tint, not the solid colour of the tool in use */
  soft?: boolean;
}) {
  // the rail scrolls, which would clip a tooltip inside it: draw the tooltip at <body>, beside the button
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const hold = useRef<{ t: number; fired: boolean } | null>(null);
  const endHold = () => {
    if (hold.current) clearTimeout(hold.current.t);
  };
  return (
    <button
      onPointerDown={(e) => {
        if (!onMenu || e.button !== 0) return;
        const el = e.currentTarget;
        hold.current = { fired: false, t: window.setTimeout(() => {
          hold.current!.fired = true;
          setTip(null);
          onMenu(el);
        }, 400) };
      }}
      onPointerUp={endHold}
      onPointerLeave={endHold}
      onContextMenu={(e) => {
        if (!onMenu) return;
        e.preventDefault();
        setTip(null);
        onMenu(e.currentTarget);
      }}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
        on ? (soft ? 'bg-accent/15 text-accent-ink' : 'bg-accent text-on-accent') : tone === 'accent' ? 'text-accent-ink hover:bg-accent/15' : tone === 'down' ? 'text-muted hover:bg-down/10 hover:text-down' : 'text-muted hover:bg-panel2 hover:text-fg'
      }`}
      onClick={() => {
        // the press-and-hold already opened the menu
        if (hold.current?.fired) return void (hold.current = null);
        onClick();
      }}
      onMouseEnter={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTip({ x: r.right + 8, y: r.top + r.height / 2 });
      }}
      onMouseLeave={() => setTip(null)}
      aria-label={label}
      aria-pressed={on}
    >
      <Icon name={icon} size={19} />
      {tip &&
        createPortal(
          <span
            className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-md bg-fg px-2 py-1 text-xs font-medium whitespace-nowrap text-bg shadow-lg"
            style={{ left: tip.x, top: tip.y }}
            role="tooltip"
          >
            {label}
          </span>,
          document.body,
        )}
    </button>
  );
}

/**
 * Computer layout: drawing tools left of the chart, one button per category showing the tool used last;
 * the small corner arrow opens the whole category.
 */
/** which categories open up first when the rail has room */
const EXPAND_ORDER = ['plan', 'lines', 'note', 'fib', 'wave'];

export function DrawRail() {
  const tool = useDrawings((s) => s.tool);
  const magnet = useDrawings((s) => s.magnet);
  const hidden = useDrawings((s) => s.hidden);
  const all = useDrawings((s) => s.drawings);
  const symbol = useChart((s) => s.symbol);
  const count = useMemo(() => all.filter((d) => d.symbol === symbol && !d.deletedAt).length, [all, symbol]);
  const [ask, setAsk] = useState(false);
  const [open, setOpen] = useState<{ id: string; x: number; y: number } | null>(null);
  const [last, setLast] = useState(readLast);
  const openGroup = TOOL_GROUPS.find((g) => g.id === open?.id);
  const st = useDrawings.getState();
  // a tool picked anywhere (shortcut, sheet) becomes its category's button
  useEffect(() => {
    const g = tool && TOOL_GROUPS.find((x) => x.tools.includes(tool));
    if (!g || !tool || last[g.id] === tool) return;
    const next = { ...last, [g.id]: tool };
    setLast(next);
    localStorage.setItem(LAST_KEY, JSON.stringify(next));
  }, [tool, last]);
  // spare height: show a category's tools one by one instead of behind its menu (most-used categories first)
  const railRef = useRef<HTMLDivElement>(null);
  const [railH, setRailH] = useState(0);
  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRailH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const expanded = useMemo(() => {
    const BTN = 44;
    // padding, the magnet block, and the bottom block (undo, eye, list, trash)
    let room = railH - 16 - (9 + BTN) - 4 * BTN - 16 - TOOL_GROUPS.length * BTN;
    const out = new Set<string>();
    for (const id of EXPAND_ORDER) {
      const g = TOOL_GROUPS.find((x) => x.id === id);
      const extra = g ? (g.tools.length - 1) * BTN + 9 : Infinity;
      if (extra > room) continue;
      room -= extra;
      out.add(id);
    }
    return out;
  }, [railH]);
  const pick = (t: DrawingType) => {
    st.setTool(t);
    if (hidden) st.setHidden(false);
  };
  return (
    <div ref={railRef} className="no-scrollbar hidden w-[60px] shrink-0 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto border-r border-line bg-panel py-2 lg:flex">
      {TOOL_GROUPS.map((g, gi) => {
        if (expanded.has(g.id))
          return (
            <div key={g.id} className="flex flex-col items-center gap-1" role="group" aria-label={g.label}>
              {gi > 0 && <div className="my-0.5 h-px w-7 bg-line" />}
              {g.tools.map((t) => (
                <RailBtn key={t} icon={toolOf(t).icon} label={withKey(t)} on={tool === t} onClick={() => (tool === t ? st.setTool(null) : pick(t))} />
              ))}
            </div>
          );
        // waves: 1–5 is always the button (the others sit in its menu); other categories show the tool used last
        const cur = g.tools.includes(tool as DrawingType) ? (tool as DrawingType) : g.id !== 'wave' && last[g.id] && g.tools.includes(last[g.id]) ? last[g.id] : g.tools[0];
        return (
          <div key={g.id} className="flex w-full items-center justify-center gap-px pl-1">
            <RailBtn
              icon={toolOf(cur).icon}
              label={withKey(cur)}
              on={tool === cur}
              onClick={() => {
                if (tool === cur) return st.setTool(null);
                pick(cur);
              }}
              onMenu={(el) => {
                const r = el.getBoundingClientRect();
                setOpen({ id: g.id, x: r.right + 18, y: r.top - 4 });
              }}
            />
            {/* the category's other tools */}
            <button
              className={`flex h-10 w-3.5 shrink-0 items-center justify-center rounded-md hover:bg-panel2 hover:text-fg ${open?.id === g.id ? 'bg-panel2 text-fg' : 'text-muted'}`}
              title={`${g.label} ทั้งหมด`}
              aria-label={`${g.label}: เครื่องมือทั้งหมด`}
              aria-haspopup="menu"
              aria-expanded={open?.id === g.id}
              onClick={(e) => {
                const r = e.currentTarget.parentElement!.getBoundingClientRect();
                setOpen(open?.id === g.id ? null : { id: g.id, x: r.right + 6, y: r.top - 4 });
              }}
            >
              <svg width="7" height="10" viewBox="0 0 7 10" aria-hidden>
                <path d="M1.5 1.5L5 5L1.5 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        );
      })}
      {openGroup && open && (
        <Flyout
          group={openGroup}
          at={open}
          onClose={() => setOpen(null)}
          onPick={(t) => {
            setOpen(null);
            pick(t);
          }}
        />
      )}
      <div className="my-1 h-px w-7 bg-line" />
      <RailBtn icon="magnet" label={magnet ? 'แม่เหล็ก: เปิด' : 'แม่เหล็ก: ปิด'} on={magnet} soft onClick={() => st.setMagnet(!magnet)} />
      <div className="mt-auto flex flex-col items-center gap-1">
        <RailBtn icon="undo" label="ย้อนกลับ (Ctrl+Z)" onClick={() => st.undo(symbol)} />
        <RailBtn icon={hidden ? 'eyeOff' : 'eye'} label={hidden ? 'แสดงเส้น' : 'ซ่อนเส้น'} onClick={() => st.setHidden(!hidden)} />
        <RailBtn icon="pencil" label={`เส้นทั้งหมด (${count})`} onClick={() => useUi.getState().open('draw')} />
        {count > 0 && <RailBtn icon="trash" label="ลบเส้นทั้งหมด" tone="down" onClick={() => setAsk(true)} />}
      </div>
      {ask && (
        <Confirm
          text={`ลบเส้นทั้งหมดบนกราฟนี้ (${count})?`}
          onNo={() => setAsk(false)}
          onYes={() => {
            st.removeAll(symbol);
            setAsk(false);
          }}
        />
      )}
    </div>
  );
}
