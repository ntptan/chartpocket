import { supabase, VAPID_PUBLIC_KEY, errMsg } from './supabase';
import { useAuth } from '../store/authStore';

export type PushState = 'unsupported' | 'needs-install' | 'not-configured' | 'signed-out' | 'denied' | 'off' | 'on';

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  if (!supabase || !VAPID_PUBLIC_KEY) return 'not-configured';
  if (!useAuth.getState().user) return 'signed-out';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

export async function enablePush(): Promise<void> {
  if (!supabase) throw new Error('Push is not configured in this build.');
  const user = useAuth.getState().user;
  if (!user) throw new Error('Sign in first to receive alerts when the app is closed.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications were not allowed.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
  const json = sub.toJSON();
  const { error } = await supabase
    .from('push_subscriptions')
    .upsert({ user_id: user.id, endpoint: json.endpoint, subscription: json, user_agent: navigator.userAgent }, { onConflict: 'endpoint' });
  if (error) throw new Error(errMsg(error));
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await supabase?.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}

export async function testPush(): Promise<void> {
  if (!supabase) throw new Error('Push is not configured.');
  const { error } = await supabase.functions.invoke('check-alerts', { body: { test: true } });
  if (error) throw new Error(errMsg(error));
}
