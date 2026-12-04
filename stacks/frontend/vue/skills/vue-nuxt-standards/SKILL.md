---
name: vue-nuxt-standards
version: 1.0.0
description: >-
  Modern Vue 3.5+ and Nuxt 4 / 3.16+ standards: <script setup lang="ts">,
  Composition API, defineModel/defineProps/defineEmits, Pinia, Nuxt 4
  useFetch/$fetch + Nitro server routes, Tailwind CSS 4 (@theme), NUXT_PUBLIC_*
  secret hygiene, v-html XSS guard, Vitest + Playwright verification on
  http://127.0.0.1:3000. Invoke when building or reviewing Vue or Nuxt UI.
---

# Vue 3.5+ & Nuxt 4 Standards (2026)

**ALWAYS invoke when creating or refactoring Vue components, Pinia stores,
composables, or Nuxt pages/Nitro routes.**

## Version & Security Floors

- **Vue ≥ 3.5** (`<script setup lang="ts">`, reactive props destructure, `useTemplateRef`, `useId()`)
- **Nuxt ≥ 3.16 / 4.x** (`app/` directory structure, typed routes, Nitro server routes)
- **Tailwind CSS ≥ 4.3** (`@tailwindcss/vite` + `@theme` in CSS — no legacy `tailwind.config.js`)
- **Vite ≥ 6.3.4 / 7.x** (dev-server `server.fs.deny` security floor)
- **Axios ≥ 1.21.0** (if using Axios instead of `$fetch`/`ofetch`; follow `axios-http-client`)

## Component & Composable Rules

```vue
<script setup lang="ts">
import { computed, ref } from 'vue';

const props = withDefaults(
  defineProps<{
    status?: 'all' | 'open' | 'paid';
  }>(),
  { status: 'all' },
);

const emit = defineEmits<{
  selected: [id: string];
}>();

const search = ref('');
const { data, status: reqStatus, error, refresh } = await useFetch<Order[]>('/api/orders', {
  query: computed(() => ({ status: props.status })),
  default: () => [],
});

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q ? data.value.filter((o) => o.reference.toLowerCase().includes(q)) : data.value;
});
</script>

<template>
  <ErrorState v-if="error" :error="error" @retry="refresh" />
  <OrdersSkeleton v-else-if="reqStatus === 'pending' && !data.length" />
  <EmptyState v-else-if="!filtered.length" title="No orders found" />
  <ul v-else class="divide-y divide-border">
    <li v-for="order in filtered" :key="order.id">
      <button type="button" @click="emit('selected', order.id)">{{ order.reference }}</button>
    </li>
  </ul>
</template>
```

- Always use `<script setup lang="ts">` + TypeScript-based `defineProps<T>()` / `defineEmits<T>()` / `defineModel<T>()`.
- Always bind a stable `:key="item.id"` on `v-for`; never pair `v-if` and `v-for` on the same element.
- Keep async data fetching SSR-safe in Nuxt (`useFetch` / `useAsyncData` with unique deterministic keys); never call raw `fetch()` inside component setup without SSR deduplication.
- Handle all 4 states explicitly: **error**, **pending/skeleton**, **empty**, **data**.

## Security & Secret Hygiene

- **Never put secrets in `runtimeConfig.public` or `NUXT_PUBLIC_*` / `VITE_*` env vars** — they ship in the client bundle. Server secrets belong exclusively in `useRuntimeConfig()` server-only keys inside `server/api/**`.
- **XSS (`v-html`):** never pass untrusted HTML into `v-html`; sanitize strictly with DOMPurify + Trusted Types if rich HTML is unavoidable.
- **SSRF in Nitro (`server/api/**`):** validate any external URL before `$fetch` / `axios` (block private RFC1918 / `169.254.169.254` / loopback + `maxRedirects: 0`).
- **CSRF & Cookies:** set `httpOnly: true`, `secure: true`, `sameSite: 'lax'` on auth cookies in Nitro; validate `Origin` on state-changing cookie routes.
- Validate all Nitro request bodies/queries with **Zod `.strict()`** (`readValidatedBody` / `getValidatedQuery`).

## Testing & Local UI Verification

1. Unit/component tests with **Vitest** + `@vue/test-utils` (`@nuxt/test-utils` for Nuxt).
2. Local visual verification before finishing UI changes:
   - Nuxt: `npm run dev -- --host 127.0.0.1 --port 3000`
   - Vite Vue SPA: `npm run dev -- --host 127.0.0.1 --port 5173`
   - Walk affected routes with Playwright (`playwright-automation`) across **375 / 768 / 1280** viewports asserting **zero** `console.error`, **zero** hydration mismatches, and WCAG 2.2 AA (`ui-ux-audit`).

## Forbidden

| Pattern | Why | Use Instead |
|---|---|---|
| Options API (`export default { data() {} }`) on new code | Weak TS inference, boilerplate | `<script setup lang="ts">` |
| Secrets in `NUXT_PUBLIC_*` / `runtimeConfig.public` | Exposed in client HTML/JS | Server-only `runtimeConfig` |
| Unsanitized `v-html` | Stored/reflected XSS (CWE-79) | Text interpolation `{{ }}` or sanitized allowlist |
| `v-for` with `:key="index"` on mutable lists | Broken DOM diffing / state bugs | Stable `:key="item.id"` |
| `localStorage` for auth tokens | XSS-readable | HttpOnly cookie session |

## See Also

- `tailwind-patterns` — Tailwind CSS 4.3 `@theme` & container queries
- `axios-http-client` — hardened Axios ≥ 1.21.0 when used in Vue/Nuxt
- `ui-ux-audit` + `accessibility-wcag22` — WCAG 2.2 AA & multi-viewport checks
- `api-security-node` — Nitro / Node server route hardening
