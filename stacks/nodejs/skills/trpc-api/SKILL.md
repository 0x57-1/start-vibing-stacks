---
name: trpc-api
version: 1.1.0
description: "tRPC end-to-end type-safe API routers for TypeScript/Next.js apps — context auth middleware, protectedProcedure, adminProcedure, Zod .strict() inputs, scoped projections, and React Query cache invalidation. Invoke when building or reviewing tRPC routers and procedures."
---

# tRPC API — End-to-End Type Safety

**ALWAYS invoke when building type-safe API routes with tRPC.**

## Structure

```
server/
├── trpc.ts              # tRPC init + context
├── routers/
│   ├── _app.ts          # Root router (merges all)
│   ├── user.router.ts
│   └── post.router.ts
└── middleware/
    └── auth.ts          # Auth middleware
```

## Setup

```typescript
// server/trpc.ts
import { initTRPC, TRPCError } from '@trpc/server';
import superjson from 'superjson';

const t = initTRPC.context<Context>().create({ transformer: superjson });

export const router = t.router;
export const publicProcedure = t.procedure;

export const protectedProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (!ctx.session?.user) throw new TRPCError({ code: 'UNAUTHORIZED' });
  return next({ ctx: { ...ctx, user: ctx.session.user } });
});

export const adminProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (ctx.user.role !== 'admin') throw new TRPCError({ code: 'FORBIDDEN' });
  return next({ ctx });
});
```

## Router Pattern

```typescript
// server/routers/user.router.ts
import { z } from 'zod';
import { router, protectedProcedure, adminProcedure } from '../trpc';

const PUBLIC_USER_SELECT = { id: true, name: true, email: true, role: true, createdAt: true } as const;

export const userRouter = router({
  me: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db.user.findUnique({ where: { id: ctx.user.id }, select: PUBLIC_USER_SELECT });
  }),

  update: protectedProcedure
    .input(z.object({ name: z.string().min(2).max(100).trim() }).strict())
    .mutation(async ({ ctx, input }) => {
      return ctx.db.user.update({
        where: { id: ctx.user.id },
        data: input,
        select: PUBLIC_USER_SELECT,
      });
    }),

  list: adminProcedure
    .input(z.object({ page: z.number().int().min(1).default(1), limit: z.number().int().min(1).max(100).default(20) }).strict())
    .query(async ({ ctx, input }) => {
      const { page, limit } = input;
      return ctx.db.user.findMany({
        select: PUBLIC_USER_SELECT,
        skip: (page - 1) * limit,
        take: limit,
      });
    }),
});
```

## Client Usage (React)

```tsx
import { trpc } from '@/utils/trpc';

function Profile() {
  const utils = trpc.useUtils();
  const { data: user, isLoading } = trpc.user.me.useQuery();
  const updateMutation = trpc.user.update.useMutation({
    onSuccess: () => utils.user.me.invalidate(),
  });

  if (isLoading) return <Skeleton />;
  return <div>{user?.name}</div>;
}
```

## FORBIDDEN

1. **REST endpoints when tRPC covers it** — use tRPC procedures
2. **Unvalidated input** — always use Zod `.input()`
3. **Public procedures for auth-required data** — use `protectedProcedure`
4. **Direct DB access in client** — always through tRPC procedures
