import { useEffect, useRef, useState } from 'react';
import type { SymbolInfo } from '../../types';
import { searchAll } from '../../lib/data/providers';
import { hasAlpaca, useSettings } from '../../store/settingsStore';
import { useWatchlist } from '../../store/watchlistStore';
import { useUi } from '../../store/uiStore';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';

/** Search box + results list, reusable inside other forms. */
export function SymbolPicker({ onPick, autoFocus = false }: { onPick: (s: SymbolInfo) => void; autoFocus?: boolean }) {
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
            placeholder="พิมพ์ชื่อ เช่น AAPL, NVDA, BTC"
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
            มีหุ้น US ยอดนิยมให้เลือกแล้ว · ค้นได้ทุกตัวและดูราคาได้เมื่อใส่ Alpaca key (ฟรี) —{' '}
            <button className="font-medium text-accent-ink underline" onClick={() => useUi.getState().open('settings')}>
              ไปที่ตั้งค่า
            </button>
          </p>
        )}
        {err && <p className="mt-2 text-xs text-down">{err}</p>}
      </div>
      {busy && !res.length && <p className="py-6 text-center text-sm text-muted">กำลังค้นหา…</p>}
      {!busy && !res.length && (
        <p className="py-6 text-center text-sm text-muted">{hasAlpaca() ? 'ไม่พบชื่อนี้' : 'ไม่พบชื่อนี้ — หุ้น US ตัวอื่นค้นได้เมื่อใส่ Alpaca key'}</p>
      )}
      <ul>
        {res.map((s) => (
          <li key={s.id} className="flex items-center border-b border-line">
            <button className="flex min-h-12 flex-1 items-center gap-3 text-left" onClick={() => onPick(s)}>
              <span className={`w-12 shrink-0 rounded-md py-0.5 text-center text-[11px] font-semibold ${s.market === 'US' ? 'bg-[#5b8def]/15 text-[#5b8def]' : 'bg-accent/15 text-accent-ink'}`}>
                {s.market === 'US' ? 'หุ้น US' : 'คริปโต'}
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">{s.ticker}</span>
                {s.name && <span className="block truncate text-xs text-muted">{s.name}</span>}
              </span>
            </button>
            <button
              className={`tap flex items-center justify-center ${wl.includes(s.id) ? 'text-accent' : 'text-muted'}`}
              aria-label={wl.includes(s.id) ? 'เอาออกจากรายการติดตาม' : 'เพิ่มในรายการติดตาม'}
              onClick={() => (wl.includes(s.id) ? useWatchlist.getState().remove(s.id) : useWatchlist.getState().add(s.id))}
            >
              <Icon name="star" className={wl.includes(s.id) ? "fill-current" : ""} />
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
    <BottomSheet title="ค้นหา" onClose={close} tall>
      <p className="-mt-1 mb-2 text-xs text-muted">แตะชื่อเพื่อดูกราฟ · แตะ ☆ เพื่อเพิ่มในรายการติดตาม</p>
      <SymbolPicker onPick={(s) => useUi.getState().showChart(s.id)} />
    </BottomSheet>
  );
}
