import { useUi, type SheetName } from '../../store/uiStore';
import { useAlerts } from '../../store/alertStore';
import { Icon } from '../common/Icon';

const ITEMS: [SheetName, string, string][] = [
  ['indicators', 'chart', 'Indicators'],
  ['draw', 'pencil', 'Draw'],
  ['watchlist', 'star', 'Watchlist'],
  ['portfolio', 'wallet', 'Portfolio'],
  ['alerts', 'bell', 'Alerts'],
  ['settings', 'gear', 'Settings'],
];

export function BottomNav() {
  const sheet = useUi((s) => s.sheet);
  const open = useUi((s) => s.open);
  const activeAlerts = useAlerts((s) => s.alerts.filter((a) => a.active && !a.deletedAt).length);
  return (
    <nav className="hide-landscape pb-safe grid shrink-0 grid-cols-6 border-t border-line bg-panel">
      {ITEMS.map(([k, icon, label]) => (
        <button
          key={k}
          onClick={() => open(k)}
          className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] ${sheet === k ? 'text-accent' : 'text-muted'}`}
          aria-label={label}
        >
          <Icon name={icon} />
          <span>{label}</span>
          {k === 'alerts' && activeAlerts > 0 && (
            <span className="absolute top-1.5 right-[calc(50%-18px)] min-w-4 rounded-full bg-yellow-500 px-1 text-[10px] leading-4 font-bold text-black">
              {activeAlerts}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
