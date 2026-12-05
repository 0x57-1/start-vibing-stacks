# {{PROJECT_NAME}}

> **SIZE LIMIT**: Target ≤ 20 KB / ~280 lines. Validate with `wc -c -l CLAUDE.md` before commit.

## Recent Changes

<!-- APPEND-ONLY LIFO. Prepend `### YYYY-MM-DD · branch · vX.Y.Z` + 1-4 lines. Drop only the OLDEST entry when count > 10. NEVER edit a peer's entry. -->

### {{DATE}} · main · v0.1.0
Initial project setup with start-vibing-stacks (PHP — precompiled Vite React SPA + secured API).

## 30 Seconds Overview

{{PROJECT_NAME}} is a PHP 8.3.37+ project using {{FRAMEWORK}} on Octane. Prefer a precompiled Vite React SPA (`resources/js`) fetching async data via Axios from secured `routes/api.php` endpoints (FormRequest → Policy → Service → Resource). Authentication uses Laravel Sanctum (HttpOnly session cookie + CSRF or scoped tokens). Client-side `Inertia::render` (no SSR server) is optional when chosen.

## Stack

| Component | Technology |
|-----------|------------|
| Language | PHP >= 8.3.37 |
| Framework | {{FRAMEWORK}} |
| Server | Octane + RoadRunner |
| Auth | Sanctum SPA (HttpOnly cookie + CSRF) |
| API contract | JSON Resource + paginate (data + meta + links) |
| Frontend | React ≥ 19.3.1 + Vite ≥ 6.4.5 / 7.3.7 / 8.3.3 + TailwindCSS 4.3 + React Router ≥ 7.18.5 / 8.5.1 |
| HTTP client | Axios ≥ 1.21.0 (`withCredentials`, boolean `withXSRFToken`, `allowAbsoluteUrls: false`, interceptors) |
| Server cache | TanStack Query (recommended) |
| Database | {{DATABASE}} |
| Package Manager | Composer / npm (or pnpm/bun) |
| Static Analysis | PHPStan (level 6) |
| Testing | PHPUnit / Pest |
| Code Style | PHP-CS-Fixer (PSR-12) |

## Architecture (precompiled React SPA + secured API; no Inertia SSR)

