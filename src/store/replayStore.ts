import { create } from 'zustand';

/**
 * Replay: hide the bars after a chosen point and bring them back one at a time, to practise reading
 * a chart without seeing what came next. The chart (ChartView) owns the bars; this store carries the
 * mode, the controls' state and commands from the controls in the header.
 */
export type ReplayCmd = 'step' | 'back' | 'exit';

interface ReplayState {
  mode: 'off' | 'pick' | 'on';
  playing: boolean;
  /** bars per second */
  speed: 1 | 2 | 4;
  /** current bar time (unix s), bars still hidden */
  time: number | null;
  hidden: number;
  cmd: { type: ReplayCmd; n: number } | null;
  pick: () => void;
  cancelPick: () => void;
  send: (type: ReplayCmd) => void;
  set: (p: Partial<Pick<ReplayState, 'mode' | 'playing' | 'speed' | 'time' | 'hidden'>>) => void;
}

export const useReplay = create<ReplayState>()((set) => ({
  mode: 'off',
  playing: false,
  speed: 1,
  time: null,
  hidden: 0,
  cmd: null,
  pick: () => set({ mode: 'pick', playing: false }),
  cancelPick: () => set({ mode: 'off' }),
  send: (type) => set((s) => ({ cmd: { type, n: (s.cmd?.n ?? 0) + 1 } })),
  set: (p) => set(p),
}));
