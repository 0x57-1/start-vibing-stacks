---
name: axios-http-client
version: 1.0.0
description: >-
  Hardened Axios >= 1.21.0 HTTP client for TypeScript/JavaScript web apps
  (React, Next.js, Vite, Angular) and Node.js services: single-flight token
  refresh, AbortSignal cancellation handling, allowAbsoluteUrls false, boolean
  withXSRFToken, server-side SSRF maxRedirects 0, idempotent retry + 429
  Retry-After, Idempotency-Key, multipart uploads, and typed ApiError + Zod
  parsing. Complements axios-laravel-api (Sanctum) and react-native-http (Expo).
---

# Hardened Axios HTTP Client (Web & Node.js — 2026)

**ALWAYS invoke when creating or refactoring an Axios client, auth refresh
interceptor, upload client, or server-to-server HTTP wrapper in TS/JS.**

> For Laravel Sanctum cookie/CSRF SPAs, pair with `axios-laravel-api`.
> For Expo / React Native (`SecureStore`), use `react-native-http`.

## Security Baseline (Non-Negotiable)

| Setting | Requirement | Why |
|---|---|---|
| Package floor | `axios >= 1.21.0` | Patches XSRF truthy leak (`CVE-2026-42042`), SSRF `baseURL` bypass (`CVE-2025-27152`), `data:` DoS, `NO_PROXY` / redirect header leaks |
| `allowAbsoluteUrls` | `false` | Caller-controlled URLs must never override `baseURL` and send cookies/auth off-origin |
| `withXSRFToken` | literal boolean `true` (when cookie+CSRF) | Never `1`, `"true"`, or truthy expressions |
| `timeout` | explicit (e.g. `15_000`) | Prevent hung sockets and memory leaks |
| `maxContentLength` / `maxBodyLength` | explicit byte cap (e.g. `10_000_000`) | Bounds memory DoS on untrusted responses |
| `maxRedirects` | `0` on server-side / token-bearing calls | Prevents redirect-based SSRF and `Authorization` forwarding |
| Relative paths only | `api.get('/v1/orders')` | Reject `http://`, `https://`, and `//host` in caller-supplied segments |

## Canonical Typed Client (`src/lib/api/client.ts`)

```ts
import axios, {
  type AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios';

declare module 'axios' {
  export interface InternalAxiosRequestConfig {
    _retried?: boolean;
    _retryCount?: number;
    _skipAuthRefresh?: boolean;
  }
}

export interface ApiError {
  status: number;
  code: string;
  message: string;
  validation?: Record<string, string[]>;
  retryAfterMs?: number;
  canceled?: boolean;
}

const IDEMPOTENT_METHODS = new Set(['get', 'head', 'options']);
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

export function normalizeApiError(err: unknown): ApiError {
  if (axios.isCancel(err)) {
    return { status: 0, code: 'ERR_CANCELED', message: 'Request canceled', canceled: true };
  }
  if (axios.isAxiosError(err)) {
    const status = err.response?.status ?? 0;
    const data = err.response?.data as
      | { message?: string; code?: string; errors?: Record<string, string[]> }
      | undefined;
    const retryHeader = err.response?.headers?.['retry-after'];
    const retryAfterSec = typeof retryHeader === 'string' ? Number(retryHeader) : NaN;
    return {
      status,
      code: data?.code ?? err.code ?? 'HTTP_ERROR',
      message: data?.message ?? err.message ?? 'Unexpected network error',
      validation: status === 422 ? data?.errors : undefined,
      retryAfterMs: Number.isFinite(retryAfterSec) ? Math.min(retryAfterSec * 1000, 30_000) : undefined,
    };
  }
  return { status: 0, code: 'UNKNOWN', message: err instanceof Error ? err.message : 'Unknown error' };
}

export function createApiClient(opts: {
  baseURL: string;
  withCredentials?: boolean;
  getAccessToken?: () => string | null;
  refreshAccessToken?: () => Promise<string | null>;
  onAuthFailure?: () => void;
  serverSide?: boolean;
}): AxiosInstance {
  const client = axios.create({
    baseURL: opts.baseURL,
    withCredentials: opts.withCredentials ?? false,
    withXSRFToken: opts.withCredentials ? true : false,
    allowAbsoluteUrls: false,
    timeout: 15_000,
    maxContentLength: 10_000_000,
    maxBodyLength: 10_000_000,
    maxRedirects: opts.serverSide ? 0 : 5,
    headers: { Accept: 'application/json' },
  });

  // Single-flight refresh mutex — prevents N parallel 401s from rotating tokens N times
  let refreshPromise: Promise<string | null> | null = null;

  client.interceptors.request.use((config) => {
    if (config.url && /^(?:https?:)?\/\//i.test(config.url)) {
      throw new Error(`Blocked absolute URL on hardened axios client: ${config.url}`);
    }
    const token = opts.getAccessToken?.();
    if (token && !config._skipAuthRefresh && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  client.interceptors.response.use(
    (res) => res,
    async (error: AxiosError) => {
      // Never toast, redirect, or retry canceled requests (TanStack Query / route unmount)
      if (axios.isCancel(error) || error.code === 'ERR_CANCELED') {
        return Promise.reject(error);
      }

      const config = error.config as InternalAxiosRequestConfig | undefined;
      const status = error.response?.status;

      // 1. Single-flight 401 token refresh (at most 1 retry per request)
      if (status === 401 && config && !config._retried && !config._skipAuthRefresh && opts.refreshAccessToken) {
        config._retried = true;
        refreshPromise ??= opts.refreshAccessToken().finally(() => {
          refreshPromise = null;
        });
        const nextToken = await refreshPromise;
        if (nextToken) {
          config.headers.Authorization = `Bearer ${nextToken}`;
          return client.request(config);
        }
        opts.onAuthFailure?.();
      }

      // 2. Bounded exponential backoff ONLY for idempotent methods on transient 429/502/503/504
      const method = (config?.method ?? 'get').toLowerCase();
      const attempt = config?._retryCount ?? 0;
      if (config && IDEMPOTENT_METHODS.has(method) && status && RETRYABLE_STATUS.has(status) && attempt < 2) {
        config._retryCount = attempt + 1;
        const apiErr = normalizeApiError(error);
        const delayMs = apiErr.retryAfterMs ?? Math.round((300 * 2 ** attempt) * (0.8 + Math.random() * 0.4));
        await new Promise((r) => setTimeout(r, delayMs));
        return client.request(config);
      }

      return Promise.reject(error);
    },
  );

  return client;
}
```

