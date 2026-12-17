import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { toast } from '../../store/uiStore';
import { Icon } from '../common/Icon';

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
    // a small card, not a full-width bar: above the bottom menu on a phone, bottom-right on a computer
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+68px)] z-50 flex items-center gap-3 rounded-2xl bg-panel py-2.5 pr-2.5 pl-3 shadow-2xl ring-1 ring-line lg:inset-x-auto lg:right-5 lg:bottom-5 lg:w-[22rem]"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent-ink">
        <Icon name="refresh" size={18} />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-sm font-semibold">มีเวอร์ชันใหม่</span>
        <span className="block text-xs text-muted">อัปเดตเพื่อใช้ฟีเจอร์ล่าสุด</span>
      </span>
      <button className="h-11 rounded-lg px-2.5 lg:h-9 text-xs font-medium text-muted hover:bg-panel2 hover:text-fg" onClick={() => setNeedRefresh(false)}>
        ไว้ทีหลัง
      </button>
      <button className="h-11 rounded-lg bg-accent lg:h-9 px-3.5 text-xs font-semibold text-on-accent hover:brightness-110" onClick={() => updateServiceWorker(true)}>
        อัปเดต
      </button>
    </div>
  );
}
