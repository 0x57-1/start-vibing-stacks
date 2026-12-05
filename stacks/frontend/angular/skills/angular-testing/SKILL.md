---
name: angular-testing
version: 1.1.0
description: >-
  Testing and local UI verification routine for Angular 20-22 apps: Vitest or
  Jest unit/component tests, TestBed with zoneless change detection, Angular
  CDK Component Harnesses, HttpTestingController, and Playwright visual/a11y
  verification on http://127.0.0.1:4200 across 375/768/1280 viewports. Invoke
  when writing Angular tests or verifying Angular UI changes.
---

# Angular Testing & Local UI Verification (2026)

**ALWAYS invoke when writing Angular unit/component/E2E tests or verifying UI changes.**

## Test Pyramid

| Layer | Tooling | What to verify |
|---|---|---|
| Pure logic & Signals stores | **Vitest** (or Jest) | `computed()` derivations, reducers, validators, pure helpers |
| Components & Forms | `TestBed` + **Angular Testing Library** / **CDK Component Harnesses** | Inputs/outputs, control flow (`@if`/`@for`/`@defer`), 422 validation display, accessible roles |
| HTTP services & interceptors | `provideHttpClient()` + `provideHttpClientTesting()` (`HttpTestingController`) | Auth headers, XSRF, single-flight 401 refresh, error normalization |
| Visual & E2E (mandatory on UI edits) | **Playwright** against `http://127.0.0.1:4200` | Zero console/page errors, hydration, viewports `375 / 768 / 1280`, axe-core WCAG 2.2 AA |

## Zoneless Component Test Pattern

```ts
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { OrdersPanelComponent } from './orders-panel.component';

describe('OrdersPanelComponent', () => {
  it('renders empty state when list is empty', async () => {
    await TestBed.configureTestingModule({
      imports: [OrdersPanelComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(OrdersPanelComponent);
    fixture.componentRef.setInput('status', 'open');
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('No matching orders');
  });
});
```

- Prefer `fixture.componentRef.setInput('prop', value)` + `await fixture.whenStable()` (zoneless-compatible — never rely on `fixture.detectChanges()` hacks for signal inputs).
- Prefer **CDK Component Harnesses** (`TestbedHarnessEnvironment.loader(fixture)`) for Material/CDK controls rather than brittle CSS selectors.
- Always call `httpTesting.verify()` in `afterEach` so unexpected requests fail the test.

## Local Visual Verification Routine (Before Finishing Any UI Task)

1. Run static checks first:
   ```bash
   npx ng build --configuration development
   npm test
   ```
2. Start the Angular dev server bound to loopback only:
   ```bash
   npx ng serve --host 127.0.0.1 --port 4200
   ```
3. Walk affected routes in headless Chromium via Playwright (`playwright-automation`):
   - Assert **zero** `console.error` and **zero** uncaught `pageerror` (catches NG0100, hydration mismatches `NG0500`, missing provider errors).
   - Check viewports **375×667**, **768×1024**, and **1280×800** for horizontal overflow, focus visibility, and dark/light theme contrast.
   - Never navigate to external third-party domains during verification.

## Forbidden

| Action | Why |
|---|---|
| Testing private class internals instead of rendered DOM / signals | Brittle refactors |
| Leaving Karma/Jasmine on greenfield Angular 20+ apps | Deprecated — use Vitest / Web Test Runner / Jest |
| Skipping `httpTesting.verify()` | Masks stray HTTP requests |
| Claiming UI works without running `ng build` + Playwright on `127.0.0.1:4200` | Misses hydration and runtime DI crashes |

## See Also

- `angular-standards` — Signals, zoneless `OnPush`, functional interceptors
- `angular-ui-patterns` — Tailwind 4, `@defer`, CDK A11y
- `playwright-automation` + `ui-ux-audit` — local headless browser verification
