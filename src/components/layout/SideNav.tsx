import { useMemo } from 'react';
import { useUi } from '../../store/uiStore';
import { useAlerts } from '../../store/alertStore';
import { Icon } from '../common/Icon';
import { NAV_ITEMS } from './BottomNav';

/** Computer layout: the five sections down the left edge (labels from 1280px, icons only below). */
export function SideNav({ onHelp }: { onHelp: () => void }) {
  const tab = useUi((s) => s.tab);
  const goTab = useUi((s) => s.goTab);
  const alerts = useAlerts((s) => s.alerts);
  const activeAlerts = useMemo(() => alerts.filter((a) => a.active && !a.deletedAt).length, [alerts]);
  return (
    <nav className={`hidden w-[76px] shrink-0 flex-col border-r border-line bg-panel py-4 lg:flex wide:w-[220px] ${tab === 'chart' ? '' : 'nav-wide'}`}>
      <div className="mb-6 flex items-center gap-2.5 px-4 wide:px-5">
        <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" className="h-9 w-9 shrink-0 rounded-[10px]" />
        <span className="hidden text-[17px] font-bold tracking-tight wide:block">ChartPocket</span>
      </div>
      <div className="flex flex-col gap-1 px-3">
        {NAV_ITEMS.map(([k, icon, label], i) => {
          const on = tab === k;
          return (
            <button
              key={k}
              onClick={() => goTab(k)}
              title={`${label} (Alt+${i + 1})`}
              aria-label={label}
              aria-current={on ? 'page' : undefined}
              className={`group relative flex h-11 items-center justify-center gap-3 rounded-xl text-[14px] transition-colors wide:justify-start wide:px-3 ${
                on ? 'bg-accent/15 font-semibold text-accent-ink' : 'text-muted hover:bg-panel2 hover:text-fg'
              }`}
            >
              {on && <span className="absolute top-2 bottom-2 -left-3 w-1 rounded-r-full bg-accent" />}
              <Icon name={icon} size={20} />
              <span className="hidden wide:inline">{label}</span>
              {k === 'alerts' && activeAlerts > 0 && (
                <span className="num absolute top-1 right-2 min-w-[18px] rounded-full bg-down px-1 text-center text-[10px] leading-[16px] font-bold text-white wide:static wide:ml-auto">
                  {activeAlerts}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <button
        className="mx-3 mt-auto flex h-10 items-center justify-center gap-2 rounded-xl text-xs text-muted hover:bg-panel2 hover:text-fg wide:justify-start wide:px-3"
        onClick={onHelp}
        title="คีย์ลัด (?)"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-md border border-line font-mono text-[12px]">?</span>
        <span className="hidden wide:inline">คีย์ลัด</span>
      </button>
      <span className="mt-1 hidden px-6 text-[11px] text-muted wide:block">v{__APP_VERSION__}</span>
    </nav>
  );
}
