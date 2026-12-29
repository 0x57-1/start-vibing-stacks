---
name: cloudflare-workers
version: 1.0.0
description: >
  Cloudflare Workers and edge TypeScript engineering — wrangler types and
  wrangler.jsonc config, streaming Response bodies without OOM, ctx.waitUntil()
  background work, zero module-level request state, Web Crypto constant-time
  checks, and KV/D1/R2/Durable Objects bindings. Use when building or auditing
  Cloudflare Workers, Pages Functions, or Hono edge APIs.
---

# Cloudflare Workers & Edge TypeScript

## Critical Rules (Top — Post-Compact Safe)

1. **Zero mutable per-request state at module scope:** Workers reuse isolates across requests from different users — never store user sessions, auth tokens, or request-scoped caches in global `let` variables (cross-tenant data leak).
2. **Stream bodies; never buffer unbounded payloads in memory:** Workers have tight isolate memory limits (~128 MB) — stream large R2/fetch bodies directly (`return new Response(upstream.body, ...)`) instead of calling `await response.text()` / `arrayBuffer()` on untrusted or large files, and enforce explicit `Content-Length` / byte caps before parsing JSON.
3. **Always type bindings via `wrangler types`:** generate `worker-configuration.d.ts` from `wrangler.jsonc` (`npx wrangler types`) instead of hand-typing `Env` interfaces or casting `env as any`.
4. **Never leave unawaited background promises floating:** pass post-response telemetry, webhook dispatches, or cache writes to `ctx.waitUntil(promise)` so the runtime does not cancel them when the HTTP response closes.
5. **Secrets via `wrangler secret put` / `.dev.vars` (gitignored), never in `wrangler.jsonc` `vars`:** `vars` are plain-text config committed to git; secrets must stay out of config and source files.

## 1. Hono on Workers Pattern

```ts
import { Hono } from 'hono';
import { z } from 'zod';

const app = new Hono<{ Bindings: Env }>();

app.post('/api/events', async (c) => {
  const payload = z.object({ type: z.string().max(64) }).strict().parse(await c.req.json());
  c.executionCtx.waitUntil(c.env.EVENTS_QUEUE.send(payload));
  return c.json({ accepted: true }, 202);
});

export default app;
```

## 2. Bindings, Crypto & Edge Observability

- **Web Crypto & timing safety:** use `crypto.subtle` (`HMAC-SHA-256`, `AES-GCM` 256-bit) and `crypto.subtle.timingSafeEqual(a, b)` for webhook/token verification — never `===` on MACs or secrets (`crypto-post-quantum`).
- **Storage fit:**
  - **D1:** parameterized SQL (`env.DB.prepare('SELECT ... WHERE id = ?').bind(id)`) — never string-interpolate SQL.
  - **KV:** eventually-consistent read-heavy config/cache (not atomic counters or locks).
  - **Durable Objects:** strongly consistent per-entity state, WebSockets, rate limiters, and coordination locks.
  - **R2:** object storage with presigned URLs or streamed Worker proxies; validate MIME/size and block SSRF when fetching external URLs.
- **Compatibility & logs:** set an explicit recent `compatibility_date`, enable `nodejs_compat` only when required, and turn on `observability: { enabled: true }` (Workers Logs) with structured JSON logs (redacting auth headers/cookies).

## See Also

- `hono-api` — Hono middleware, Zod validation, and error handling
- `api-security-nodejs` — headers, SSRF defenses, and webhook verification
- `crypto-post-quantum` (`_shared`) — 256-bit AEAD and constant-time MAC verification
