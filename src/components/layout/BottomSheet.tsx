import { useEffect, useRef, type ReactNode } from 'react';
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

export function BottomSheet({ title, onClose, children, footer, right, tall }: Props) {
  const startY = useRef<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);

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

  return (
    <div className="fixed inset-0 z-40 flex flex-col justify-end" role="dialog" aria-modal>
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        ref={panel}
        className={`sheet-anim relative mx-auto flex w-full max-w-xl flex-col rounded-t-2xl bg-panel shadow-2xl transition-transform ${tall ? 'h-[88dvh]' : 'max-h-[85dvh]'}`}
      >
        <div className="shrink-0 touch-none" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-line" />
          <div className="flex items-center gap-2 px-4 pt-1 pb-2">
            <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
            {right}
            <button className="tap -mr-2 flex items-center justify-center rounded-full text-muted" onClick={onClose} aria-label="Close">
              <Icon name="x" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
        {footer && <div className="pb-safe shrink-0 border-t border-line px-4 pt-3 pb-3">{footer}</div>}
        {!footer && <div className="pb-safe shrink-0" />}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div className="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4">
      {items.map(([k, label]) => (
        <button key={k} className={`chip shrink-0 ${value === k ? 'chip-on' : ''}`} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Confirm({ text, onYes, onNo, yes = 'Delete' }: { text: string; onYes: () => void; onNo: () => void; yes?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4" onClick={onNo}>
      <div className="pb-safe w-full max-w-sm rounded-2xl bg-panel p-4" onClick={(e) => e.stopPropagation()}>
        <p className="mb-4">{text}</p>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost" onClick={onNo}>
            Cancel
          </button>
          <button className="btn-danger" onClick={onYes}>
            {yes}
          </button>
        </div>
      </div>
    </div>
  );
}
