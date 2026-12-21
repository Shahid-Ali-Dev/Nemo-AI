// mobile/src/services/api.ts
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { File as ExpoFile } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

function resolveApiBaseUrl(): string {
  // 1. Production / EAS APK always uses the Render URL from eas.json
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, '');
  }

  // 2. Web browser local dev
  if (Platform.OS === 'web') {
    return 'http://localhost:8000';
  }

  // 3. Local dev on physical phone: grab the LAN IP Expo Go is using (e.g. "192.168.1.37")
  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost;
  if (hostUri) {
    const lanIp = hostUri.split(':')[0];
    if (/^\d+\.\d+\.\d+\.\d+$/.test(lanIp)) {
      return `http://${lanIp}:8000`;
    }
  }

  // 4. Fallback for Android Emulator (or iOS Simulator)
  return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';
}

export const API_BASE_URL = resolveApiBaseUrl();
const TOKEN_KEY = 'nemo_auth_token';

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;
let handlingUnauthorized = false;
let activeWarmPromise: Promise<boolean> | null = null;

export function registerUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler;
}

export async function getStoredToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function setStoredToken(token: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage === 'undefined') return;
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    return;
  }
  if (token) {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } else {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  }
}

export interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
  skipAuthRedirect?: boolean;
  maxRetries?: number;
  _retryAttempt?: number;
}

const TRANSIENT_WAKE_STATUSES = new Set([502, 503, 504]);

function isWakeRetryable(path: string, method?: string): boolean {
  const m = (method || 'GET').toUpperCase();
  if (m === 'GET') return true;
  if (
    path.startsWith('/api/auth/google') ||
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/guest') ||
    path.startsWith('/api/auth/me')
  ) {
    return true;
  }
  return false;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const token = await getStoredToken();
  const isForm = options.body instanceof FormData;
  const attempt = options._retryAttempt ?? 0;
  const maxRetries = options.maxRetries ?? (isWakeRetryable(path, options.method) ? 2 : 0);
  // Give free-tier cold starts enough breathing room on the first/retry attempt
  const timeoutMs = options.timeoutMs ?? (isForm ? 45000 : 30000);

  const headers: Record<string, string> = {
    ...(isForm ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers as Record<string, string>),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
  } catch (err: any) {
    clearTimeout(timer);
    const isAbort = err?.name === 'AbortError';

    // Retry once/twice on timeout when Render container is cold-starting
    if (isAbort && attempt < maxRetries && isWakeRetryable(path, options.method)) {
      await new Promise((r) => setTimeout(r, 2000));
      return apiRequest<T>(path, { ...options, _retryAttempt: attempt + 1 });
    }

    const wrapped = new Error(
      isAbort
        ? 'Server is still waking up. Showing cached data — tap retry in a moment.'
        : 'Network error — check your connection or make sure the Nemo server is running.'
    ) as Error & { isNetworkOrTimeout?: boolean };
    wrapped.isNetworkOrTimeout = true;
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    const serverMsg = data.detail || 'Session expired. Please log in again.';
    if (!options.skipAuthRedirect && token && !handlingUnauthorized) {
      const currentToken = await getStoredToken();
      if (currentToken && currentToken === token) {
        handlingUnauthorized = true;
        try {
          await setStoredToken(null);
          unauthorizedHandler?.();
        } finally {
          setTimeout(() => {
            handlingUnauthorized = false;
          }, 800);
        }
      }
    }
    const err = new Error(serverMsg) as Error & { status?: number; data?: any };
    err.status = 401;
    err.data = data;
    throw err;
  }

  if (!response.ok) {
    if (
      TRANSIENT_WAKE_STATUSES.has(response.status) &&
      attempt < maxRetries &&
      isWakeRetryable(path, options.method)
    ) {
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
      return apiRequest<T>(path, { ...options, _retryAttempt: attempt + 1 });
    }
    const friendlyMsg = TRANSIENT_WAKE_STATUSES.has(response.status)
      ? 'Server is waking up right now. Please wait a few seconds and try again.'
      : data.detail || `Request failed (${response.status})`;
    const err = new Error(friendlyMsg) as Error & {
      status?: number;
      data?: any;
      isNetworkOrTimeout?: boolean;
    };
    err.status = response.status;
    err.data = data;
    if (TRANSIENT_WAKE_STATUSES.has(response.status)) {
      err.isNetworkOrTimeout = true;
    }
    throw err;
  }
  return data as T;
}

/** Gently wakes up Render/cloud free-tier backends on app launch */
export function warmBackend(): Promise<boolean> {
  if (activeWarmPromise) return activeWarmPromise;
  activeWarmPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 55000);
    try {
      const res = await fetch(`${API_BASE_URL}/health`, { signal: controller.signal });
      return res.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      activeWarmPromise = null;
    }
  })();
  return activeWarmPromise;
}

/**
 * Cross-platform file attachment helper for FormData (Expo SDK 58 / WinterCG fetch compatible).
 * - Web: uses real Blob/File directly.
 * - iOS/Android: uses expo-file-system `File` (implements `.bytes()` + Blob) so Expo's
 *   `convertFormData` never throws "Unsupported FormDataPart implementation".
 */
export async function appendFileToFormData(
  form: FormData,
  field: string,
  asset: { uri: string; name: string; type: string; file?: Blob | File }
): Promise<void> {
  if (Platform.OS === 'web') {
    if (asset.file) {
      form.append(field, asset.file, asset.name);
      return;
    }
    const res = await fetch(asset.uri);
    const blob = await res.blob();
    const typedBlob = blob.type ? blob : new Blob([blob], { type: asset.type });
    form.append(field, typedBlob, asset.name);
    return;
  }

  try {
    const nativeFile = new ExpoFile(asset.uri);
    if (nativeFile.exists) {
      // Pass a thin Blob-compatible wrapper only if filename/type needs overriding,
      // while preserving `.bytes()` for Expo's convertFormData.js.
      form.append(field, nativeFile as any, asset.name);
      return;
    }
  } catch {
    // Fall through to Blob fallback below (e.g. non-file:// content URIs)
  }

  const res = await fetch(asset.uri);
  const blob = await res.blob();
  const typedBlob = blob.type ? blob : new Blob([blob], { type: asset.type });
  form.append(field, typedBlob, asset.name);
}
