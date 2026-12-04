---
name: hono-api
version: 1.0.0
description: >-
  Hono API engineering for Node.js 24, Bun, and Edge runtimes: typed routes,
  @hono/zod-validator with strict Zod 4 schemas, secureHeaders, strict CORS
  allowlist, jose JWT single-algorithm auth middleware, rate limiting, structured
  error handling, and @hono/zod-openapi. Invoke when building or reviewing Hono
  HTTP APIs.
---

# Hono API Patterns (Node 24 / Bun / Edge — 2026)

**ALWAYS invoke when creating or reviewing Hono routes, middlewares, auth, or
validation.**

## Hardened App Skeleton (`src/app.ts`)

```ts
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';

type Env = { Variables: { userId: string; tenantId: string } };
export const app = new Hono<Env>();

const ALLOW_ORIGINS = (process.env['CORS_ORIGINS'] ?? '').split(',').filter(Boolean);

app.use('*', secureHeaders());
app.use(
  '/api/*',
  cors({
    origin: (origin) => (ALLOW_ORIGINS.includes(origin) ? origin : ''),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE'],
  }),
);
app.use('/api/*', bodyLimit({ maxSize: 1024 * 1024 })); // 1 MB default cap

const CreateOrderSchema = z
  .object({
    productId: z.string().uuid(),
    quantity: z.number().int().min(1).max(100),
  })
  .strict();

app.post('/api/orders', authMiddleware, zValidator('json', CreateOrderSchema), async (c) => {
  const input = c.req.valid('json');
  const userId = c.get('userId'); // derived from verified JWT/session, NEVER body
  const order = await createOrder({ ...input, userId });
  return c.json({ data: order }, 201);
});

app.onError((err, c) => {
  // Never leak stack traces or SQL errors in production
  console.error('[hono]', err.message);
  return c.json({ error: 'Internal server error' }, 500);
});
```

## Security & Architecture Rules

- **Strict validation everywhere:** use `@hono/zod-validator` (or `@hono/zod-openapi`) with `.strict()` on every JSON body, query, and param schema.
- **Auth middleware:** verify JWTs with `jose` pinning a single asymmetric/symmetric algorithm (`algorithms: ['EdDSA']` / `['RS256']` / `['HS256']`), `issuer`, and `audience`; set `c.set('userId', sub)` and never read owner IDs from `c.req.json()`.
- **Body limits & rate limiting:** enforce `bodyLimit()` globally + stricter rate limits on `/auth/*` routes (5 req / 15 min / IP).
- **Cookies:** set auth cookies with `setCookie(c, 'session', val, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' })`.
- **Testing:** test routes directly with `await app.request('/api/orders', { method: 'POST', ... })` in Vitest / `bun test` — zero port binding required!

## Forbidden

| Action | Why |
|---|---|
| `cors({ origin: '*', credentials: true })` | Invalid/insecure credentialed CORS (CWE-942) |
| `await c.req.json()` without Zod `.strict()` | Mass assignment & type confusion (CWE-20 / CWE-915) |
| Trusting `c.req.header('x-forwarded-for')` without trusted proxy config | Spoofable rate limits / audit logs |
| Returning `err.stack` in `app.onError` | Information disclosure (CWE-209) |

## See Also

- `api-security-node` — full Node/Edge OWASP + PQC security overlay
- `drizzle-prisma-orm` — parameterized SQL persistence
- `openapi-design` — contract-first API design
- `axios-http-client` — outbound HTTP client hardening