## Runtime Validation with Zod 4

Parse response payloads at the client boundary instead of trusting `as T`:

```ts
import { z } from 'zod';

export async function getTyped<T>(
  client: AxiosInstance,
  url: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T> {
  const { data } = await client.get(url, { signal });
  return schema.parse(data);
}
```

## Idempotent Mutations & File Uploads

- **Critical mutations (billing, checkout, order creation):** send `Idempotency-Key: crypto.randomUUID()` per user action so retries never double-charge. Never auto-retry `POST` without an explicit idempotency key.
- **Multipart uploads (`FormData`):** pass `FormData` directly and **never** manually set `Content-Type: multipart/form-data` — let Axios generate the boundary header. Attach `onUploadProgress` for UI feedback and pass `signal` to support cancel.
- **TanStack Query / Angular `resource`:** always thread `signal` (`api.get('/items', { signal })`) so unmounted screens cancel in-flight sockets cleanly.

## Server-Side Node.js SSRF Guard

When calling external or user-influenced URLs from Node.js / Next.js Route Handlers / Fastify:
- Set `maxRedirects: 0`, explicit `timeout`, and validate resolved IPs against RFC1918 / link-local (`169.254.169.254`) / loopback before calling Axios.
- Keep separate Axios instances per upstream service (never share a token-bearing client across domains).

## Forbidden

| Action | Why |
|---|---|
| `axios < 1.21.0` | Known XSRF, SSRF, `data:` DoS, and redirect credential-leak CVEs |
| Raw `axios.get()` / `fetch()` scattered in components | Bypasses interceptors, timeouts, cancellation, and error normalization |
| Retrying `POST`/`PATCH`/`DELETE` automatically without `Idempotency-Key` | Duplicate charges / records |
| Running parallel `/auth/refresh` calls without a single-flight mutex | Refresh token rotation invalidates sibling requests |
| Setting `Content-Type: multipart/form-data` manually | Strips the multipart boundary and breaks uploads |
| Toasting or redirecting on `ERR_CANCELED` | False error flashes on fast navigation |

## See Also

- `axios-laravel-api` — Laravel Sanctum cookie + single-flight CSRF priming
- `react-native-http` — Expo SecureStore Bearer + single-flight refresh
- `react-ui-patterns` / `angular-standards` — threading `AbortSignal` into queries
- `security-baseline/cve-watchlist.md` — current package floors
