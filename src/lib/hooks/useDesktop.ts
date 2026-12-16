import { useSyncExternalStore } from 'react';

// one breakpoint for the whole app: Tailwind's `lg`
const Q = '(min-width: 1024px)';
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(Q) : null;
const sub = (cb: () => void) => {
  mq?.addEventListener('change', cb);
  return () => mq?.removeEventListener('change', cb);
};

/** True on a wide screen (computer / large tablet landscape): side menu, three-column chart. */
export function useDesktop(): boolean {
  return useSyncExternalStore(
    sub,
    () => !!mq?.matches,
    () => false,
  );
}
