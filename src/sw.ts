/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
// offline shell: every navigation serves index.html
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

interface PushPayload {
  title?: string;
  body?: string;
  symbol?: string;
  dca?: string;
  tag?: string;
}

self.addEventListener('push', (event) => {
  let data: PushPayload = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    data = { body: event.data?.text() };
  }
  const title = data.title ?? 'ChartPocket';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body ?? '',
      icon: 'icons/icon-192.png',
      badge: 'icons/badge-96.png',
      tag: data.tag,
      data: { symbol: data.symbol, dca: data.dca },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const nd = (event.notification.data ?? {}) as { symbol?: string; dca?: string };
  const symbol = nd.symbol;
  const url = new URL(self.registration.scope);
  if (nd.dca) url.hash = `dca=${encodeURIComponent(nd.dca)}`;
  else if (symbol) url.hash = `symbol=${encodeURIComponent(symbol)}`;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of all) {
        if ('focus' in c) {
          await (c as WindowClient).focus();
          c.postMessage(nd.dca ? { type: 'OPEN_DCA', id: nd.dca } : { type: 'OPEN_SYMBOL', symbol });
          return;
        }
      }
      await self.clients.openWindow(url.href);
    })(),
  );
});
