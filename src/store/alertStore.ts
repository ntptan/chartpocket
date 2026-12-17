import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Alert } from '../types';
import { uid } from '../lib/format';

export interface AlertEvent {
  id: string;
  alertId: string | null;
  symbol: string | null;
  message: string;
  price?: number;
  source: 'client' | 'server';
  createdAt: number;
}

interface AlertState {
  alerts: Alert[];
  events: AlertEvent[];
  add: (a: Omit<Alert, 'id' | 'updatedAt' | 'active'> & { active?: boolean }) => Alert;
  /** every alert tied to a drawing (a deleted line takes them all) */
  removeLinked: (drawingId: string) => void;
  update: (id: string, p: Partial<Alert>) => void;
  remove: (id: string) => void;
  /** local state changes (lastPrice, peak) that should not bump updatedAt every tick */
  patchState: (id: string, p: Partial<Alert>) => void;
  addEvent: (e: Omit<AlertEvent, 'id' | 'createdAt'> & { createdAt?: number; id?: string }) => void;
  replaceAll: (a: Alert[]) => void;
  replaceEvents: (e: AlertEvent[]) => void;
}

export const useAlerts = create<AlertState>()(
  persist(
    (set) => ({
      alerts: [],
      events: [],
      add: (a) => {
        const al: Alert = { ...a, id: uid(), active: a.active ?? true, updatedAt: Date.now() };
        set((s) => ({ alerts: [...s.alerts, al] }));
        return al;
      },
      update: (id, p) => set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, ...p, updatedAt: Date.now() } : a)) })),
      remove: (id) =>
        set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, deletedAt: Date.now(), active: false, updatedAt: Date.now() } : a)) })),
      removeLinked: (drawingId) =>
        set((s) => ({
          alerts: s.alerts.map((a) => (a.drawingId === drawingId && !a.deletedAt ? { ...a, deletedAt: Date.now(), active: false, updatedAt: Date.now() } : a)),
        })),
      patchState: (id, p) => set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, ...p } : a)) })),
      addEvent: (e) =>
        set((s) => ({
          events: [{ id: e.id ?? uid(), createdAt: e.createdAt ?? Date.now(), ...e } as AlertEvent, ...s.events].slice(0, 300),
        })),
      replaceAll: (alerts) => set({ alerts }),
      replaceEvents: (events) => set({ events }),
    }),
    { name: 'cp-alerts', version: 1 },
  ),
);

export const liveAlerts = (alerts: Alert[]) => alerts.filter((a) => !a.deletedAt);
