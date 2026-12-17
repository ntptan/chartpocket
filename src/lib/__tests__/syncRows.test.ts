import { describe, expect, it } from 'vitest';
import { alertToRow, merge, rowToAlert } from '../syncRows';
import type { Alert } from '../../types';

const alert: Alert = { id: 'a', symbol: 'BINANCE:BTCUSDT', type: 'price', params: { price: 1, direction: 'up' }, repeat: 'once', active: true, updatedAt: 5 };

describe('syncRows', () => {
  it('a re-armed alert clears the server "already fired" stamp', () => {
    expect(alertToRow(alert, 'u').last_triggered_at).toBeNull();
    expect(alertToRow({ ...alert, lastTriggeredAt: 1_700_000_000_000 }, 'u').last_triggered_at).toBe(new Date(1_700_000_000_000).toISOString());
  });

  it('row → alert → row keeps the fields', () => {
    const back = rowToAlert({ ...alertToRow(alert, 'u'), last_price: null, peak_price: null });
    expect(back).toMatchObject({ id: 'a', params: alert.params, active: true, updatedAt: 5, lastTriggeredAt: undefined });
  });

  it('merge: newest wins, local-only rows are pushed', () => {
    const local = [{ id: '1', updatedAt: 2, v: 'l' }, { id: '2', updatedAt: 9, v: 'l' }, { id: '3', updatedAt: 1, v: 'l' }];
    const remote = [{ id: '1', updatedAt: 5, v: 'r' }, { id: '2', updatedAt: 3, v: 'r' }];
    const { merged, toPush } = merge(local, remote);
    expect(merged.find((x) => x.id === '1')?.v).toBe('r');
    expect(merged.find((x) => x.id === '2')?.v).toBe('l');
    expect(toPush.map((x) => x.id).sort()).toEqual(['2', '3']);
  });
});
