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
  email_verified?: boolean;
  has_password?: boolean;
  auth_provider?: 'email' | 'google' | 'guest' | string;
  deletion_requested_at?: string | null;
  deletion_scheduled_for?: string | null;
}

export interface GoogleAuthResult {
  user: User;
  linkedGuest: boolean;
  alreadyExists: boolean;
  deletionCancelled?: boolean;
}

export interface RegisterResult {
  requiresVerification: boolean;
  email: string;
  message: string;
  resendCooldownSeconds: number;
}

interface AuthState {
  user: User | null;
  hydrated: boolean;
  pendingOnboarding: Record<string, unknown> | null;
  authNotice: string | null;
  hydrate: () => Promise<void>;
  login: (email: string, password: string) => Promise<User>;
  loginAsGuest: (opts?: { currency?: string; seedDemo?: boolean }) => Promise<User>;
  loginWithGoogle: (tokens: { id_token?: string; access_token?: string }) => Promise<GoogleAuthResult>;
  register: (fullName: string, email: string, password: string) => Promise<RegisterResult>;
  verifyEmail: (email: string, code: string) => Promise<User>;
  resendVerification: (email: string) => Promise<{ message: string; resendCooldownSeconds: number }>;
  forgotPassword: (email: string) => Promise<{ message: string; resendCooldownSeconds: number }>;
  resetPassword: (email: string, code: string, newPassword: string) => Promise<string>;
  setPassword: (newPassword: string, currentPassword?: string) => Promise<{ user: User; message: string }>;
  logout: (opts?: { deleteGuest?: boolean }) => Promise<void>;
  setPendingOnboarding: (draft: Record<string, unknown> | null) => void;
  setUser: (user: User) => void;
  consumeAuthNotice: () => string | null;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  hydrated: false,
  pendingOnboarding: null,
  authNotice: null,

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
    const res = await apiRequest<{
      access_token: string;
      user: User;
      deletion_cancelled?: boolean;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
      skipAuthRedirect: true,
    });
    await setStoredToken(res.access_token);
    set({
      user: res.user,
      authNotice: res.deletion_cancelled
        ? 'Welcome back! Your scheduled account deletion has been cancelled.'
        : null,
    });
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
    set({ user: res.user, authNotice: null });
    return res.user;
  },

  loginWithGoogle: async (tokens) => {
    const res = await apiRequest<{
      access_token: string;
      user: User;
      linked_guest?: boolean;
      already_exists?: boolean;
      deletion_cancelled?: boolean;
    }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify(tokens),
    });
    await setStoredToken(res.access_token);
    set({
      user: res.user,
      authNotice: res.deletion_cancelled
        ? 'Welcome back! Your scheduled account deletion has been cancelled.'
        : null,
    });
    return {
      user: res.user,
      linkedGuest: Boolean(res.linked_guest),
      alreadyExists: Boolean(res.already_exists),
      deletionCancelled: Boolean(res.deletion_cancelled),
    };
  },

  register: async (fullName, email, password) => {
    const res = await apiRequest<{
      requires_verification: boolean;
      email: string;
      message: string;
      resend_cooldown_seconds?: number;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ full_name: fullName, email, password }),
      skipAuthRedirect: true,
    });
    return {
      requiresVerification: Boolean(res.requires_verification),
      email: res.email || email,
      message: res.message || `We sent a 6-digit verification code to ${email}.`,
      resendCooldownSeconds: res.resend_cooldown_seconds ?? 60,
    };
  },

  verifyEmail: async (email, code) => {
    const res = await apiRequest<{ access_token: string; user: User }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
      skipAuthRedirect: true,
    });
    await setStoredToken(res.access_token);
    set({ user: res.user, authNotice: null });
    return res.user;
  },

  resendVerification: async (email) => {
    const res = await apiRequest<{ message: string; resend_cooldown_seconds?: number }>(
      '/api/auth/resend-verification',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
        skipAuthRedirect: true,
      }
    );
    return {
      message: res.message || 'Verification code sent.',
      resendCooldownSeconds: res.resend_cooldown_seconds ?? 60,
    };
  },

  forgotPassword: async (email) => {
    const res = await apiRequest<{ message: string; resend_cooldown_seconds?: number }>(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
        skipAuthRedirect: true,
      }
    );
    return {
      message: res.message || "If an account exists, we've sent a 6-digit reset code.",
      resendCooldownSeconds: res.resend_cooldown_seconds ?? 60,
    };
  },

  resetPassword: async (email, code, newPassword) => {
    const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, code, new_password: newPassword }),
      skipAuthRedirect: true,
    });
    return res.message || 'Password updated successfully.';
  },

  setPassword: async (newPassword, currentPassword) => {
    const res = await apiRequest<{ user: User; message: string }>('/api/auth/set-password', {
      method: 'POST',
      body: JSON.stringify({
        new_password: newPassword,
        ...(currentPassword ? { current_password: currentPassword } : {}),
      }),
    });
    set({ user: res.user });
    return { user: res.user, message: res.message || 'Password saved.' };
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
    set({ user: null, pendingOnboarding: null, authNotice: null });
  },

  setPendingOnboarding: (draft) => set({ pendingOnboarding: draft }),
  setUser: (user) => set({ user }),
  consumeAuthNotice: () => {
    const msg = get().authNotice;
    if (msg) set({ authNotice: null });
    return msg;
  },
}));
