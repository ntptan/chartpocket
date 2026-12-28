import { useChart } from '../../store/chartStore';
import { useEffect, useRef, useState } from 'react';
import type { SymbolInfo } from '../../types';
import { searchAll } from '../../lib/data/providers';
import { info } from '../../lib/data/symbols';
import { useSettings } from '../../store/settingsStore';
import { useWatchlist } from '../../store/watchlistStore';
import { useUi } from '../../store/uiStore';
import { BottomSheet } from '../layout/BottomSheet';
import { Icon } from '../common/Icon';
import { setSlot } from '../chart/MiniChart';

/** Search box + results list, reusable inside other forms. */
/** `first`: ids listed on top while the box is empty (e.g. stocks you hold, when selling); the watchlist follows */
/** `only`: pick from these ids alone (selling: only what you hold) — no search */
export function SymbolPicker({ onPick, autoFocus = false, first, only }: { onPick: (s: SymbolInfo) => void; autoFocus?: boolean; first?: string[]; only?: string[] }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<SymbolInfo[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const wl = useWatchlist((s) => s.symbols);
  useSettings((s) => s.alpacaKey); // re-render when keys change
  const seq = useRef(0);

  useEffect(() => {
    const n = ++seq.current;
    if (only) {
      const k = q.trim().toUpperCase();
      setRes(only.map((id) => info(id)).filter((x) => !k || x.ticker.toUpperCase().includes(k) || (x.name ?? '').toUpperCase().includes(k)));
      return;
    }
    setBusy(true);
    const t = setTimeout(() => {
      searchAll(q)
        .then(({ results, errors }) => {
          if (n !== seq.current) return;
          const ids = [...new Set([...(first ?? []), ...useWatchlist.getState().symbols])]; // starred ones next, in watchlist order
          const top = q.trim() ? [] : ids.map((id) => results.find((r) => r.id === id) ?? info(id));
          setRes([...top, ...results.filter((r) => !top.some((t) => t.id === r.id))]);
          setErr(errors[0] ?? '');
        })
        .catch((e: Error) => n === seq.current && setErr(e.message))
        .finally(() => n === seq.current && setBusy(false));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `first` is fixed for the picker's life
  }, [q]);

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-4 bg-panel px-4 pb-2">
        <div className="relative">
          <Icon name="search" size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input
            className="field pl-9"
            placeholder="พิมพ์ชื่อ เช่น AAPL, PTT, BTC"
            value={q}
            autoFocus={autoFocus}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {err && <p className="mt-2 text-xs text-down">{err}</p>}
      </div>
      {busy && !res.length && <p className="py-6 text-center text-sm text-muted">กำลังค้นหา…</p>}
      {!busy && !res.length && (
        <p className="py-6 text-center text-sm text-muted">{only && !only.length ? 'ยังไม่มีหุ้นที่ถืออยู่' : 'ไม่พบชื่อนี้'}</p>
      )}
      <ul>
        {res.map((s) => (
          <li key={s.id} className="flex items-center border-b border-line">
            <button className="flex min-h-12 flex-1 items-center gap-3 text-left" onClick={() => onPick(s)}>
              <span className={`w-12 shrink-0 rounded-md py-0.5 text-center text-[11px] font-semibold ${s.market === 'US' ? 'bg-[#5b8def]/15 text-[#5b8def]' : s.market === 'SET' ? 'bg-[#3bb3a8]/15 text-[#3bb3a8]' : 'bg-accent/15 text-accent-ink'}`}>
                {s.market === 'US' ? 'หุ้น US' : s.market === 'SET' ? 'หุ้นไทย' : 'คริปโต'}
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
  // opened from "compare": the pick goes on the chart as a % line instead of opening it
  const compare = !!useUi((s) => s.sheetArg?.compare);
  const slot = useUi((s) => s.sheetArg?.slot) as number | undefined;
  if (typeof slot === 'number')
    return (
      <BottomSheet title={`กราฟที่ ${slot + 2}`} onClose={close} tall>
        <button
          className="mb-2 flex min-h-11 w-full items-center gap-2 rounded-xl bg-panel2 px-3 text-left text-sm font-semibold"
          onClick={() => {
            setSlot(slot, { symbol: null });
            close();
          }}
        >
          <Icon name="link" size={16} /> ใช้ตัวเดียวกับกราฟหลักเสมอ (ดูหลาย timeframe)
        </button>
        <SymbolPicker
          onPick={(s) => {
            setSlot(slot, { symbol: s.id });
            close();
          }}
        />
      </BottomSheet>
    );
  if (compare)
    return (
      <BottomSheet title="เปรียบเทียบกับ" onClose={close} tall>
        <p className="-mt-1 mb-2 text-xs text-muted">เลือกหุ้นหรือเหรียญมาวาดทับเป็นเส้น % เทียบกับตัวที่ดูอยู่ (ได้สูงสุด 3 ตัว)</p>
        <SymbolPicker
          onPick={(s) => {
            useChart.getState().addCompare(s.id);
            close();
          }}
        />
      </BottomSheet>
    );
  return (
    <BottomSheet title="ค้นหา" onClose={close} tall>
      <p className="-mt-1 mb-2 text-xs text-muted">แตะชื่อเพื่อดูกราฟ · แตะ ☆ เพื่อเพิ่มในรายการติดตาม</p>
      <SymbolPicker onPick={(s) => useUi.getState().showChart(s.id)} />
    </BottomSheet>
  );
}
