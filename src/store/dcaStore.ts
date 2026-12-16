import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DcaPlan } from '../types';
import { uid } from '../lib/format';

interface DcaState {
  plans: DcaPlan[];
  add: (p: Omit<DcaPlan, 'id' | 'createdAt' | 'updatedAt'>) => DcaPlan;
  update: (id: string, p: Partial<DcaPlan>) => void;
  remove: (id: string) => void;
  /** round bought or skipped */
  markDone: (id: string, round: string) => void;
  replaceAll: (p: DcaPlan[]) => void;
}

export const useDca = create<DcaState>()(
  persist(
    (set) => ({
      plans: [],
      add: (p) => {
        const now = Date.now();
        const plan: DcaPlan = { ...p, id: uid(), createdAt: now, updatedAt: now };
        set((s) => ({ plans: [...s.plans, plan] }));
        return plan;
      },
      update: (id, p) => set((s) => ({ plans: s.plans.map((x) => (x.id === id ? { ...x, ...p, updatedAt: Date.now() } : x)) })),
      remove: (id) => set((s) => ({ plans: s.plans.map((x) => (x.id === id ? { ...x, active: false, deletedAt: Date.now(), updatedAt: Date.now() } : x)) })),
      markDone: (id, round) =>
        set((s) => ({ plans: s.plans.map((x) => (x.id === id && (!x.lastDoneOn || x.lastDoneOn < round) ? { ...x, lastDoneOn: round, updatedAt: Date.now() } : x)) })),
      replaceAll: (plans) => set({ plans }),
    }),
    { name: 'cp-dca', version: 1 },
  ),
);
