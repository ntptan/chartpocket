import { create } from 'zustand';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useUi } from './uiStore';

interface AuthState {
  user: User | null;
  ready: boolean;
  syncing: boolean;
  /** opened from a reset-password email: ask for a new password */
  recovery: boolean;
  lastSync: number;
  setSyncing: (b: boolean) => void;
  setLastSync: (n: number) => void;
}

export const useAuth = create<AuthState>()((set) => ({
  user: null,
  ready: !supabase,
  syncing: false,
  recovery: false,
  lastSync: 0,
  setSyncing: (syncing) => set({ syncing }),
  setLastSync: (lastSync) => set({ lastSync }),
}));

if (supabase) {
  supabase.auth.getSession().then(({ data }) => useAuth.setState({ user: data.session?.user ?? null, ready: true }));
  supabase.auth.onAuthStateChange((e, session) => {
    useAuth.setState({ user: session?.user ?? null, ready: true });
    if (e === 'PASSWORD_RECOVERY') {
      useAuth.setState({ recovery: true });
      useUi.getState().goTab('settings');
    }
  });
}

export const BASE_URL = `${location.origin}${import.meta.env.BASE_URL}`;

export async function signInWithEmail(email: string): Promise<void> {
  if (!supabase) throw new Error('เวอร์ชันนี้ยังไม่ได้ตั้งค่าการซิงก์');
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: BASE_URL } });
  if (error) throw error;
}

const need = () => {
  if (!supabase) throw new Error('เวอร์ชันนี้ยังไม่ได้ตั้งค่าการซิงก์');
  return supabase;
};

/** Supabase auth errors in Thai (English text is kept for anything unknown). */
export function authError(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (/invalid login credentials/i.test(m)) return 'อีเมลหรือรหัสผ่านไม่ถูก — ถ้าเคยเข้าด้วยลิงก์ทางอีเมลและยังไม่เคยตั้งรหัส กด "ลืมรหัสผ่าน"';
  if (/email not confirmed/i.test(m)) return 'ยังไม่ได้ยืนยันอีเมล — เปิดลิงก์ในอีเมลที่ส่งไปก่อน แล้วกลับมาเข้าสู่ระบบ';
  if (/already registered|already exists/i.test(m)) return 'อีเมลนี้มีบัญชีแล้ว — เข้าสู่ระบบ หรือกด "ลืมรหัสผ่าน"';
  if (/rate limit|too many|security purposes/i.test(m)) return 'ส่งอีเมลบ่อยเกินไป รอสักครู่แล้วลองใหม่';
  if (/password should be|weak password|at least/i.test(m)) return 'รหัสผ่านสั้นไป ต้องมีอย่างน้อย 6 ตัว';
  if (/same password|different from the old/i.test(m)) return 'รหัสใหม่ต้องไม่ซ้ำรหัสเดิม';
  if (/failed to fetch|network/i.test(m)) return 'ต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง';
  return m;
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  const { error } = await need().auth.signInWithPassword({ email, password });
  if (error) throw error;
}

/** 'confirm' = account created, confirmation email sent · 'in' = signed in right away · 'exists' = email already has an account */
export async function signUpWithPassword(email: string, password: string): Promise<'confirm' | 'in' | 'exists'> {
  const { data, error } = await need().auth.signUp({ email, password, options: { emailRedirectTo: BASE_URL } });
  if (error) throw error;
  if (data.session) return 'in';
  // Supabase hides existing accounts behind a fake user with no identities
  return data.user && data.user.identities?.length === 0 ? 'exists' : 'confirm';
}

export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await need().auth.resetPasswordForEmail(email, { redirectTo: BASE_URL });
  if (error) throw error;
}

export async function setPassword(password: string): Promise<void> {
  const { error } = await need().auth.updateUser({ password });
  if (error) throw error;
  useAuth.setState({ recovery: false });
}

export async function signOut(): Promise<void> {
  await supabase?.auth.signOut();
}
