---
name: react-native-http
version: 1.2.0
description: >-
  Hardened Axios >= 1.21.0 HTTP client for Expo / React Native apps:
  SecureStore Bearer auth, single-flight token refresh mutex, tenant header,
  AbortSignal cancellation guard, allowAbsoluteUrls false, maxRedirects 0,
  bounded byte limits, idempotent retry, and Zod envelope parsing.
---

# React Native HTTP (Hardened Axios — 2026)

One shared instance in `lib/api/axios.ts`. Never call `fetch()` or raw `axios.get()`
directly from screens. Pin **`axios >= 1.21.0`**.

## Canonical Instance (`lib/api/axios.ts`)

```ts
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import * as SecureStore from 'expo-secure-store';

declare module 'axios' {
  export interface InternalAxiosRequestConfig {
    _retried?: boolean;
    _retryCount?: number;
    _skipAuth?: boolean;
  }
}

const ACCESS_KEY = 'auth.access_token';
const REFRESH_KEY = 'auth.refresh_token';
const TENANT_KEY = 'auth.tenant_id';

const GUEST_PATHS = ['/auth/login', '/auth/two-factor', '/auth/refresh'];
const IDEMPOTENT_METHODS = new Set(['get', 'head', 'options']);
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

const baseURL = process.env['EXPO_PUBLIC_API_URL'] ?? '';
const tenantHeader = process.env['EXPO_PUBLIC_ACCOUNT_HEADER'] ?? 'X-Tenant-Id';

export const api = axios.create({
  baseURL,
  allowAbsoluteUrls: false, // blocks CVE-2025-27152 baseURL override
  timeout: 15_000,
  maxContentLength: 10_000_000,
  maxBodyLength: 10_000_000,
  maxRedirects: 0, // never auto-forward Bearer tokens across redirects
  headers: { Accept: 'application/json' },
});

// Separate bare client for refresh so request/response interceptors never recurse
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
  return GUEST_PATHS.some((p) => url.startsWith(p));
}

// ── 1. Request interceptor — attach Bearer + optional tenant header ──────────
api.interceptors.request.use(async (config) => {
  if (config.url && /^(?:https?:)?\/\//i.test(config.url)) {
    throw new Error(`Blocked absolute URL on mobile API client: ${config.url}`);
  }
  if (!config._skipAuth && !isGuestPath(config.url)) {
    const token = await SecureStore.getItemAsync(ACCESS_KEY);
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  const tenantId = await SecureStore.getItemAsync(TENANT_KEY);
  if (tenantId) config.headers[tenantHeader] = tenantId;
  return config;
});

// ── 2. Single-flight refresh mutex ───────────────────────────────────────────
// Prevents N parallel 401s from firing N refresh requests (one-time rotation).
let refreshPromise: Promise<string | null> | null = null;

async function rotateTokens(): Promise<string | null> {
  const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY);
  if (!refreshToken) return null;
  try {
    const { data } = await refreshClient.post<{ access_token: string; refresh_token: string }>(
      '/auth/refresh',
      { refresh_token: refreshToken },
    );
    await Promise.all([
      SecureStore.setItemAsync(ACCESS_KEY, data.access_token),
      SecureStore.setItemAsync(REFRESH_KEY, data.refresh_token),
    ]);
    return data.access_token;
  } catch {
    await Promise.all([
      SecureStore.deleteItemAsync(ACCESS_KEY),
      SecureStore.deleteItemAsync(REFRESH_KEY),
    ]);
    return null;
  }
}

// ── 3. Response interceptor — cancellation guard, single-flight 401, retry ───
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

    // Bounded exponential backoff for idempotent requests only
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
```

## Rules

- Guest routes (`/auth/login`, `/auth/two-factor/*`, `/auth/refresh`) MUST NOT send the old Bearer token.
- Thread `signal` from TanStack Query (`queryFn: ({ signal }) => api.get('/v1/payments', { signal })`) so unmounted screens abort in-flight requests cleanly.
- Parse every response through **Zod** (`react-native-zod`) — fail closed on unexpected envelopes.
- For payments / order creation `POST`s, pass an explicit `Idempotency-Key` header; never auto-retry non-idempotent mutations.
- Never store tokens in `AsyncStorage` or `EXPO_PUBLIC_*` env vars — use `expo-secure-store`.

## See Also

- `axios-http-client` — shared Axios hardening, error normalization, FormData rules
- `react-native-security` — SecureStore, certificate pinning, `EXPO_PUBLIC_*` rules
- `react-native-zod` — parse `{ data: T }` envelopes
- `react-native-query` — TanStack Query integration
- `expo-router` — redirect to `/(auth)/login` inside `registerSessionExpiredHandler`
