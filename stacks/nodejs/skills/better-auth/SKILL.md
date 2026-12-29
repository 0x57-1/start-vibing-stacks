---
name: better-auth
version: 1.0.0
description: >
  Better Auth integration for Node.js, Next.js, Hono, and Fastify — Drizzle and
  Prisma adapter schema generation (npx auth@latest generate), BETTER_AUTH_SECRET
  entropy, trustedOrigins and CSRF protection, rate limiting, RBAC organizations,
  passkeys/2FA, and server-side session checks. Use when adding or auditing
  Better Auth authentication in TypeScript apps.
---

# Better Auth (Node.js / Next.js / Hono / Fastify)

## Critical Rules (Top — Post-Compact Safe)

1. **Strong secret & explicit URL:** require `BETTER_AUTH_SECRET` (≥ 32 bytes cryptographically random, never hardcoded or committed) and explicit `BETTER_AUTH_URL` + `trustedOrigins` allowlist (never wildcard origins with credentials).
2. **Generate ORM schemas via CLI, never hand-guess auth tables:** run `npx @better-auth/cli@latest generate` (or `npx auth@latest generate`) after enabling plugins (`organization`, `twoFactor`, `passkey`, `admin`) and commit the resulting Drizzle/Prisma migration.
3. **Always verify sessions server-side (`auth.api.getSession({ headers })`):** never trust client-side `useSession()` state, JWTs in `localStorage`, or unverified middleware cookie presence alone as an authorization check on Server Actions or API mutations.
4. **Enable rate limiting & HttpOnly/Secure/SameSite cookies:** configure Better Auth's built-in rate limiter (backed by Redis/database in multi-instance production) on `/sign-in`, `/sign-up`, password reset, and OTP/2FA endpoints.

## 1. Server Setup & Framework Mounting

```ts
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { organization, twoFactor } from 'better-auth/plugins';
import { db } from '@/db';

export const auth = betterAuth({
  secret: process.env['BETTER_AUTH_SECRET'],
  baseURL: process.env['BETTER_AUTH_URL'],
  trustedOrigins: [process.env['APP_ORIGIN']!],
  database: drizzleAdapter(db, { provider: 'pg' }),
  emailAndPassword: { enabled: true, minPasswordLength: 12 },
  rateLimit: { enabled: true, window: 60, max: 60 },
  plugins: [organization(), twoFactor()],
});
```

- **Next.js App Router:** mount `toNextJsHandler(auth)` at `app/api/auth/[...all]/route.ts`, include `nextCookies()` plugin when calling `auth.api.*` inside Server Actions, and guard every Server Action with `await auth.api.getSession({ headers: await headers() })`.
- **Hono / Fastify:** mount `/api/auth/*` directly onto `auth.handler(c.req.raw)` (Hono) or standard Web Request adapter (Fastify), preserving raw request headers and `Set-Cookie` headers cleanly.

## 2. RBAC, Organizations & 2FA Hygiene

- Scope every tenant query by the verified `session.session.activeOrganizationId` and verify member role/permission via `auth.api.hasPermission(...)` — never trust `organizationId` from request body alone (prevents IDOR / BOLA).
- Enforce 2FA / Passkeys (`twoFactor`, `passkey`) for admin and billing roles, invalidate all sessions on password reset, and verify email ownership before linking OAuth providers (`accountLinking` must never auto-link unverified emails).

## See Also

- `api-security-nodejs` — CORS, CSP, headers, and rate-limiting baseline
- `drizzle-prisma-orm` — schema migrations and parameterized queries
- `nextjs-app-router` / `hono-api` / `fastify-api` — protected route patterns
- `security-baseline` (`_shared`) — OWASP A01/A07 auth checklist
