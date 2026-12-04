---
name: axios-laravel-api
version: 2.3.0
description: "Axios >=1.21.0 HTTP client for Laravel JSON APIs (precompiled Vite React/Angular SPA with token or Sanctum cookie auth, plus async fetches inside client-side Inertia pages — no Inertia SSR server). Boolean `withCredentials` + `withXSRFToken`, `allowAbsoluteUrls: false`, single-flight CSRF priming, `ERR_CANCELED` guard, bounded 419 retry, safe 401 redirect, idempotent retry, and typed interceptors."
---

# Axios + Laravel Sanctum / Token API Client

**ALWAYS invoke when creating the API client, login flow, or CSRF/token
configuration for a precompiled React (Vite) SPA or dynamic panel hitting a Laravel 13 API.**

## Why this exists

Preferred default for Laravel panels and dynamic React frontends (no Inertia
SSR server): compile the Vite React SPA once and fetch data asynchronously
from secured Laravel endpoints under `routes/api.php` (FormRequest → Policy →
`app/Services/<Domain>/` → Resource), using Sanctum cookie+CSRF or scoped
Bearer tokens according to the endpoint's security model. Also used for async
data widgets inside client-side `Inertia::render` pages when Inertia is chosen.

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                     SAME ORIGIN (RECOMMENDED)                     │
│                                                                  │
│  Browser ──GET /───▶ Laravel (web.php catch-all → Vite shell)   │
│  Browser ──GET /sanctum/csrf-cookie──▶ XSRF-TOKEN cookie set    │
│  Browser ──POST /login──▶ Laravel session cookie set            │
│  Browser ──GET /api/x──▶ auth:sanctum (cookie) ──▶ JSON         │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│                  CROSS-ORIGIN (api.example.com ↔ app.example.com)│
│                                                                  │
│  Both hosts MUST be on the same parent domain (`example.com`)    │
│  for the session cookie to be shared. Set:                       │
│    SESSION_DOMAIN=.example.com                                   │
│    SANCTUM_STATEFUL_DOMAINS=app.example.com                      │
│    CORS supports_credentials: true + allowed_origins: app URL    │
└──────────────────────────────────────────────────────────────────┘
```

## The Axios Instance — `resources/js/lib/api.ts`

```ts
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';

declare module 'axios' {
    export interface InternalAxiosRequestConfig {
        _csrfRetry?: boolean;
        _retryCount?: number;
        _skipAuthRedirect?: boolean;
    }
    export interface AxiosError {
        validation?: Record<string, string[]>;
    }
}

const IDEMPOTENT_METHODS = new Set(['get', 'head', 'options']);
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const PUBLIC_AUTH_PATHS = ['/login', '/register', '/forgot-password', '/reset-password'];

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || '/',
    withCredentials: true,        // MUST be boolean — session cookies
    withXSRFToken: true,          // MUST be boolean true (CVE-2026-42042)
    allowAbsoluteUrls: false,     // block absolute-URL override (CVE-2025-27152)
    timeout: 15_000,
    maxContentLength: 10_000_000,
    maxBodyLength: 10_000_000,
    headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
    },
});

// ── 1. Single-flight CSRF cookie cache ──────────────────────────────────────
// Deduplicates concurrent POST/PATCH/DELETE mutations on first mount.
let csrfReady = false;
let csrfPromise: Promise<void> | null = null;
let redirectingToLogin = false;

async function ensureCsrf(): Promise<void> {
    if (csrfReady) return;
    csrfPromise ??= api
        .get('/sanctum/csrf-cookie', { _skipAuthRedirect: true })
        .then(() => {
            csrfReady = true;
        })
        .finally(() => {
            csrfPromise = null;
        });
    return csrfPromise;
}

// ── 2. Request interceptor — guard absolute URLs + prime CSRF before mutations
api.interceptors.request.use(async (config) => {
    if (config.url && /^(?:https?:)?\/\//i.test(config.url)) {
        throw new Error(`Blocked absolute URL on Laravel API client: ${config.url}`);
    }
    const method = (config.method ?? 'get').toLowerCase();
    if (['post', 'put', 'patch', 'delete'].includes(method)) {
        await ensureCsrf();
    }
    return config;
});

