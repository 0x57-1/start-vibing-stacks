---
name: angular-ui-patterns
version: 1.1.0
description: >-
  Angular 20-22 UI engineering with Tailwind CSS 4 (@tailwindcss/postcss and
  @theme tokens), Angular Material M3 / CDK / Spartan UI, @defer viewport and
  incremental hydration blocks, loading/error/empty hierarchy, and WCAG 2.2 AA
  accessibility. Invoke when building Angular pages, layouts, dialogs, tables,
  or theming.
---

# Angular UI Patterns — Tailwind CSS 4, Material M3 & CDK (2026)

**ALWAYS invoke when styling Angular components, configuring theming, building
modals/tables, or optimizing Core Web Vitals.**

## Design System First

1. Read `.claude/skills/design-system/SKILL.md` (or `.agents/skills/design-system/SKILL.md`) before adding tokens or new component variants.
2. Never mix two competing CSS frameworks (e.g. Tailwind + Bootstrap) in the same Angular app.

## Tailwind CSS 4 Integration in Angular

Use the official PostCSS plugin (no legacy `tailwind.config.js`):

```json
// .postcssrc.json
{
  "plugins": {
    "@tailwindcss/postcss": {}
  }
}
```

```css
/* src/styles.css */
@import "tailwindcss";

@theme {
  --color-surface: oklch(0.99 0.002 250);
  --color-ink: oklch(0.18 0.015 250);
  --color-brand: oklch(0.56 0.21 260);
  --color-danger: oklch(0.58 0.22 25);
}
```

- Use semantic tokens (`bg-surface`, `text-ink`, `bg-brand`) — never scatter raw hex colors in templates.
- Avoid `::ng-deep` (deprecated) and avoid `ViewEncapsulation.None` unless writing a dedicated theme stylesheet; prefer Tailwind utilities + CSS custom properties on `:host`.
- Keep component CSS minimal; style the host cleanly with `host: { class: 'block ...' }` in `@Component`.

## Component Primitives Choice

| Project needs | Recommended layer |
|---|---|
| Custom brand design system + Tailwind 4 | **Angular CDK** (`Dialog`, `Overlay`, `Menu`, `A11y`, `Listbox`) or **Spartan UI / Brn** primitives styled with Tailwind 4 |
| Enterprise admin / Material look | **Angular Material M3** (`mat.theme()` CSS system variables) + Tailwind 4 utilities for layout/spacing |

Do not hand-roll focus traps, popovers, or combobox keyboard navigation when `@angular/cdk` already provides WCAG-compliant primitives.

## Async UI States & `@defer`

Every data-driven view MUST handle all 4 states explicitly:
1. **Error** (`@if (state.error())` with retry action)
2. **Loading** (`@else if (state.isLoading())` with shape-matched skeleton)
3. **Empty** (`@empty` with clear call-to-action)
4. **Data** (happy path)

Use `@defer` to keep initial bundles tiny and enable incremental hydration on SSR:

```html
@defer (on viewport; hydrate on interaction) {
  <app-analytics-chart [series]="metrics()" />
} @placeholder (minimum 150ms) {
  <div class="h-64 rounded-xl bg-muted/40" aria-hidden="true"></div>
} @loading (after 100ms; minimum 300ms) {
  <app-chart-skeleton />
} @error {
  <app-error-state title="Could not load chart" />
}
```

- Keep `@placeholder` and `@loading` heights identical to the final widget to prevent CLS (Cumulative Layout Shift).
- Use `NgOptimizedImage` (`ngSrc`, `width`, `height`, `priority` on LCP image) for all content images.

## Accessibility (WCAG 2.2 AA + Angular CDK A11y)

- Use `cdkTrapFocus` on dialogs/drawers and restore focus to the trigger on close.
- Announce dynamic status updates via `LiveAnnouncer` (`@angular/cdk/a11y`) or `aria-live="polite"`.
- Ensure all icon buttons have `aria-label`, minimum `24×24 CSS px` (`44×44` recommended on touch), and visible `:focus-visible` outlines.
- Test viewports **375 × 667**, **768 × 1024**, **1280 × 800**, and **1440 × 900** (zero horizontal scroll).

## Forbidden

| Action | Why |
|---|---|
| `::ng-deep` in component styles | Deprecated, leaks styles globally |
| Legacy `tailwind.config.js` in Tailwind 4 | Use `@theme` in `src/styles.css` |
| Hand-rolled modal without focus trap + Esc close | Breaks WCAG 2.2 keyboard a11y — use `@angular/cdk/dialog` |
| Unsized `<img>` or missing `NgOptimizedImage` | Causes CLS and slow LCP |
| Omitting `@empty` / loading / error states | Blank screens on failures or slow networks |

## See Also

- `angular-standards` — Signals, zoneless `OnPush`, forms, HTTP
- `angular-testing` — Harnesses + Playwright verification on `127.0.0.1:4200`
- `tailwind-patterns` — Tailwind CSS 4.3 tokens, `@container-size`, OKLCH
- `ui-ux-audit` + `accessibility-wcag22` — full WCAG 2.2 AA audit checklist
