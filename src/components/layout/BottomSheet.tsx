import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../common/Icon';

interface Props {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  right?: ReactNode;
  /** full height for long lists */
  tall?: boolean;
}

const NO_KEYBOARD = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file']);
/** Is a field that brings up the on-screen keyboard focused? */
function typing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el instanceof HTMLInputElement) return !NO_KEYBOARD.has(el.type);
  return el instanceof HTMLTextAreaElement || el.isContentEditable;
}

/** The part of the screen not covered by the on-screen keyboard (iOS pans the page instead of resizing it). */
function useVisibleArea() {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      // keyboard closed → fill the screen normally. iOS can keep a stale smaller visualViewport after the
      // keyboard closes (the sheet then ended mid-screen), so only a focused text field counts as "keyboard open"
      if (!typing() || (vv.height >= window.innerHeight - 1 && vv.offsetTop === 0)) return setArea(null);
      setArea({ top: vv.offsetTop, height: vv.height });
    };
    // focusout fires before the next element is focused: check once focus has settled
    const later = () => setTimeout(update, 50);
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', later);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', later);
      // iOS can leave the page panned after the keyboard closes
      window.scrollTo(0, 0);
    };
  }, []);
  return area;
}

export function BottomSheet({ title, onClose, children, footer, right, tall }: Props) {
  const startY = useRef<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const area = useVisibleArea();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // swipe the handle down to close
  const onTouchStart = (e: React.TouchEvent) => (startY.current = e.touches[0].clientY);
  const onTouchMove = (e: React.TouchEvent) => {
    if (startY.current == null || !panel.current) return;
    const dy = Math.max(0, e.touches[0].clientY - startY.current);
    panel.current.style.transform = `translateY(${dy}px)`;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (startY.current == null || !panel.current) return;
    const dy = e.changedTouches[0].clientY - startY.current;
    startY.current = null;
    panel.current.style.transform = '';
    if (dy > 90) onClose();
  };

  // portal: pages are their own stacking layer, and the bottom menu would cover the sheet's last rows
  return createPortal(
    <div
      className="fixed inset-x-0 z-40 flex flex-col justify-end lg:items-center lg:justify-center lg:p-8"
      style={area ? { top: area.top, height: area.height, paddingTop: area.top > 0 ? 8 : 'calc(env(safe-area-inset-top) + 8px)' } : { top: 0, bottom: 0 }}
      role="dialog"
      aria-modal
    >
      <div className="absolute inset-0 bg-black/50 lg:bg-black/60 lg:backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={panel}
        className={`sheet-anim relative mx-auto flex w-full max-w-xl flex-col rounded-t-[22px] bg-panel shadow-2xl transition-transform lg:max-w-[580px] lg:rounded-[20px] lg:ring-1 lg:ring-line ${tall ? 'lg:h-[min(820px,88dvh)]!' : 'lg:max-h-[min(820px,88dvh)]!'} ${area ? (tall ? 'h-full' : 'max-h-full') : tall ? 'h-[min(88dvh,calc(100dvh-env(safe-area-inset-top)-12px))]' : 'max-h-[min(85dvh,calc(100dvh-env(safe-area-inset-top)-12px))]'}`}
      >
        <div className="shrink-0 touch-none" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-line lg:hidden" />
          <div className="flex items-center gap-2 px-4 pt-1 pb-2 lg:px-5 lg:pt-4">
            <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h2>
            {right}
            <button className="tap -mr-2 flex items-center justify-center rounded-full text-muted" onClick={onClose} aria-label="ปิด">
              <Icon name="x" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 lg:px-5">{children}</div>
        {footer && <div className="pb-safe shrink-0 border-t border-line px-4 pt-3 pb-3">{footer}</div>}
        {!footer && <div className="pb-safe shrink-0" />}
      </div>
    </div>,
    document.body,
  );
}

/** Scrollable chips; the selected one is filled. */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4" role="tablist">
      {items.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} className={`chip shrink-0 ${value === k ? 'chip-on' : ''}`} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Two-to-four equal options in one rounded track (e.g. USD | THB). */
export function Segmented<T extends string>({ value, onChange, items, small }: { value: T; onChange: (v: T) => void; items: [T, string][]; small?: boolean }) {
  return (
    <div className="flex rounded-xl bg-panel2 p-1">
      {items.map(([k, label]) => (
        <button
          key={k}
          className={`flex-1 rounded-lg px-2 font-medium ${small ? 'min-h-8 text-xs' : 'min-h-10 text-sm'} ${value === k ? 'bg-panel text-fg shadow-sm' : 'text-muted'}`}
          aria-pressed={value === k}
          onClick={() => onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** iOS-style switch row. */
export function Switch({ label, hint, on, set }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button className="flex min-h-12 w-full items-center gap-3 text-left" role="switch" aria-checked={on} onClick={() => set(!on)}>
      <span className="flex-1 text-[15px]">
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? 'bg-up' : 'bg-line'}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

/** Rendered at <body> so the bottom menu and the chart's layers never cover its buttons. */
export function Confirm({ text, onYes, onNo, yes = 'ลบ' }: { text: string; onYes: () => void; onNo: () => void; yes?: string }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+16px)] lg:items-center" role="alertdialog" aria-modal onClick={onNo}>
      <div className="sheet-anim w-full max-w-sm rounded-2xl bg-panel p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <p className="mb-4">{text}</p>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={onNo}>
            ยกเลิก
          </button>
          <button className="btn-danger" onClick={onYes}>
            {yes}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
