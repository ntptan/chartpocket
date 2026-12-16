import { useMemo } from 'react';
import { useUi, type Tab } from '../../store/uiStore';
import { useAlerts } from '../../store/alertStore';
import { Icon } from '../common/Icon';

export const NAV_ITEMS: [Tab, string, string][] = [
  ['portfolio', 'wallet', 'พอร์ต'],
  ['markets', 'market', 'ตลาด'],
  ['chart', 'candle', 'กราฟ'],
  ['alerts', 'bell', 'แจ้งเตือน'],
  ['settings', 'gear', 'ตั้งค่า'],
];

export function BottomNav() {
  const tab = useUi((s) => s.tab);
  const goTab = useUi((s) => s.goTab);
  const alerts = useAlerts((s) => s.alerts);
  const activeAlerts = useMemo(() => alerts.filter((a) => a.active && !a.deletedAt).length, [alerts]);
  return (
    <nav className="hide-landscape pb-safe relative z-30 grid shrink-0 grid-cols-5 border-t border-line bg-panel lg:hidden">
      {NAV_ITEMS.map(([k, icon, label]) => {
        const on = tab === k;
        return (
          <button
            key={k}
            onClick={() => goTab(k)}
            className={`relative flex min-h-[58px] flex-col items-center justify-center gap-0.5 text-[11px] ${on ? 'font-semibold text-fg' : 'text-muted'}`}
            aria-current={on ? 'page' : undefined}
          >
            <span className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${on ? 'bg-accent text-on-accent' : ''}`}>
              <Icon name={icon} size={20} />
            </span>
            <span>{label}</span>
            {k === 'alerts' && activeAlerts > 0 && (
              <span className="absolute top-1 left-[calc(50%+8px)] min-w-[18px] rounded-full border-2 border-panel bg-down px-1 text-[10px] leading-[14px] font-bold text-white">
                {activeAlerts}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
