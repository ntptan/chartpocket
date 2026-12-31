// Market open/closed badge, used on the chart header too (kept apart so the markets page can load lazily).
import { useEffect, useState } from 'react';
import { isGold, isSET, isUS } from '../../lib/data/symbols';
import { providerFor } from '../../lib/data/providers';
import { marketSession, openCountdownTh, SESSION_LABEL, SET_LABEL, setHoliday, setSession, type MarketSession } from '../../lib/data/marketClock';

export function useSessionNow(): MarketSession {
  const [s, setS] = useState(marketSession());
  useEffect(() => {
    const iv = setInterval(() => setS(marketSession()), 30_000);
    return () => clearInterval(iv);
  }, []);
  return s;
}

const SESSION_DOT: Record<MarketSession, string> = { open: 'bg-up', pre: 'bg-accent', post: 'bg-accent', closed: 'bg-muted' };

/** Session of the symbol's market: US / Thai stocks, or "open 24h" for crypto. */
export function MarketBadge({ symbol }: { symbol: string }) {
  if (isUS(symbol)) return <SessionBadge />;
  if (isSET(symbol)) return <SetBadge symbol={symbol} />;
  if (isGold(symbol)) return <>ราคารับซื้อ · สมาคมค้าทองคำ</>;
  return <>คริปโต · เปิด 24 ชม.</>;
}

function SetBadge({ symbol }: { symbol: string }) {
  const [s, setS] = useState(setSession());
  const [holiday, setHol] = useState(false);
  useEffect(() => {
    let off = false;
    // a weekday with no trade today after 10:15 = holiday (checked from the last trade's time)
    const check = () => {
      setS(setSession());
      const now = Date.now();
      if (new Date(now + 7 * 3600_000).getUTCDay() % 6 === 0) return setHol(false);
      providerFor(symbol)
        .getQuotes([symbol])
        .then((q) => !off && setHol(setHoliday(q[0]?.time, now)))
        .catch(() => undefined);
    };
    check();
    const iv = setInterval(check, 5 * 60_000);
    return () => {
      off = true;
      clearInterval(iv);
    };
  }, [symbol]);
  const open = s === 'open' && !holiday;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${open ? 'bg-up' : 'bg-muted'}`} />
      {holiday ? 'ตลาดหุ้นไทยปิด · วันหยุด' : SET_LABEL[s]}
      {!open && !holiday && <span className="text-muted">· 10:00–16:30 น.</span>}
    </span>
  );
}

export function SessionBadge() {
  const s = useSessionNow();
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${SESSION_DOT[s]}`} />
      {SESSION_LABEL[s]}
      {s !== 'open' && <span className="text-muted">· {openCountdownTh()}</span>}
    </span>
  );
}
