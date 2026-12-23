import { describe, expect, it } from 'vitest';
import { barSignal, evaluateAlert, portfolioSummary, type EAlert } from '..';

const flat = (n: number, v = 100) => Array.from({ length: n }, () => v);

describe('barSignal', () => {
  it('breakout: new high / low of N earlier closes', () => {
    const c = [...flat(60), 101];
    expect(barSignal({ indicator: 'breakout', bars: 50, tf: '1d' }, c)).toMatch(/สูงสุดในรอบ 50 แท่ง/);
    expect(barSignal({ indicator: 'breakout', bars: 50, direction: 'down' }, c)).toBeNull();
    expect(barSignal({ indicator: 'breakout', bars: 50 }, [...flat(60), 99])).toMatch(/ต่ำสุด/);
    expect(barSignal({ indicator: 'breakout', bars: 50 }, [...flat(60), 100])).toBeNull();
    expect(barSignal({ indicator: 'breakout', bars: 50 }, flat(20))).toBeNull();
  });

  it('volume: last bar vs 20-bar average, side by candle direction', () => {
    const c = [...flat(30), 105];
    const v = [...flat(30, 10), 40];
    expect(barSignal({ indicator: 'volume', mult: 3 }, c, v)).toMatch(/4\.0 เท่า.*\+5\.00%/);
    expect(barSignal({ indicator: 'volume', mult: 5 }, c, v)).toBeNull();
    expect(barSignal({ indicator: 'volume', mult: 3, direction: 'down' }, c, v)).toBeNull();
    expect(barSignal({ indicator: 'volume', mult: 3 }, c, v.slice(1))).toBeNull();
  });

  it('ma_cross: close crosses the average', () => {
    const c = [...flat(60), 90, 110];
    expect(barSignal({ indicator: 'ma_cross', ma: 'sma', period: 20 }, c)).toMatch(/ยืนเหนือ SMA 20/);
    expect(barSignal({ indicator: 'ma_cross', ma: 'sma', period: 20, direction: 'down' }, c)).toBeNull();
    expect(barSignal({ indicator: 'ma_cross', ma: 'ema', period: 20 }, [...flat(60), 110, 90])).toMatch(/หลุดใต้ EMA 20/);
    expect(barSignal({ indicator: 'ma_cross', ma: 'ema', period: 200 }, c)).toBeNull();
  });

  it('macd_cross: crossing of MACD and its signal', () => {
    const down = Array.from({ length: 100 }, (_, i) => 200 - i);
    expect(barSignal({ indicator: 'macd_cross' }, [...down, 150])).toMatch(/ตัดขึ้น.*ใต้ศูนย์/);
    expect(barSignal({ indicator: 'macd_cross' }, down)).toBeNull();
    expect(barSignal({ indicator: 'macd_cross' }, down.slice(0, 50))).toBeNull();
  });
});

describe('summary alert', () => {
  const a: EAlert = { id: 's', symbol: null, type: 'summary', params: { at: '08:30' }, repeat: 'every', cooldownMin: 720, active: true };
  it('fires in a 2-minute window at the local time', () => {
    expect(evaluateAlert(a, { now: 0, localMin: 510, summary: 'x' }).fire).toBe(true);
    expect(evaluateAlert(a, { now: 0, localMin: 511, summary: 'x' }).fire).toBe(true);
    expect(evaluateAlert(a, { now: 0, localMin: 512, summary: 'x' }).fire).toBe(false);
    expect(evaluateAlert(a, { now: 0, localMin: 509, summary: 'x' }).fire).toBe(false);
    expect(evaluateAlert(a, { now: 0, localMin: 510 }).fire).toBe(false);
    expect(evaluateAlert({ ...a, params: { at: '25:00' } }, { now: 0, localMin: 510, summary: 'x' }).fire).toBe(false);
  });
  it('wraps around midnight', () => {
    expect(evaluateAlert({ ...a, params: { at: '23:59' } }, { now: 0, localMin: 0, summary: 'x' }).fire).toBe(true);
  });

  it('portfolioSummary text', () => {
    expect(portfolioSummary([])).toBeNull();
    const t = portfolioSummary([
      { symbol: 'BINANCE:BTCUSDT', value: 1100, change: 100, pct: 10 },
      { symbol: 'US:NVDA', value: 900, change: -100, pct: -10 },
    ])!;
    expect(t).toBe('พอร์ต $2,000 · วันนี้ +$0 (+0.00%) · ขึ้นมากสุด BTCUSDT +10.00% · ลงมากสุด NVDA -10.00%');
    expect(portfolioSummary([{ symbol: 'US:A', value: 90, change: -10, pct: -10 }])).toBe('พอร์ต $90 · วันนี้ -$10 (-10.00%)');
    expect(portfolioSummary([{ symbol: 'US:A', value: 90, change: -10, pct: -10 }], 33)).toBe('พอร์ต ฿2,970 · วันนี้ -฿330 (-10.00%)');
  });
});
