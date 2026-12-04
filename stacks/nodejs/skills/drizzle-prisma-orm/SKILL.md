---
name: drizzle-prisma-orm
version: 1.0.0
description: >-
  SQL ORM patterns for TypeScript / Node.js with Drizzle ORM and Prisma 6/7
  (PostgreSQL, MySQL, SQLite/Turso): parameterized queries, preventing sql.raw /
  $queryRawUnsafe SQLi, safe zero-downtime migrations, transactions, N+1
  avoidance, connection pooling in serverless/edge runtimes, and strict schema
  typing. Complements postgres-patterns and database-migrations.
---

# Drizzle ORM & Prisma (TypeScript / Node.js — 2026)

**ALWAYS invoke when writing SQL models, queries, transactions, or migrations
in Node.js / Next.js / Fastify / Hono / Bun with Drizzle or Prisma.**

## Choosing Between Drizzle & Prisma

| Need | Pick |
|---|---|
| Lightweight SQL-first queries, edge/serverless cold-start sensitivity, zero binary engine, Bun / Cloudflare / Vercel Edge | **Drizzle ORM** (`drizzle-orm` + `drizzle-kit`) |
| Schema-first modeling, declarative relations, large teams with generated typed client | **Prisma 6/7** (`prisma` + `@prisma/client`, prefer Driver Adapters / Rust-free client on edge) |

Do not mix both ORMs in the same service.

## SQL Injection Safety (Non-Negotiable)

```ts
// ✅ Drizzle — parameterized via sql`` tagged template or query builders
import { eq, and, sql } from 'drizzle-orm';
const rows = await db
  .select()
  .from(orders)
  .where(and(eq(orders.tenantId, session.tenantId), eq(orders.status, status)));

// ❌ FORBIDDEN — sql.raw with user input = SQLi (CWE-89)
await db.execute(sql.raw(`SELECT * FROM orders WHERE id = '${userInput}'`));

// ✅ Prisma — tagged template $queryRaw is parameterized
const found = await prisma.$queryRaw<Order[]>`
  SELECT id, total_cents FROM orders WHERE tenant_id = ${session.tenantId} AND id = ${id}
`;

// ❌ FORBIDDEN — $queryRawUnsafe with interpolation
await prisma.$queryRawUnsafe(`SELECT * FROM orders WHERE id = '${id}'`);
```

## Multi-Tenant Ownership, Transactions & Anti-N+1

- **Scope every query to the authenticated owner/tenant:** never `findUnique({ where: { id } })` without checking `tenantId`/`userId` from session (prevents IDOR, CWE-639).
- **Transactions:** wrap multi-table writes (balances, inventory, ledger + audit log) in `db.transaction(async (tx) => { ... })` or `prisma.$transaction(async (tx) => { ... })` with row locking (`FOR UPDATE` where needed).
- **Anti-N+1:** use `db.query.orders.findMany({ with: { items: true } })` (Drizzle relational) or `include` / `select` (Prisma) — never query inside a `for`/`map` loop. Always project minimal columns (`select`) so password hashes / secrets never leak into responses.
- **Pagination:** prefer cursor/keyset pagination (`WHERE id > $cursor LIMIT 25`) on large tables; bound `limit <= 100`.

## Connection Pooling & Migrations

- **Serverless / Next.js dev HMR:** singleton client cached on `globalThis` so hot reloads don't exhaust Postgres connections; use transaction pooler (PgBouncer / Supabase / Neon Pooler) in production.
- **Zero-downtime migrations (`database-migrations`):**
  - Drizzle: commit generated SQL files (`drizzle-kit generate`), run `drizzle-kit migrate` in deploy pipeline — never `drizzle-kit push` in production.
  - Prisma: commit `prisma/migrations/`, run `prisma migrate deploy` in production — never `prisma db push` or `migrate dev` in prod.

## Forbidden

| Action | Why |
|---|---|
| `sql.raw(...)` or `$queryRawUnsafe(...)` with untrusted input | SQL injection (CWE-89) |
| Returning whole `User` row without `select` | Leaks `passwordHash`, `mfaSecret`, tokens |
| `drizzle-kit push` / `prisma db push` in production | Destructive schema drift without audit trail |
| Creating `new PrismaClient()` / `new Pool()` per request | Connection exhaustion under load |
| Querying inside `items.map(async ...)` | N+1 query storm |

## See Also

- `postgres-patterns` — Postgres indexes, JSONB, EXPLAIN, isolation levels
- `database-migrations` — expand/contract zero-downtime migration checklist
- `api-security-node` — authz, Zod `.strict()`, rate limiting
