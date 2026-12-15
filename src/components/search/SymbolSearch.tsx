import { useEffect, useRef, useState } from 'react';
import type { SymbolInfo } from '../../types';
import { searchAll } from '../../lib/data/providers';
import { hasAlpaca, useSettings } from '../../store/settingsStore';
import { useWatchlist } from '../../store/watchlistStore';
import { useChart } from '../../store/chartStore';
import { useUi } from '../../store/uiStore';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';

/** Search box + results list, reusable inside other forms. */
export function SymbolPicker({ onPick, autoFocus = true }: { onPick: (s: SymbolInfo) => void; autoFocus?: boolean }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<SymbolInfo[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const wl = useWatchlist((s) => s.symbols);
  useSettings((s) => s.alpacaKey); // re-render when keys change
  const seq = useRef(0);

  useEffect(() => {
    const n = ++seq.current;
    setBusy(true);
    const t = setTimeout(() => {
      searchAll(q)
        .then(({ results, errors }) => {
          if (n !== seq.current) return;
          setRes(results);
          setErr(errors[0] ?? '');
        })
        .catch((e: Error) => n === seq.current && setErr(e.message))
        .finally(() => n === seq.current && setBusy(false));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-4 bg-panel px-4 pb-2">
        <div className="relative">
          <Icon name="search" size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input
            className="field pl-9"
            placeholder="BTC, ETH, AAPL, NVDA…"
            value={q}
            autoFocus={autoFocus}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {!hasAlpaca() && (
          <p className="mt-2 text-xs text-muted">
            US stocks need a free Alpaca key —{' '}
            <button className="text-accent underline" onClick={() => useUi.getState().open('settings')}>
              add it in Settings
            </button>
          </p>
        )}
        {err && <p className="mt-2 text-xs text-down">{err}</p>}
      </div>
      {busy && !res.length && <p className="py-6 text-center text-sm text-muted">Searching…</p>}
      {!busy && !res.length && <p className="py-6 text-center text-sm text-muted">No symbols found</p>}
      <ul>
        {res.map((s) => (
          <li key={s.id} className="flex items-center border-b border-line">
            <button className="flex min-h-12 flex-1 items-center gap-3 text-left" onClick={() => onPick(s)}>
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${s.market === 'US' ? 'bg-accent/15 text-accent' : 'bg-yellow-500/15 text-yellow-500'}`}>
                {s.market === 'US' ? 'US' : 'CRYPTO'}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">{s.ticker}</span>
                {s.name && <span className="block truncate text-xs text-muted">{s.name}</span>}
              </span>
            </button>
            <button
              className={`tap flex items-center justify-center ${wl.includes(s.id) ? 'text-yellow-500' : 'text-muted'}`}
              aria-label="Toggle watchlist"
              onClick={() => (wl.includes(s.id) ? useWatchlist.getState().remove(s.id) : useWatchlist.getState().add(s.id))}
            >
              <Icon name="star" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SearchSheet() {
  const close = useUi((s) => s.close);
  return (
    <BottomSheet title="Search symbol" onClose={close} tall>
      <SymbolPicker
        onPick={(s) => {
          useChart.getState().setSymbol(s.id);
          close();
        }}
      />
    </BottomSheet>
  );
}
