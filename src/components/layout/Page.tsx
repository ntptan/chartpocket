import type { ReactNode } from 'react';

/** A full-screen section (ตลาด / พอร์ต / แจ้งเตือน / ตั้งค่า). Scrolls on its own; the bottom menu stays put. */
export function Page({ title, right, children, sub }: { title: ReactNode; right?: ReactNode; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-bg">
      <header className="mx-auto flex w-full max-w-[1120px] shrink-0 items-center gap-2 px-4 pt-3 pb-2 lg:px-8 lg:pt-8 lg:pb-4">
        <div className="min-w-0 flex-1">
          <h1 className="truncate py-0.5 text-[26px] leading-[1.35] font-bold lg:text-[30px]">{title}</h1>
          {sub && <div className="text-[13px] text-muted">{sub}</div>}
        </div>
        {right}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 lg:pb-12">
        <div className="mx-auto w-full max-w-[1120px] lg:px-4">{children}</div>
      </div>
    </div>
  );
}

/** Round icon button for page headers. */
export function HeadBtn({ onClick, label, children, primary }: { onClick: () => void; label: string; children: ReactNode; primary?: boolean }) {
  return (
    <button
      className={`tap flex shrink-0 items-center justify-center rounded-full ${primary ? 'bg-accent text-on-accent' : 'bg-panel2 text-fg'}`}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}

/** Small section heading inside a page. */
export function SectionHead({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mt-5 mb-1.5 flex min-h-8 items-center gap-2">
      <h2 className="flex-1 text-[15px] font-semibold">{children}</h2>
      {right}
    </div>
  );
}
