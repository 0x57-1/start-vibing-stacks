---
name: react-server-components
version: 1.2.0
description: "React 19.3 Server Components (RSC) production patterns for 2026: Server Components as default, 'use client' only on interactive leaves, streaming with Suspense, parallel data fetching with Promise.all, serialization rules, layered caching, Server Actions, use(browser()), Fragment in Flight. Flight CVE floor (do not stop at the first React2Shell patch). Use with Next.js 16+ App Router."
---

# React Server Components (2026 Production)

**Invoke when building any React 19.3+ application using the App Router (Next.js 16+, Remix RSC, TanStack Start, etc.).**

> 2026 reality: Server Components are the default. 40%+ bundle size reduction is common when done correctly. The mental model is: **Server Components fetch and render on the server. Client Components add interactivity. Keep the boundary small and explicit.**
>
> **Flight floor:** new apps pin `react` / `react-dom` / `react-server-dom-*` to **≥ 19.3.1** (Oct 14, 2026 `CVE-2026-126187` RCE + `GHSA-h3gv-c5rc-p453` DoS hit `19.3.0` as well). Older lines: **19.0.9 / 19.1.10 / 19.2.9**. Read `security-baseline/cve-watchlist.md` on lockfile hit. Do not invent exploit steps.

---

## 1. The Core Mental Model

| Component Type | Runs Where | Bundle Impact | Data Fetching | Interactivity |
|----------------|------------|---------------|---------------|---------------|
| **Server Component** (default) | Server | 0 KB to client | Direct (DB, API, FS) | None |
| **Client Component** (`'use client'`) | Client | Full JS shipped | Via props or API | Full (useState, useEffect, etc.) |

**Rule of thumb:**
- Default to Server Component.
- Add `'use client'` **only** when you need interactivity, browser APIs, or hooks.
- Keep Client Components as **small leaf components** near the user interaction.

---

## 2. Data Fetching — No Waterfalls

**Wrong (sequential):**

```tsx
// app/page.tsx
export default async function Page() {
  const user = await getUser();        // 200ms
  const posts = await getPosts(user);  // waits for user
  const comments = await getComments(); // waits for posts
  return <Dashboard ... />;
}
```

**Correct (parallel):**

```tsx
export default async function Page() {
  const [user, posts, comments] = await Promise.all([
    getUser(),
    getPosts(),
    getComments(),
  ]);
  return <Dashboard user={user} posts={posts} comments={comments} />;
}
```

Or use React's `cache()` for deduplication across the component tree.

---

## 3. Passing Data Across the Server → Client Boundary

**Only plain serializable data is allowed:**

- Primitives (`string`, `number`, `boolean`, `null`)
- Plain objects and arrays
- Dates (serialized as ISO strings in Next.js)
- Promises (React will suspend)
- Server-rendered JSX passed as `children` / slot props into a Client Component (standard composition)

**Forbidden:**

- Functions (except `'use server'` Server Action references)
- Class instances
- `Map`, `Set`, `Error`, `RegExp`
- Passing Client Component functions back up to Server Components

**Correct pattern:**

```tsx
// Server Component
const user = await getUser();
const safeUser = {
  id: user.id,
  name: user.name,
  createdAt: user.createdAt.toISOString(),
};

return <UserProfile user={safeUser} />; // Client Component
```

---

## 4. Streaming with Suspense

Slow data should be wrapped in `<Suspense>` so the rest of the page streams immediately.

```tsx
import { Suspense } from 'react';
import { Comments } from './comments';

export default function Page() {
  return (
    <div>
      <Header />                    {/* streams first */}
      <Suspense fallback={<CommentsSkeleton />}>
        <Comments />                {/* streams when ready */}
      </Suspense>
    </div>
  );
}
```

---

## 5. Server Actions (`'use server'`)

For mutations, use Server Actions instead of API routes.

```tsx
// app/actions.ts — always auth + Zod .strict() in every Server Action
'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { auth } from '@/lib/auth';

const CreatePostSchema = z.object({ title: z.string().min(1).max(200).trim() }).strict();

export async function createPost(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) throw new Error('Unauthorized');

  const parsed = CreatePostSchema.safeParse({ title: formData.get('title') });
  if (!parsed.success) return { error: 'Invalid title' };

  await db.post.create({ data: { title: parsed.data.title, authorId: session.user.id } });
  revalidatePath('/posts');
}
```

```tsx
// app/new-post.tsx (Client Component)
'use client';

import { createPost } from './actions';

export function NewPostForm() {
  return (
    <form action={createPost}>
      <input name="title" />
      <button type="submit">Create</button>
    </form>
  );
}
```

---

## 6. Caching Layers (Next.js 16+)

1. **React `cache()`** — per-request memoization
2. **`'use cache'` directive (`cacheLife` / `cacheTag`)** — Next.js 16 shared caching (replaces deprecated `unstable_cache`). **Never** call a `'use cache'` function through `unstable_cache()` (`GHSA-mfr8-8qww-v76h`), and pin `next ≥ 16.4.5` (`16.5.0+`) for Nov 2026 Cache Components fixes.
3. **`proxy.ts`** — Next.js 16 request boundary (replaces deprecated `middleware.ts`, runs on Node.js runtime).
4. **Dynamic functions** (`cookies()`, `headers()`) — opt out of static rendering.

---

## 7. Common Pitfalls in 2026

| Mistake | Fix |
|---------|-----|
| Putting `'use client'` at the root layout | Only add it to interactive leaves |
| Passing functions or class instances as props | Serialize on the server first |
| Sequential `await` in Server Components | Use `Promise.all` |
| Using Context at the root layout | Context only works inside Client Components |
| Forgetting to handle loading states with Suspense | Wrap slow sections in `<Suspense>` |
| Using `Date` objects directly across boundary | Convert to ISO string on the server |

---

## 8. When to Use Client Components

Only when you need:

- `useState`, `useEffect`, `useReducer`, `useContext`
- Browser APIs (`localStorage`, `window`, `document`)
- Event handlers (`onClick`, `onSubmit`)
- Third-party libraries that require the browser (many chart libs, drag-and-drop, etc.)
- `use(browser())` (React 19.3) — skip SSR for a leaf; wrap in `<Suspense>`

---

## 9. Hardening (no PoC)

| Rule | Why |
|------|-----|
| Pin Flight packages to the combined floor above | React2Shell follow-ons (DoS + Server Function source leak) |
| Validate every Server Action input (Zod) | Actions are public HTTP endpoints |
| Never interpolate secrets into Server Function source | CVE-2025-55183 class: stringified function body |
| Client first-party HTTP = axios instance | Next `fetch` stays on the server / Route Handler |
| `use(browser())` only for true browser widgets | Still streams a fallback — not a security boundary |

---

## See Also

- `nextjs-app-router` — framework-specific patterns on top of RSC
- `react-patterns` v2.1 — React 19.3 (`ViewTransition`, `browser()`, axios contract)
- `security-baseline/cve-watchlist.md` — named floors (Read on lockfile only)
- Official React docs: https://react.dev/reference/rsc/server-components

---

## Memory Optimization Trigger

If this skill accumulates many near-duplicate examples or grows beyond ~200 lines, run:

```bash
npx start-vibing-stacks memory optimize --dry-run
```