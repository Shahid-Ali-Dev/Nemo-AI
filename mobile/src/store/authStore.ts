// mobile/src/store/authStore.ts
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest, getStoredToken, setStoredToken } from '../services/api';
import { useFinanceStore } from './financeStore';

const CACHED_USER_KEY = 'nemo_cached_user_v1';
let activeVerifyPromise: Promise<void> | null = null;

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
  hasToken: boolean;
  serverStatus: ServerSyncStatus;
  verifySession: () => Promise<void>;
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

async function getCachedUser(): Promise<User | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

async function setCachedUser(user: User | null): Promise<void> {
  try {
    if (user) {
      await AsyncStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    } else {
      await AsyncStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // Non-fatal storage error
  }
}

export type ServerSyncStatus = 'idle' | 'waking' | 'synced' | 'offline';

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  hydrated: false,
  hasToken: false,
  serverStatus: 'idle',
  pendingOnboarding: null,
  authNotice: null,

  hydrate: async () => {
    const [token, cachedUser] = await Promise.all([
      getStoredToken(),
      getCachedUser(),
    ]);

    if (!token) {
      if (cachedUser) await setCachedUser(null);
      set({ user: null, hasToken: false, hydrated: true, serverStatus: 'idle' });
      return;
    }

    // 1. Instant local restore — lets the app enter /(tabs)/home immediately
    if (cachedUser) {
      set({
        user: cachedUser,
        hasToken: true,
        hydrated: true,
        serverStatus: 'waking',
      });
      // Verify & refresh quietly in the background
      get().verifySession();
      return;
    }

    // 2. Fallback: token exists, but no cached user yet (e.g., first launch after updating app)
    set({ hasToken: true, hydrated: true, serverStatus: 'waking' });
    get().verifySession();
  },

  verifySession: async () => {
    if (activeVerifyPromise) return activeVerifyPromise;

    activeVerifyPromise = (async () => {
      const token = await getStoredToken();
      if (!token) {
        set({ user: null, hasToken: false, serverStatus: 'idle' });
        return;
      }

      set({ serverStatus: 'waking' });
      try {
        const res = await apiRequest<{ user: User }>('/api/auth/me', {
          skipAuthRedirect: true,
          timeoutMs: 30000,
          maxRetries: 2, // Covers up to ~65s of Render + Neon cold start
        });

        // Guard against user logging out or switching accounts while this request was in flight
        const currentToken = await getStoredToken();
        if (currentToken !== token) return;

        await setCachedUser(res.user);
        set({ user: res.user, hasToken: true, hydrated: true, serverStatus: 'synced' });

        if (res.user.onboarding_completed) {
          const finance = useFinanceStore.getState();
          finance.fetchDashboard();
          finance.fetchTrends(6);
        }
      } catch (err: any) {
        const currentToken = await getStoredToken();
        if (currentToken !== token) return;

        if (err?.status === 401) {
          await Promise.all([setStoredToken(null), setCachedUser(null)]);
          useFinanceStore.getState().reset();
          set({ user: null, hasToken: false, hydrated: true, serverStatus: 'idle' });
        } else {
          set({ hydrated: true, serverStatus: 'offline' });
        }
      } finally {
        activeVerifyPromise = null;
      }
    })();

    return activeVerifyPromise;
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
    await Promise.all([setStoredToken(res.access_token), setCachedUser(res.user)]);
    set({
      user: res.user,
      hasToken: true,
      serverStatus: 'synced',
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
    await Promise.all([setStoredToken(res.access_token), setCachedUser(res.user)]);
    useFinanceStore.getState().reset();
    set({ user: res.user, hasToken: true, serverStatus: 'synced', authNotice: null });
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
    await Promise.all([setStoredToken(res.access_token), setCachedUser(res.user)]);
    set({
      user: res.user,
      hasToken: true,
      serverStatus: 'synced',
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
    await Promise.all([setStoredToken(res.access_token), setCachedUser(res.user)]);
    set({ user: res.user, hasToken: true, serverStatus: 'synced', authNotice: null });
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
    await setCachedUser(res.user);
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
    await Promise.all([setStoredToken(null), setCachedUser(null)]);
    useFinanceStore.getState().reset();
    set({
      user: null,
      hasToken: false,
      serverStatus: 'idle',
      pendingOnboarding: null,
      authNotice: null,
    });
  },

  setPendingOnboarding: (draft) => set({ pendingOnboarding: draft }),
  setUser: (user) => {
    setCachedUser(user);
    set({ user });
  },
  consumeAuthNotice: () => {
    const msg = get().authNotice;
    if (msg) set({ authNotice: null });
    return msg;
  },
}));