// ── 3. Response interceptor — cancellation guard + centralized error handling
api.interceptors.response.use(
    (response) => response,
    async (error: AxiosError<{ message?: string; errors?: Record<string, string[]> }>) => {
        // Ignore canceled requests (TanStack Query unmount / route navigation)
        if (axios.isCancel(error) || error.code === 'ERR_CANCELED') {
            return Promise.reject(error);
        }

        const config = error.config as InternalAxiosRequestConfig | undefined;
        const status = error.response?.status;

        if (status === 401) {
            csrfReady = false;
            const path = window.location.pathname;
            const isPublicAuth = PUBLIC_AUTH_PATHS.some((p) => path.startsWith(p));
            if (!config?._skipAuthRedirect && !isPublicAuth && !redirectingToLogin) {
                redirectingToLogin = true;
                // Keep relative path only to prevent open-redirect vectors
                const safeNext = `${path}${window.location.search}`.replace(/^\/+/, '/');
                window.location.assign(`/login?redirect=${encodeURIComponent(safeNext)}`);
            }
        }

        if (status === 419 && config && !config._csrfRetry) {
            // CSRF token mismatch — re-prime cookie (single-flight) and retry ONCE
            csrfReady = false;
            config._csrfRetry = true;
            await ensureCsrf();
            return api.request(config);
        }

        if (status === 403) {
            window.dispatchEvent(new CustomEvent('api:forbidden', {
                detail: error.response?.data?.message ?? 'Forbidden',
            }));
        }

        if (status === 422) {
            error.validation = error.response?.data?.errors ?? {};
        }

        // Bounded backoff retry ONLY on idempotent reads for transient 429/502/503/504
        const method = (config?.method ?? 'get').toLowerCase();
        const attempt = config?._retryCount ?? 0;
        if (config && IDEMPOTENT_METHODS.has(method) && status && RETRYABLE_STATUS.has(status) && attempt < 2) {
            config._retryCount = attempt + 1;
            const retryAfter = Number(error.response?.headers?.['retry-after']);
            const delayMs = Number.isFinite(retryAfter)
                ? Math.min(retryAfter * 1000, 30_000)
                : Math.round(300 * 2 ** attempt * (0.8 + Math.random() * 0.4));
            await new Promise((r) => setTimeout(r, delayMs));
            return api.request(config);
        }

        if (status && status >= 500) {
            window.dispatchEvent(new CustomEvent('api:server-error', {
                detail: error.response?.data?.message ?? 'Server error',
            }));
        }

        return Promise.reject(error);
    },
);

export default api;
```

**Rules:**

- Pin **axios ≥ 1.21.0** (XSRF boolean check, absolute-URL / `data:` / size / NO_PROXY / redirect headers).
- `withCredentials: true` is MANDATORY — without it, session cookie is dropped.
- `withXSRFToken: true` is MANDATORY and **must be the boolean `true`** — never
  `1`, `"true"`, or a polluted prototype value (CVE-2026-42042 leaks the token
  cross-origin when the flag is merely truthy).
- `allowAbsoluteUrls: false` is MANDATORY — a caller-controlled absolute URL
  must not override `baseURL` and walk cookies/headers off-origin
  (CVE-2025-27152). Paths stay relative (`/api/users`).
- Use **single-flight CSRF priming** (`csrfPromise` lock) so parallel mutations on mount only call `/sanctum/csrf-cookie` once; reset `csrfReady` on any 401/419.
- Always short-circuit `axios.isCancel(error) || error.code === 'ERR_CANCELED'` before redirecting or dispatching error events.
- Pass `_skipAuthRedirect: true` on boot probes (`GET /api/user`) so public landing pages never bounce visitors to `/login`.
- 419 retry is bounded by `_csrfRetry` on `error.config` — one attempt only.
- Auto-retry transient `429/502/503/504` ONLY on idempotent methods (`GET`/`HEAD`/`OPTIONS`); send `Idempotency-Key` on payment/order `POST`s.
- For multipart `FormData` uploads, pass `FormData` directly and never set `Content-Type: multipart/form-data` manually (preserves boundary).
- 401 → guarded redirect, 403 → toast, 422 → return for inline form errors,
  5xx → toast. NEVER swallow errors silently.
- TanStack Query: `queryFn: ({ signal }) => api.get(url, { signal })`.

## Auth Helpers — `resources/js/lib/auth.js`

```js
import api from './api';

export async function login(email, password) {
    await api.get('/sanctum/csrf-cookie');
    const { data } = await api.post('/login', { email, password });
    return data;
}

export async function logout() {
    await api.post('/logout');
}

export async function fetchCurrentUser() {
    const { data } = await api.get('/api/user');
    return data;
}
```

## Page Pattern — Shell + Skeleton + Async Fetch

```tsx
// resources/js/Pages/Users/Index.tsx
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import UsersTable from './_components/UsersTable';
import UsersTableSkeleton from './_components/UsersTableSkeleton';
import ErrorState from '@/Components/ErrorState';

