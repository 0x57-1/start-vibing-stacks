import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';

declare module 'axios' {
  export interface InternalAxiosRequestConfig {
    _retried?: boolean;
    _retryCount?: number;
    _skipAuth?: boolean;
  }
}

const baseURL = process.env['EXPO_PUBLIC_API_URL'] ?? '';
const accountHeader = process.env['EXPO_PUBLIC_ACCOUNT_HEADER'] ?? '';
const GUEST_PATHS = ['/auth/login', '/auth/two-factor', '/auth/refresh'];
const IDEMPOTENT_METHODS = new Set(['get', 'head', 'options']);
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

export const api = axios.create({
  baseURL,
  allowAbsoluteUrls: false,
  timeout: 15_000,
  maxContentLength: 10_000_000,
  maxBodyLength: 10_000_000,
  maxRedirects: 0,
  headers: { Accept: 'application/json' },
});

const refreshClient = axios.create({
  baseURL,
  allowAbsoluteUrls: false,
  timeout: 15_000,
  maxRedirects: 0,
  headers: { Accept: 'application/json' },
});

let onSessionExpired: (() => void) | null = null;
export function registerSessionExpiredHandler(fn: () => void): void {
  onSessionExpired = fn;
}

function isGuestPath(url?: string): boolean {
  if (!url) return false;
  return GUEST_PATHS.some((p) => url.startsWith(p) || url.includes(p));
}

api.interceptors.request.use(async (config) => {
  if (config.url && /^(?:https?:)?\/\//i.test(config.url)) {
    throw new Error(`Blocked absolute URL on mobile API client: ${config.url}`);
  }
  if (!config._skipAuth && !isGuestPath(config.url)) {
    const token = await SecureStore.getItemAsync('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  if (accountHeader) {
    const account = await SecureStore.getItemAsync('account_uuid');
    if (account) config.headers[accountHeader] = account;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

async function rotateTokens(): Promise<string | null> {
  const refreshToken = await SecureStore.getItemAsync('refresh_token');
  if (!refreshToken) return null;
  try {
    const { data } = await refreshClient.post<{ access_token: string; refresh_token: string }>(
      '/auth/refresh',
      { refresh_token: refreshToken },
    );
    await Promise.all([
      SecureStore.setItemAsync('access_token', data.access_token),
      SecureStore.setItemAsync('refresh_token', data.refresh_token),
    ]);
    return data.access_token;
  } catch {
    await Promise.all([
      SecureStore.deleteItemAsync('access_token'),
      SecureStore.deleteItemAsync('refresh_token'),
    ]);
    return null;
  }
}

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    if (axios.isCancel(error) || error.code === 'ERR_CANCELED') {
      return Promise.reject(error);
    }

    const config = error.config as InternalAxiosRequestConfig | undefined;
    const status = error.response?.status;

    if (status === 401 && config && !config._retried && !config._skipAuth && !isGuestPath(config.url)) {
      config._retried = true;
      refreshPromise ??= rotateTokens().finally(() => {
        refreshPromise = null;
      });
      const nextAccess = await refreshPromise;
      if (nextAccess) {
        config.headers.Authorization = `Bearer ${nextAccess}`;
        return api.request(config);
      }
      onSessionExpired?.();
      return Promise.reject(error);
    }

    const method = (config?.method ?? 'get').toLowerCase();
    const attempt = config?._retryCount ?? 0;
    if (config && IDEMPOTENT_METHODS.has(method) && status && RETRYABLE_STATUS.has(status) && attempt < 2) {
      config._retryCount = attempt + 1;
      const delayMs = Math.round(350 * 2 ** attempt * (0.8 + Math.random() * 0.4));
      await new Promise((r) => setTimeout(r, delayMs));
      return api.request(config);
    }

    return Promise.reject(error);
  },
);
