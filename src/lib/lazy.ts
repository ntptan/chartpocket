import { lazy, type ComponentType } from 'react';

const KEY = 'cp-chunk-reload';

/** React.lazy for a named export. A chunk that fails to load (a new version replaced the files) reloads the page once. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any props, as React.lazy itself
export function lazyNamed<K extends string, C extends ComponentType<any>>(load: () => Promise<Record<K, C>>, name: K) {
  return lazy(() =>
    load().then(
      (m) => ({ default: m[name] }),
      (err) => {
        const last = Number(sessionStorage.getItem(KEY) || 0);
        if (Date.now() - last < 60_000) throw err; // already reloaded: let the error screen show
        sessionStorage.setItem(KEY, String(Date.now()));
        location.reload();
        return new Promise<never>(() => {});
      },
    ),
  );
}
