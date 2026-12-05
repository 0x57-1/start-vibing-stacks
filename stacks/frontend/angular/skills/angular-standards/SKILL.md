---
name: angular-standards
version: 1.1.0
description: >-
  Modern Angular 20-22 architecture and coding standards: standalone components
  by default, Signals (signal/computed/linkedSignal/input/output/model/resource),
  zoneless change detection with OnPush, built-in control flow (@if/@for/@switch/@defer),
  inject() DI, Typed Reactive Forms, and functional HttpClient interceptors with
  XSRF protection. Invoke when creating or refactoring Angular components,
  services, stores, forms, or HTTP clients.
---

# Modern Angular Standards (Angular 20–22, 2026)

**ALWAYS invoke when writing or refactoring Angular components, services,
stores, routes, or forms.**

## Version & Compiler Floors

- **Angular SSR ≥ 20.3.31 / 21.2.23 / 22.1.6**; align `core`, `compiler`, `platform-server`, and `@angular/ssr` on one patched release line
- **TypeScript strict mode** + `"strictTemplates": true` + `"strictInjectionParameters": true`
- **Standalone components, directives, and pipes only** (no new `NgModule`s; `standalone: true` is implicit in Angular 19+)
- **`ChangeDetectionStrategy.OnPush`** on every component — ready for **Zoneless** (`provideZonelessChangeDetection()` / `provideExperimentalZonelessChangeDetection()`)
- **Application Builder (`@angular/build:application` / esbuild + Vite dev server)** — never legacy webpack browser builder on new apps

## Signals-First Reactivity

Use Signals for UI state and derived values; reserve RxJS for complex async streams (websockets, debounce/switchMap pipelines, SSE).

```ts
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { OrdersApi } from './orders.api';

@Component({
  selector: 'app-orders-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (orders.error()) {
      <app-error-state [error]="orders.error()" (retry)="orders.reload()" />
    } @else if (orders.isLoading()) {
      <app-orders-skeleton />
    } @else {
      @for (order of filtered(); track order.id) {
        <app-order-row [order]="order" (selected)="orderSelected.emit($event)" />
      } @empty {
        <app-empty-state title="No matching orders" />
      }
    }
  `,
})
export class OrdersPanelComponent {
  private readonly api = inject(OrdersApi);

  readonly status = input<'all' | 'open' | 'paid'>('all');
  readonly orderSelected = output<string>();

  readonly query = signal('');
  readonly orders = rxResource({
    request: () => ({ status: this.status() }),
    loader: ({ request }) => this.api.list(request.status),
  });

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const list = this.orders.value() ?? [];
    return q ? list.filter((o) => o.reference.toLowerCase().includes(q)) : list;
  });
}
```

### Signal Rules
- Prefer `input()`, `input.required()`, `output()`, `model()`, `viewChild()`, `contentChild()` over `@Input()` / `@Output()` / `@ViewChild()`.
- Use `computed()` (or `linkedSignal()` for resettable local state) — **never** use `effect()` to synchronize state or derive values.
- Use `inject()` field initializers instead of constructor parameter injection.
- Every `@for` MUST specify an immutable `track` key (e.g. `track item.id`), never `track $index` for mutable/reorderable lists.

## Routing & Lazy Loading

- Define routes with `loadComponent` / `loadChildren` so every feature bundle is code-split by default.
- Use functional route guards (`CanActivateFn`, `CanMatchFn`) and `withComponentInputBinding()` so route params bind directly to `input()`.
- Prefer feature-scoped folders: `src/app/features/<domain>/{pages,components,services,models}/`.

## Typed Reactive Forms

```ts
import { inject } from '@angular/core';
import { NonNullableFormBuilder, Validators } from '@angular/forms';

export function createOrderForm() {
  const fb = inject(NonNullableFormBuilder);
  return fb.group({
    customerEmail: ['', [Validators.required, Validators.email]],
    quantity: [1, [Validators.required, Validators.min(1), Validators.max(999)]],
  });
}
```

- Always use `NonNullableFormBuilder` / strictly typed `FormGroup<T>` — never untyped `FormGroup` or template-driven `[(ngModel)]` for complex business forms.
- Disable submit buttons while in-flight and map server `422` validation errors onto individual `FormControl.setErrors({ server: msg })`.

## HTTP Layer (`HttpClient` vs Axios)

- **Default in Angular:** `provideHttpClient(withFetch(), withInterceptors([authInterceptor, errorInterceptor]), withXsrfConfiguration({ cookieName: 'XSRF-TOKEN', headerName: 'X-XSRF-TOKEN' }))`.
- Never allow user-supplied absolute URLs (`http://`, `https://`, `//`) to bypass `apiBaseUrl` in interceptors (same SSRF rule as Axios).
- Single-flight token refresh in functional interceptors using a shared `ReplaySubject`/`Observable` lock + `finalize()` cleanup.
- If the repo uses **Axios** (shared SDK/monorepo client), follow `axios-http-client` (`axios >= 1.21.0`, `allowAbsoluteUrls: false`, `AbortSignal`).

## Security & Sanitization

- Never call `DomSanitizer.bypassSecurityTrust*` on untrusted HTML/URLs.
- Keep secrets out of `environment.ts` (client bundles are public).
- Prefer HttpOnly cookies + XSRF header or BFF session over storing bearer tokens in `localStorage`.

## Forbidden

| Pattern | Why | Use Instead |
|---|---|---|
| New `NgModule`s | Legacy boilerplate, hurts tree-shaking | Standalone components + `provide*` |
| `*ngIf` / `*ngFor` / `*ngSwitch` | Legacy structural directives | `@if` / `@for (...; track id)` / `@switch` |
| `effect()` to derive state | Glitchy, redundant writes | `computed()` / `linkedSignal()` |
| `ChangeDetectionStrategy.Default` | Breaks zoneless perf | `ChangeDetectionStrategy.OnPush` |
| Unbounded `.subscribe()` without cleanup | Memory leaks | `toSignal()`, `rxResource()`, `takeUntilDestroyed()` |
| `localStorage` for auth tokens | XSS-readable | HttpOnly cookie + XSRF or BFF |

## See Also

- `angular-ui-patterns` — Tailwind CSS 4, Angular Material M3 / CDK, `@defer`, a11y
- `angular-testing` — Vitest/Jest, Component Harnesses, Playwright on `127.0.0.1:4200`
- `tailwind-patterns` — CSS-first `@theme` tokens and responsive utilities
- `axios-http-client` — when sharing an Axios client across a monorepo
