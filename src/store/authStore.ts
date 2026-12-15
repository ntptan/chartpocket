import { create } from 'zustand';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

interface AuthState {
  user: User | null;
  ready: boolean;
  syncing: boolean;
  lastSync: number;
  setSyncing: (b: boolean) => void;
  setLastSync: (n: number) => void;
}

export const useAuth = create<AuthState>()((set) => ({
  user: null,
  ready: !supabase,
  syncing: false,
  lastSync: 0,
  setSyncing: (syncing) => set({ syncing }),
  setLastSync: (lastSync) => set({ lastSync }),
}));

if (supabase) {
  supabase.auth.getSession().then(({ data }) => useAuth.setState({ user: data.session?.user ?? null, ready: true }));
  supabase.auth.onAuthStateChange((_e, session) => useAuth.setState({ user: session?.user ?? null, ready: true }));
}

export const BASE_URL = `${location.origin}${import.meta.env.BASE_URL}`;

export async function signInWithEmail(email: string): Promise<void> {
  if (!supabase) throw new Error('Sync is not configured in this build.');
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: BASE_URL } });
  if (error) throw error;
}

export async function signInWithGoogle(): Promise<void> {
  if (!supabase) throw new Error('Sync is not configured in this build.');
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: BASE_URL } });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  await supabase?.auth.signOut();
}
