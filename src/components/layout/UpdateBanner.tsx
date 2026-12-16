import { useRegisterSW } from 'virtual:pwa-register/react';

export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // check for a new version every hour while the app is open
      if (reg) setInterval(() => reg.update(), 3600_000);
    },
  });
  if (!needRefresh) return null;
  return (
    <div className="pb-safe fixed inset-x-0 bottom-0 z-50 flex items-center gap-2 bg-accent px-4 py-3 text-sm text-on-accent">
      <span className="flex-1 font-medium">มีเวอร์ชันใหม่</span>
      <button className="tap rounded-lg px-3 font-semibold" onClick={() => setNeedRefresh(false)}>
        ไว้ทีหลัง
      </button>
      <button className="tap rounded-lg bg-on-accent px-3 font-semibold text-accent" onClick={() => updateServiceWorker(true)}>
        อัปเดต
      </button>
    </div>
  );
}