const STYLES = {
    page: 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8',
    heading: 'text-2xl font-bold text-foreground mb-6',
} as const;

const LABELS = {
    title: 'Users',
} as const;

export default function UsersIndexPage() {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);

    const load = async () => {
        try {
            setError(null);
            setLoading(true);
            const res = await api.get('/api/users', { params: { per_page: 25 } });
            setData(res.data);
        } catch (e) {
            setError(e.response?.data?.message ?? 'Failed to load users');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { load(); }, []);

    return (
        <div className={STYLES.page}>
            <h1 className={STYLES.heading}>{LABELS.title}</h1>

            {error && <ErrorState error={error} onRetry={load} />}
            {!error && loading && !data && <UsersTableSkeleton />}
            {!error && data && <UsersTable users={data.data} meta={data.meta} />}
        </div>
    );
}
```

**Critical:** the page renders the heading + layout IMMEDIATELY. The skeleton
shows only inside the data area while Axios fetches. NEVER block the entire
page render on the API call.

## Production-Grade: TanStack Query (Recommended for Lists)

```tsx
// resources/js/lib/queryClient.ts
import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            retry: (failureCount, error: any) => {
                const status = error?.response?.status;
                if (status === 401 || status === 403 || status === 422) return false;
                return failureCount < 2;
            },
            refetchOnWindowFocus: false,
        },
    },
});

// resources/js/Pages/Users/Index.tsx
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';

const fetchUsers = async (page: number, signal?: AbortSignal) => {
    const { data } = await api.get('/api/users', {
        params: { page, per_page: 25 },
        signal,
    });
    return data;
};

export default function UsersIndexPage() {
    const [page, setPage] = useState(1);
    const { data, error, isPending, refetch } = useQuery({
        queryKey: ['users', page],
        queryFn: ({ signal }) => fetchUsers(page, signal),
    });

    if (error) return <ErrorState error={error} onRetry={refetch} />;
    if (isPending && !data) return <UsersTableSkeleton />;
    return <UsersTable users={data.data} meta={data.meta} onPageChange={setPage} />;
}
```

**Rules:**

- Use TanStack Query for any list/detail page that benefits from cache,
  refetch, or shared state across components.
- `retry` MUST exclude 4xx auth/validation errors (no point retrying).
- `refetchOnWindowFocus: false` prevents unwanted refetches in admin panels.

## Form Submissions — Surface 422 Validation Errors Inline

```tsx
import { useState } from 'react';
import api from '@/lib/api';

const STYLES = {
    form: 'space-y-4 max-w-md',
    field: 'block text-sm font-medium text-foreground mb-1',
    input: 'w-full h-10 px-3 rounded-md border border-border bg-background',
    error: 'mt-1 text-sm text-destructive',
    btn: 'px-4 py-2 bg-primary text-primary-foreground rounded-lg disabled:opacity-50',
} as const;

