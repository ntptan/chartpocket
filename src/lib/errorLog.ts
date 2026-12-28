// Sends errors from the user's device to Supabase (client_errors) so they can be fixed without a screenshot.
import { supabase } from './supabase';
import { useAuth } from '../store/authStore';

// network hiccups and browser noise, not bugs
const IGNORE = /failed to fetch|load failed|networkerror|network request failed|aborterror|aborted|resizeobserver loop|timed? ?out|the operation was aborted/i;
const MAX = 10; // per session, so a crash loop cannot flood the table
const seen = new Set<string>();

export function logError(err: unknown, place: string) {
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err ?? null));
  const message = (e.message || String(err)).slice(0, 1000);
  if (IGNORE.test(message) || seen.size >= MAX || seen.has(message)) return;
  seen.add(message);
  const user = useAuth.getState().user;
  if (!supabase || !user) return;
  void supabase
    .from('client_errors')
    .insert({
      user_id: user.id,
      message,
      stack: (e.stack ?? '').slice(0, 5000),
      place: place.slice(0, 200),
      version: __APP_VERSION__,
      ua: navigator.userAgent.slice(0, 400),
    })
    .then(
      () => {},
      () => {}, // logging must never throw
    );
}

export function watchErrors() {
  addEventListener('error', (ev) => logError(ev.error ?? ev.message, 'window'));
  addEventListener('unhandledrejection', (ev) => logError(ev.reason, 'promise'));
}
