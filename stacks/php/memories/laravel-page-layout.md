---
name: laravel-page-layout
version: 1.2.0
description: PHP stack. Prefer precompiled React SPA (Vite) + async Axios JSON
  API with auth & strict endpoint security (token or Sanctum cookie per purpose)
  — no Inertia SSR server. Client-side Inertia::render (controller queries via
  Service, no SSR) is also supported when chosen. Services and jobs share a
  domain folder.
---

# Laravel page & API layout

**No Inertia SSR server.** Do not spin up `inertia:start-ssr` or a Node SSR server.

Two supported frontend delivery modes — pick what fits the project:

1. **Precompiled React SPA + async Axios API (preferred default for panels & dynamic frontends):**
   - `routes/web.php` serves the compiled Vite SPA shell (`view('app')`).
   - Dynamic data & mutations flow through `routes/api.php` → thin API Controller → FormRequest → Policy → `app/Services/<Domain>/` → JSON Resource, called async via the shared Axios client (`axios-laravel-api`).
   - Auth & security match the endpoint's purpose: scoped Sanctum Bearer token (with explicit abilities + expiry) or HttpOnly Sanctum SPA cookie + CSRF, plus per-route rate limiting and Policies.
2. **Client-side `Inertia::render` (optional alternative when chosen):**
   - `routes/web.php` → thin controller → `app/Services/<Domain>/` → `Inertia::render('Area/Page', props)` (no SSR server).
   - Shared props and document head live in `app/Http/Middleware/HandleInertiaRequests.php`. Dynamic widgets/panels inside an Inertia page may still fetch async JSON via Axios.

Backend layout rules apply in **both** modes:

- The query is `app/Services/<Domain>/`. One domain, one folder, the classes of that domain beside each other. A Service does not build HTML, a `<head>`, or an Inertia response.
- A job is `app/Jobs/<Domain>/`, the same domain name. The job calls the service. The query does not live in the job.
- Work that waits on a third party, a file, or a batch is a job. The job names a queue a worker on that host consumes. The name lives in one place, the same string the worker is started with. Dispatch after commit.
- When a worker is up, it runs the job. When the host has no queue worker, the request runs one bounded call of the same service, so the user is not left waiting on a queue nobody reads. When a worker is already running, that request path is a no-op (a lock, or the row is not stale).
- Input is `app/Http/Requests`.
- Output for JSON endpoints is `app/Http/Resources` (never raw models).
- A fixed table is `config/`.
- There is no `app/Data`. `app/Support` is not a drawer for page chrome, queries, or tables.

When the task touches `app/`, `routes/`, or `resources/js` on a PHP project, run:

```bash
node scripts/check-laravel-layout.mjs
```

If it prints findings, fix those files into this layout before the new feature. Keep the behavior. Do not add a parallel folder. Do not copy another repository's tree. Skills: `laravel-patterns`, `laravel-api-architecture`, `axios-laravel-api`, and (when using client-side Inertia) `inertia-react`.