export default function CreateUser({ onCreated }: { onCreated: () => void }) {
    const [form, setForm] = useState({ name: '', email: '' });
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [submitting, setSubmitting] = useState(false);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrors({});
        setSubmitting(true);
        try {
            await api.post('/api/users', form);
            onCreated();
        } catch (err: any) {
            if (err.validation) {
                setErrors(err.validation);
            } else {
                setErrors({ _: ['Unexpected error. Try again.'] });
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <form className={STYLES.form} onSubmit={submit}>
            <div>
                <label className={STYLES.field}>Name</label>
                <input
                    className={STYLES.input}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
                {errors.name?.[0] && <p className={STYLES.error}>{errors.name[0]}</p>}
            </div>
            <div>
                <label className={STYLES.field}>Email</label>
                <input
                    type="email"
                    className={STYLES.input}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
                {errors.email?.[0] && <p className={STYLES.error}>{errors.email[0]}</p>}
            </div>
            <button type="submit" disabled={submitting} className={STYLES.btn}>
                {submitting ? 'Saving...' : 'Save'}
            </button>
        </form>
    );
}
```

**Rule:** Laravel's `FormRequest` → on failure returns `422 + { message, errors:
{ field: [msg] } }`. The interceptor exposes this as `error.validation`. Render
inline under each field. NEVER use a global toast for field-level errors.

## Vite Configuration (Same-Origin)

```js
// vite.config.js
import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';
import react from '@vitejs/plugin-react';

export default defineConfig({
    plugins: [
        laravel({
            input: ['resources/css/app.css', 'resources/js/app.jsx'],
            refresh: true,
        }),
        react(),
    ],
    server: {
        host: 'localhost',
        port: 5173,
        hmr: { host: 'localhost' },
    },
});
```

## React Router Catch-All Setup

```php
// routes/web.php — single shell route, React owns all paths
Route::get('/{any?}', fn () => view('app'))->where('any', '^(?!api|sanctum|login|logout|register).*$');
```

```blade
{{-- resources/views/app.blade.php --}}
<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{{ config('app.name') }}</title>
    @viteReactRefresh
    @vite(['resources/css/app.css', 'resources/js/app.jsx'])
</head>
<body>
    <div id="app"></div>
</body>
</html>
```

```jsx
// resources/js/app.jsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import App from './App';

createRoot(document.getElementById('app')).render(
    <React.StrictMode>
        <QueryClientProvider client={queryClient}>
            <BrowserRouter>
                <App />
            </BrowserRouter>
        </QueryClientProvider>
    </React.StrictMode>,
);
```

## Environment Variables

```bash
# .env (Laravel)
APP_URL=http://localhost:8000
SESSION_DRIVER=cookie
SESSION_DOMAIN=localhost
SESSION_SAME_SITE=lax
SESSION_SECURE_COOKIE=false   # true in production (HTTPS only)
SANCTUM_STATEFUL_DOMAINS=localhost,localhost:5173,127.0.0.1,127.0.0.1:8000

# Production:
# SESSION_DOMAIN=.example.com
# SESSION_SECURE_COOKIE=true
# SESSION_SAME_SITE=lax
# SANCTUM_STATEFUL_DOMAINS=app.example.com
```

```bash
# .env (Vite — only PUBLIC variables prefixed VITE_)
VITE_API_URL=/                # same-origin → leave as "/"
# VITE_API_URL=https://api.example.com   # cross-origin
```

## Checklist — Before Shipping the Client

- [ ] axios ≥ 1.21.0; `allowAbsoluteUrls: false`; relative paths only
- [ ] `withCredentials: true` and `withXSRFToken: true` (booleans) on the instance
- [ ] CSRF cookie primed before any POST/PUT/PATCH/DELETE
- [ ] 401 interceptor redirects to `/login` (with `?redirect=...`)
- [ ] 419 interceptor re-primes CSRF and retries ONCE
- [ ] 422 interceptor exposes `error.validation` for inline form errors
- [ ] No raw `axios.get` in components — always via `api` instance
- [ ] No tokens or session data in `localStorage` (cookie only)
- [ ] `VITE_*` env vars are PUBLIC — never put secrets here
- [ ] Pages render shell + skeleton instantly; data arrives async

## FORBIDDEN

| Action | Reason |
|--------|--------|
| Running an Inertia Node SSR server | Use precompiled Vite React SPA + Axios (or client-side `Inertia::render`) |
| `localStorage.setItem('token', ...)` | XSS-readable; use HttpOnly session cookie |
| `axios.get(...)` directly in component | Bypasses interceptors — always use `api` |
| Hitting `/sanctum/csrf-cookie` on every POST | Wasteful — cache the priming |
| Catching errors silently | Always surface 401/403/422/5xx to user |
| Skipping `withCredentials: true` | Cookie is dropped → 401 forever |
| `withCredentials` + `Access-Control-Allow-Origin: *` | Browser rejects — must be a specific origin |
| Storing tokens in `VITE_*` env vars | They're embedded in the bundle — public |
| Blocking page render on first fetch | Defeats the purpose of skeleton-first SPA |
| `axios.defaults.baseURL = absolute-prod-url` in dev | Use `import.meta.env.VITE_API_URL` |
| `withXSRFToken: 1` / `"true"` / omitted after proto pollution | Literal boolean `true` (CVE-2026-42042) |
| `api.get('https://…')` or user-controlled absolute URL | Relative path + `allowAbsoluteUrls: false` |
| 419 retry without a per-config flag | Set `error.config._csrfRetry` — one hop |
| axios `< 1.21.0` | Pin ≥ 1.21.0 (XSRF, SSRF, `data:`, size, NO_PROXY) |

## See Also

- `laravel-api-architecture` — backend pipeline (Controller → FormRequest → Policy → Service → Resource)
- `react-api-standards` — the JSON client. A page is `inertia-react`
- `react-patterns` — generic axios contract (Vite / Next client)
- `api-security` — Sanctum config, CORS, rate limiting, brute-force protection
- `security-baseline/cve-watchlist.md` — named axios / React floors (lockfile hit)
