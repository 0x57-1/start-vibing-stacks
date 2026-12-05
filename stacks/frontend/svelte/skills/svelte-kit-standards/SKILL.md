---
name: svelte-kit-standards
version: 1.1.0
description: >-
  Modern Svelte 5 (Runes: $state, $derived, $effect, $props, $bindable) and
  SvelteKit 2.57.1+ / 3.1.1+ standards: +page.server.ts load & Form Actions, $env/static/private
  vs PUBLIC_* secret hygiene, CSRF origin checks, {@html} XSS guard, Tailwind
  CSS 4 (@theme), Vitest + Playwright verification on http://127.0.0.1:5173.
  Invoke when building or reviewing Svelte or SvelteKit UI.
---

# Svelte 5 & SvelteKit Standards (2026)

**ALWAYS invoke when creating or refactoring Svelte 5 components, runes stores,
SvelteKit load functions, or Form Actions.**

## Version & Security Floors

- **Svelte ≥ 5.x** (Runes by default — no legacy `export let` or `$:` reactive statements on new files)
- **SvelteKit ≥ 2.57.1 / 3.1.1** (server-only guard, body-limit, and Form Data DoS floors)
- **Tailwind CSS ≥ 4.3** (`@tailwindcss/vite` + `@theme` — no legacy `tailwind.config.js`)
- **Vite ≥ 6.4.5 / 7.3.7 / 8.3.3** (CVE-2026-112942 combined floor)
- **Axios ≥ 1.21.0** (if using Axios in client/server code; follow `axios-http-client`)

## Svelte 5 Runes Component Pattern

```svelte
<script lang="ts">
  interface Props {
    items: Order[];
    onSelect?: (id: string) => void;
  }

  let { items, onSelect }: Props = $props();
  let query = $state('');

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => i.reference.toLowerCase().includes(q)) : items;
  });
</script>

<input bind:value={query} placeholder="Filter orders..." aria-label="Filter orders" />

{#if filtered.length === 0}
  <EmptyState title="No matching orders" />
{:else}
  <ul class="divide-y divide-border">
    {#each filtered as item (item.id)}
      <li>
        <button type="button" onclick={() => onSelect?.(item.id)}>
          {item.reference}
        </button>
      </li>
    {/each}
  </ul>
{/if}
```

- Use `$derived` / `$derived.by` for computed values; **never** use `$effect` to synchronize state.
- Always supply a stable key in `{#each items as item (item.id)}`.
- Keep mutations in **`+page.server.ts` Form Actions** (progressive enhancement with `use:enhance`) or strictly validated `+server.ts` endpoints with **Zod `.strict()`**.

## Security & Secret Hygiene

- **Secrets boundary:** import server secrets ONLY from `$env/static/private` or `$env/dynamic/private` inside `*.server.ts` files. Never put secrets in `PUBLIC_*` or `VITE_*` env vars.
- **CSRF protection:** keep `kit.csrf.checkOrigin: true` (default) in `svelte.config.js` — never disable it globally in production.
- **XSS (`{@html}`):** never pass untrusted input into `{@html ...}` without strict DOMPurify / server HTML sanitization.
- **Authorization in `load` & `actions`:** verify `locals.user` and resource ownership inside every `+page.server.ts` / `+server.ts` (never trust layout auth checks alone — child server loads run in parallel!).
- **Cookies:** always set `{ path: '/', httpOnly: true, secure: true, sameSite: 'lax' }` on `cookies.set(...)`.

## Testing & Local UI Verification

1. Unit/component tests with **Vitest** + `@testing-library/svelte`.
2. Local visual verification before finishing UI changes:
   - Start dev server on loopback: `npm run dev -- --host 127.0.0.1 --port 5173`
   - Walk affected routes with Playwright (`playwright-automation`) across **375 / 768 / 1280** viewports asserting **zero** `console.error` / `pageerror`, accessible focus/labels (`ui-ux-audit` WCAG 2.2 AA), and light/dark contrast.

## Forbidden

| Pattern | Why | Use Instead |
|---|---|---|
| Legacy `export let` / `$:` in new Svelte 5 files | Deprecated reactivity model | `$props()`, `$state()`, `$derived()` |
| Relying only on `+layout.server.ts` for auth | Parallel child `load` / `actions` can bypass | Re-verify `locals.user` in every `load` & `action` |
| Secrets in `PUBLIC_*` / `$env/static/public` | Bundled into browser JS | `$env/static/private` in `*.server.ts` |
| Unsanitized `{@html userInput}` | Stored/reflected XSS (CWE-79) | Standard `{text}` escaping or DOMPurify |
| `kit.csrf.checkOrigin: false` in prod | Opens cross-site POST CSRF | Keep `true` (use dedicated webhook routes with HMAC verify) |

## See Also

- `tailwind-patterns` — Tailwind CSS 4.3 `@theme` & container queries
- `axios-http-client` — hardened Axios ≥ 1.21.0 when used with SvelteKit
- `ui-ux-audit` + `accessibility-wcag22` — WCAG 2.2 AA & multi-viewport checks
- `api-security-node` — Node/SvelteKit server endpoint hardening
