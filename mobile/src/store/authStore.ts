// mobile/src/store/authStore.ts
import { create } from 'zustand';
import { apiRequest, getStoredToken, setStoredToken } from '../services/api';
import { useFinanceStore } from './financeStore';

export interface User {
  id: string;
  email: string;
  full_name: string;
  currency: string;
  onboarding_completed: boolean;
  onboarding_step: number;
  is_guest?: boolean;
}

export interface GoogleAuthResult {
  user: User;
  linkedGuest: boolean;
  alreadyExists: boolean;
}

interface AuthState {
  user: User | null;
  hydrated: boolean;
  pendingOnboarding: Record<string, unknown> | null;
  hydrate: () => Promise<void>;
  login: (email: string, password: string) => Promise<User>;
  loginAsGuest: (opts?: { currency?: string; seedDemo?: boolean }) => Promise<User>;
  loginWithGoogle: (tokens: { id_token?: string; access_token?: string }) => Promise<GoogleAuthResult>;
  register: (fullName: string, email: string, password: string) => Promise<User>;
  logout: (opts?: { deleteGuest?: boolean }) => Promise<void>;
  setPendingOnboarding: (draft: Record<string, unknown> | null) => void;
  setUser: (user: User) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  hydrated: false,
  pendingOnboarding: null,

  hydrate: async () => {
    try {
      const token = await getStoredToken();
      if (!token) {
        set({ user: null, hydrated: true });
        return;
      }
      const res = await apiRequest<{ user: User }>('/api/auth/me', {
        skipAuthRedirect: true,
      });
      set({ user: res.user, hydrated: true });
    } catch (err: any) {
      // Only wipe the stored token on an actual 401 auth rejection, NOT on transient network/reload blips
      if (err?.status === 401) {
        await setStoredToken(null);
        set({ user: null, hydrated: true });
      } else {
        set({ hydrated: true });
      }
    }
  },

  login: async (email, password) => {
    const res = await apiRequest<{ access_token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    await setStoredToken(res.access_token);
    set({ user: res.user });
    return res.user;
  },

  loginAsGuest: async (opts) => {
    const res = await apiRequest<{ access_token: string; user: User }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({
        currency: opts?.currency || 'INR',
        seed_demo: opts?.seedDemo ?? true,
      }),
      skipAuthRedirect: true,
    });
    await setStoredToken(res.access_token);
    useFinanceStore.getState().reset();
    set({ user: res.user });
    return res.user;
  },

  loginWithGoogle: async (tokens) => {
    const res = await apiRequest<{
      access_token: string;
      user: User;
      linked_guest?: boolean;
      already_exists?: boolean;
    }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify(tokens),
    });
    await setStoredToken(res.access_token);
    set({ user: res.user });
    return {
      user: res.user,
      linkedGuest: Boolean(res.linked_guest),
      alreadyExists: Boolean(res.already_exists),
    };
  },

  register: async (fullName, email, password) => {
    const res = await apiRequest<{ access_token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ full_name: fullName, email, password }),
    });
    await setStoredToken(res.access_token);
    set({ user: res.user });
    return res.user;
  },

  logout: async (opts) => {
    const shouldDeleteGuest = Boolean(opts?.deleteGuest && get().user?.is_guest);
    if (shouldDeleteGuest) {
      await apiRequest('/api/settings/account', {
        method: 'DELETE',
        skipAuthRedirect: true,
      }).catch(() => {});
    }
    await setStoredToken(null);
    useFinanceStore.getState().reset();
    set({ user: null, pendingOnboarding: null });
  },

  setPendingOnboarding: (draft) => set({ pendingOnboarding: draft }),
  setUser: (user) => set({ user }),
}));