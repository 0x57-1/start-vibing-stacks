---
name: laravel-boost
version: 1.0.0
description: >
  Using official laravel/boost in Laravel projects — auto-detecting the Boost
  MCP server (DatabaseSchema, version-pinned SearchDocs, Tinker, LastError,
  ListRoutes) and discovering package-bundled skills under
  resources/boost/skills/ (Horizon, Cashier, Filament, Livewire, Spatie). Use
  when working in a Laravel repo that has laravel/boost installed or requested.
---

# Laravel Boost & Package-Bundled Skills

## Critical Rules (Top — Post-Compact Safe)

1. **Auto-detect `laravel/boost` first:** check `composer.json` for `laravel/boost` and `.mcp.json` / target MCP configs for a `laravel-boost` server before guessing Eloquent schemas, routes, or framework APIs.
2. **Use version-pinned Boost tools over memory:** when Boost MCP is active, query `SearchDocs` (version-matched to the installed Laravel + ecosystem packages), `DatabaseSchema`, `ListRoutes`, and `LastError` instead of relying on stale framework recall.
3. **Never run destructive queries through Boost `Tinker` or DB tools:** treat `Tinker` / `DatabaseQuery` strictly as read-only inspection on local dev databases — never execute mutations against staging/production or print `.env` secrets.
4. **Discover ecosystem package skills automatically:** check `vendor/*/*/resources/boost/skills/` (and synced `.claude/skills/` / `.agents/skills/`) — packages like **Horizon**, **Cashier**, **Filament**, **Livewire**, and **Spatie** ship version-matched Boost skills right inside Composer packages.

## 1. Setup & Refresh Workflow

```bash
# Install Boost as a dev dependency (local dev only — never in require)
composer require --dev laravel/boost

# Generate/refresh Boost MCP config & discovered package skills
php artisan boost:install
```

After running `php artisan boost:install` (or upgrading Composer packages), run `npx --yes start-vibing-stacks@latest migrate --apply` so any new MCP server config is non-destructively merged across Claude, Cursor, Codex, Grok, and Kimi without wiping SVS rules or `svs-peers`.

## 2. High-Signal Boost MCP Tools

| Boost Tool | Use When |
|---|---|
| `SearchDocs` | Verifying exact Laravel 12/13, Pest, Livewire, Filament, Cashier, or Horizon signatures for the installed lockfile version |
| `DatabaseSchema` | Checking real table columns, foreign keys, and indexes before writing migrations or Eloquent queries |
| `ListRoutes` | Auditing registered `routes/api.php` / `routes/web.php` URIs, middleware, and controller bindings |
| `LastError` / `ReadLogEntries` | Diagnosing the latest Laravel exception stack trace without manually tailing huge `storage/logs/laravel.log` files |
| `Tinker` | Read-only local container/model inspection (never mutating production or dumping secrets) |

## 3. Precedence with SVS Security Rules

Boost provides version-accurate Laravel docs and live local introspection; SVS security skills (`laravel-security`, `security-baseline`, `axios-laravel-api`, `check-laravel-layout.mjs`) remain mandatory on top (e.g., `app/Services/<Domain>/` & `app/Jobs/<Domain>/` layout, no mass-assignment, strict Sanctum/CSRF, no `DB::raw` interpolation).

## See Also

- `laravel-ai-mcp` — first-party `laravel/ai` agents and `laravel/mcp` server/tool authoring
- `laravel-architecture` — `app/Services/<Domain>/`, `app/Jobs/<Domain>/`, and `check-laravel-layout.mjs`
- `phpunit-testing` / `phpstan-analysis` — `laravel/pao` compact agent output for Pest/PHPStan
