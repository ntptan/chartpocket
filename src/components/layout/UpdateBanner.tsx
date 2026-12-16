import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { toast } from '../../store/uiStore';

let swReg: ServiceWorkerRegistration | undefined;
let lastCheck = 0;
let showBanner: (() => void) | null = null;

/** Ask the server for a newer version. Returns true when one is on its way (the banner then appears). */
export async function checkForUpdate(manual = false): Promise<boolean> {
  if (!swReg) {
    if (manual) toast('ตรวจไม่ได้ในโหมดนี้ — ลองปิดแล้วเปิดแอปใหม่', 'info', 2500);
    return false;
  }
  lastCheck = Date.now();
  try {
    await swReg.update();
  } catch {
    if (manual) toast('ตรวจไม่ได้ — เช็กอินเทอร์เน็ตแล้วลองใหม่', 'error', 2500);
    return false;
  }
  if (swReg.waiting) {
    showBanner?.();
    return true;
  }
  if (swReg.installing) {
    if (manual) toast('พบเวอร์ชันใหม่ กำลังโหลด…', 'info', 2000);
    return true;
  }
  if (manual) toast('ใช้เวอร์ชันล่าสุดอยู่แล้ว', 'success', 2000);
  return false;
}

export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      swReg = reg;
      if (reg?.waiting) setNeedRefresh(true);
      // while the app stays open
      if (reg) setInterval(() => void checkForUpdate(), 3600_000);
    },
  });

  // iPhone resumes a home-screen app instead of reloading it, so also check whenever it comes back
  useEffect(() => {
    showBanner = () => setNeedRefresh(true);
    const onShow = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < 30_000) return;
      void checkForUpdate();
    };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    window.addEventListener('online', onShow);
    return () => {
      showBanner = null;
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
      window.removeEventListener('online', onShow);
    };
  }, [setNeedRefresh]);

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