**No Inertia SSR server.** Prefer a **precompiled Vite React SPA** (`resources/js`)
fetching dynamic data asynchronously via Axios from secured `routes/api.php`
endpoints (FormRequest → Policy → `app/Services/<Domain>/` → JSON Resource,
with scoped Sanctum token or HttpOnly session cookie depending on the
endpoint's security goal). Client-side `Inertia::render('Area/Page', props)`
(controller calls a Service and passes props, no SSR) is also supported when
chosen.

## JSON endpoint pipeline (`routes/api.php`)

```
Browser (React Vite SPA)        Laravel 13 + Octane (RoadRunner)
─────────────────────────       ───────────────────────────────────────
GET  /                       →  routes/web.php catch-all → app.blade (Vite shell)
GET  /sanctum/csrf-cookie    →  XSRF-TOKEN cookie set
POST /login                  →  AuthController → session cookie set
GET  /api/orders             →  Route → Controller → FormRequest (rules + Policy)
                                            → Service (DB / business)
                                            → Resource (JSON whitelist)
                                            → JsonResponse
                ↓ async via Axios api instance
React Page renders shell + skeleton instantly; data arrives → renders rows.
```

### Pipeline — One Responsibility per Layer

| Layer | File | Responsibility |
|-------|------|------------------|
| React Page | `resources/js/Pages/*/Index.jsx` | Render shell + skeleton; `api.get(...)` |
| Axios | `resources/js/lib/api.js` | `withCredentials`, CSRF, 401/403/419/422/5xx interceptors |
| Route | `routes/api.php` | URL ↔ Controller; group by `auth:sanctum` + `throttle` |
| Controller | `app/Http/Controllers/Api/*Controller.php` | Receive Request, call Service, return Resource |
| FormRequest | `app/Http/Requests/*/...Request.php` | `rules()` validate + `authorize()` → Policy |
| Policy | `app/Policies/*Policy.php` | `before()` super-admin bypass; per-action checks |
| Service | `app/Services/*Service.php` | Business logic, transactions, scoping |
| Resource | `app/Http/Resources/*Resource.php` | Eloquent → safe JSON; whitelist fields |

```
project/
├── app/
│   ├── Console/                # Artisan commands
│   ├── Exceptions/             # Exception handlers
│   ├── Http/
│   │   ├── Controllers/
│   │   │   └── Api/            # JSON-only controllers (DEFAULT)
│   │   ├── Middleware/         # SecurityHeaders, RequestId, throttle, ...
│   │   ├── Requests/           # FormRequests grouped by resource
│   │   │   └── Order/
│   │   │       ├── IndexOrderRequest.php
│   │   │       └── StoreOrderRequest.php
│   │   └── Resources/          # JsonResource classes (date trait, whitelist)
│   ├── Models/                 # Eloquent models (UUIDs, $fillable)
│   ├── Policies/               # OrderPolicy, UserPolicy, ... (before() bypass)
│   ├── Providers/              # AppServiceProvider (RateLimiter, Octane prepare)
│   ├── Services/               # Business logic (single responsibility)
│   │   ├── External/           # 3rd-party API services (with DTOs)
│   │   └── Helpers/            # Extracted logic for complex services
│   ├── Traits/                 # FormatsDatesForApi, Auditable, ApiResponse
│   └── Jobs/                   # Idempotent queue jobs
├── bootstrap/
│   └── app.php                 # ->statefulApi() + middleware aliases
├── config/
│   ├── sanctum.php             # SANCTUM_STATEFUL_DOMAINS
│   ├── cors.php                # supports_credentials=true, specific origin
│   ├── session.php             # http_only, secure, same_site=lax
│   └── services.php            # bridge env() ↔ application
├── database/
│   ├── factories/
│   ├── migrations/             # incremental ONLY
│   └── seeders/
├── lang/
│   ├── en/                     # PHP arrays — single source for all i18n
│   └── pt/
├── public/
├── resources/
│   ├── css/                    # TailwindCSS 4.3
│   ├── views/
│   │   └── app.blade.php       # Single Vite shell (catch-all)
│   └── js/
│       ├── app.jsx             # createRoot + BrowserRouter + QueryClientProvider
│       ├── App.jsx             # <Routes> + <ProtectedRoute>
│       ├── lib/
│       │   ├── api.js          # Axios instance + interceptors
│       │   ├── auth.js         # login / logout / fetchCurrentUser
│       │   └── queryClient.ts  # TanStack Query
│       ├── store/              # Zustand / Context (auth, ui)
│       ├── Pages/              # Pages own routing client-side
│       │   └── Orders/
│       │       ├── Index.tsx   # api.get('/api/orders') + skeleton
│       │       └── _components/
│       ├── Components/         # Reusable (ErrorState, EmptyState, ...)
│       ├── Layouts/            # AuthenticatedLayout, GuestLayout
│       └── Icons/              # SVG files imported with ?react
├── routes/
│   ├── api.php                 # auth:sanctum + throttle:api groups
│   ├── web.php                 # /login, /logout, catch-all → app.blade
│   └── console.php
├── storage/
├── tests/
│   ├── Unit/
│   └── Feature/                # API endpoints: happy + 401 + 403 + 422
├── .claude/                    # AI agent configuration
├── artisan
├── rr.yaml                     # RoadRunner / Octane
├── vite.config.js              # @vitejs/plugin-react + laravel-vite-plugin
├── composer.json
├── phpstan.neon
└── CLAUDE.md
```

## CLAUDE.md Update Rules

> After ANY implementation, update this file to reflect the current state.

| Change Type | Sections to Update |
|-------------|-------------------|
| Any file change | PREPEND new entry to `## Recent Changes` (heading: `### YYYY-MM-DD · branch · vX.Y.Z` + 1-4 lines) |
| API/routes | Critical Rules, Architecture |
| New feature | 30s Overview, Architecture |
| New gotcha | FORBIDDEN or NRY |
| New dependency | Stack |
| Workflow change | Workflow section |

1. **`## Recent Changes`** documents WHAT was done across recent sessions (append-only LIFO, cap 10).
2. **Other sections** document HOW things work NOW.
3. **Both must be current** — prepending to Recent Changes is insufficient if rule sections went stale.
4. **APPEND-ONLY** — PREPEND your entry below the HTML comment anchor; drop only the OLDEST entry when count > 10. NEVER edit a peer's entry, NEVER collapse two entries into one. Multi-instance safe by construction.

## Critical Rules

### PHP / Laravel

- **PHP >= 8.3.37** — readonly, enums, typed constants, match expressions
- **`declare(strict_types=1)`** in EVERY PHP file
- **Octane-safe code** — no static state, no globals, no `die()`/`exit()`
- **Dependency Injection** — use DI over `app()` or `resolve()`
- **Thin controllers** — delegate business logic to Services
- **FormRequest + Policy** — every protected endpoint goes through both
- **API Resource** — every response wrapped in `JsonResource`
- **Type everything** — properties, params, returns (no `mixed` without justification)
- **UUIDs** — all new models use `HasUuids` trait as primary key
- **Mass assignment** — always define `$fillable`; never `$guarded = []`
- **Eloquent only** — no raw SQL unless strictly justified with parameter binding
- **Config immutable** — never use `config()` to SET values at runtime
- **Request object** — use `$request->input()`, never `$_GET`/`$_POST`/`$_SESSION`

### React / Frontend

- **Precompiled Vite React SPA** — pages render shell + skeleton and fetch async via `@/lib/api` (or read props if client-side `Inertia::render` was chosen; never Inertia SSR)
- **`api` instance only** — never raw `axios` or `fetch` for JSON API calls
- **422 binding** — render validation errors inline under fields (not toast)
- **LABELS + STYLES const** above the component (stable refs, no Hook abuse)
- **No tokens in `localStorage`** — Sanctum HttpOnly SPA cookie only
- **Skeletons match shape** of loaded content; filters live in URL via `useSearchParams`

### Sanctum SPA Auth (MANDATORY config)

```php
// bootstrap/app.php
$middleware->statefulApi();

// config/cors.php
'supports_credentials' => true,
'allowed_origins' => [env('FRONTEND_URL')],   // SPECIFIC origin

// config/session.php  (production)
'http_only' => true,
'secure'    => true,         // HTTPS only
'same_site' => 'lax',        // 'none' only if cross-origin (also requires secure)

// .env
SANCTUM_STATEFUL_DOMAINS=app.example.com
SESSION_DOMAIN=.example.com  // shared subdomains
```

```js
// resources/js/lib/api.js  (Axios ≥ 1.21.0)
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/',
  withCredentials: true,
  withXSRFToken: true,       // boolean true only
  allowAbsoluteUrls: false,
});
```

### Environment Variables & Secrets (MANDATORY)

> **NEVER use `env()` outside config files.** After `config:cache`, `env()` returns null everywhere except config files.

| Location | Access | Safe for |
|----------|--------|----------|
| `.env` | `env()` inside `config/*.php` only | API keys, DB credentials, secrets |
| `config/*.php` | `config('services.stripe.key')` | Application code access |
| Frontend (`VITE_*`) | `import.meta.env.VITE_API_URL` | PUBLIC values ONLY (bundled) |

```php
// config/services.php — Bridge between .env and application
return [
    'stripe' => [
        'key'    => env('STRIPE_KEY'),         // publishable (public ok)
        'secret' => env('STRIPE_SECRET'),      // server-side ONLY
        'webhook_secret' => env('STRIPE_WEBHOOK_SECRET'),
    ],
];

// In code: ALWAYS use config()
$apiKey = config('services.openai.key');

// FORBIDDEN
$apiKey = env('OPENAI_KEY');                   // returns null when config is cached
```

### Frontend Secret Isolation (MANDATORY)

> **NEVER send API secrets to the frontend bundle.** Anything in `VITE_*` or
> in JSON returned to the browser is PUBLIC.

```js
// FORBIDDEN — secret embedded in bundle
const stripeSecret = import.meta.env.VITE_STRIPE_SECRET;

// CORRECT — only publishable keys cross the wire
const stripePublishable = import.meta.env.VITE_STRIPE_KEY;   // pk_...

// For operations needing the secret: call your Laravel API
//   Browser → POST /api/payment → backend uses the SECRET server-side → JSON
```

## FORBIDDEN

### Architecture (CRITICAL)

| Action | Reason |
|--------|--------|
| Inertia SSR server (`inertia:start-ssr`) | Prefer precompiled Vite React SPA + async Axios (or client-side Inertia only) |
| Eloquent query inside a Controller | Move it to a Service (`app/Services/<Domain>/`) |
| FormRequest `authorize(): true` blindly | Must call Policy or be index w/ Service scope |
| Resource performing DB queries | Use `whenLoaded()` and pre-load in Service |
| `axios.get(...)` directly in components | Bypasses interceptors — use `@/lib/api` |
| `localStorage.setItem('token', ...)` | XSS-readable — use HttpOnly Sanctum cookie |

### Security

| Action | Reason |
|--------|--------|
| `env()` outside config files | Returns null when config is cached — use `config()` |
| Send API secrets to the browser | Embedded in bundle — keep server-side |
| `$guarded = []` on models | Allows mass assignment — use `$fillable` |
| `DB::raw()` with user input | SQL injection — use Eloquent / parameterized |
| `{!! $userInput !!}` | XSS — use `{{ }}` (auto-escaped) |
| Dynamic code execution functions | Remote code execution risk |
| `md5()` / `sha1()` for passwords | Weak hashing — use `Hash::make()` |
| `unserialize()` on user data | Object injection — use JSON casts |
| `'allowed_origins' => ['*']` with credentials | Browser rejects — list specific origins |
| `createToken('x', ['*'])` | Over-privileged — use specific abilities |
| Trust `X-Forwarded-For` directly | Spoofable — use trusted proxies config |
| `$_GET` / `$_POST` / `$_SESSION` | Stale in Octane — use `$request->input()` |
| Login route on `/api/*` | Login goes on `routes/web.php` (session middleware) |

### Backend (Octane safety)

| Action | Reason |
|--------|--------|
| Business logic in controllers | Move to Service classes |
| `static` properties on services | Memory leaks across requests |
| Global variables / superglobals | Stale state in Octane |
| `die()` / `exit()` / `dd()` | Kills the worker process |
| `config(['key' => 'val'])` at runtime | Affects all concurrent requests |
| `migrate:fresh` / `db:wipe` / `db:reset` | Destroys production data |
| `app()` / `resolve()` in constructors | Use constructor DI |
| `dump()` / `dd()` in production | Use structured `Log::info()` |

### Frontend (React)

| Action | Reason |
|--------|--------|
| `fetch()` for API data | Bypasses interceptors — use `api.get()` |
| `<a href>` / `window.location` for SPA navigation | Full reload — use `<Link>` / `useNavigate()` |
| Inline SVGs or raw `console.log` in JSX | Use SVG `?react` imports and guarded debug logger |
| `useEffect` to derive state | Use `useMemo` |
| Skipping skeleton/empty/error states | All three are mandatory per async view |

### Vite Build (CRITICAL — silent bug class)

> Bad `manualChunks` rules can silently collapse a page into an entry chunk (HTTP 200, empty Laravel logs, wrong rendered page). Always short-circuit entry pages in `manualChunks` (`return undefined`), avoid duplicating `laravel.input[]` in `Pages/**` globs, and run `node scripts/check-vite-manifest.mjs` after `vite build`.

## Quality Gates

```bash
vendor/bin/phpstan analyse --level=6   # Static analysis
vendor/bin/phpunit                      # Tests (or Pest)
vendor/bin/php-cs-fixer fix --dry-run   # Code style
php artisan test && npx tsc --noEmit    # Laravel + frontend types
node scripts/check-laravel-layout.mjs   # Domain layout check
```

## Database & Migrations

Use Eloquent ORM / Query Builder; raw SQL only with parameter binding. Always use incremental migrations (`make:migration`) — NEVER run `migrate:fresh`, `migrate:refresh`, `db:wipe`, or `db:reset`.

## Workflow

```
0. SPEC/PLAN → /spec for non-trivial changes; identify affected layers
1. BRANCH    → feature/ | fix/ | refactor/ | test/
2. IMPLEMENT → FormRequest+Policy → Service → Resource → Controller → Route → React SPA
3. TEST      → PHPUnit feature tests (happy + 401 + 403 + 422); Playwright on 127.0.0.1
4. DOCUMENT  → documenter → domain-updater (PREPEND ## Recent Changes)
5. QUALITY   → PHPStan + PHPUnit + PHP-CS-Fixer + tsc + layout/manifest checks
6. COMMIT    → Conventional commits via /commit-mine
```

## Configuration & Domain Docs

- `.claude/skills/codebase-knowledge/domains/*.md` — per-domain files, connections, commits, gotchas.
- `.claude/config/` — `active-project.json`, `domain-mapping.json`, `quality-gates.json`, `testing-config.json`, `security-rules.json`.

Setup via `npx --yes start-vibing-stacks@latest` · Upgrade via `npx --yes start-vibing-stacks@latest migrate --apply`.
