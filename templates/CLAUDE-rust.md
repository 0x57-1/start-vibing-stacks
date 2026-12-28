# {{PROJECT_NAME}}

> **SIZE LIMIT**: Target ≤ 20 KB / ~280 lines. Validate with `wc -c -l CLAUDE.md` before commit.

---

## Recent Changes

<!-- APPEND-ONLY LIFO. Prepend a new `### YYYY-MM-DD · branch · vX.Y.Z` entry (cap 10). Never edit a peer's entry. -->

### {{DATE}} · main · init
Initial Rust Native setup with `start-vibing-stacks`.

---

## 30 Seconds Overview

Rust Native project (`{{FRAMEWORK}}` / `{{DATABASE}}`) scaffolded with `start-vibing-stacks`. Update this section with your domain summary and service boundaries.

---

## Stack

| Component | Technology |
|---|---|
| Language | Rust stable (Edition 2024, `resolver = "3"`, MSRV 1.89+) |
| Architecture | Pure Modular Cargo Workspace (or single crate / `src-tauri/` desktop) |
| Infra Edges | Tokio · Axum 0.8 / Actix / Tonic · Reqwest (`rustls`) · Ratatui / Tauri v2 · `rmcp` |
| Persistence | SQLite (`rusqlite >= 0.41` bundled + optional `sqlite-vec` WAL) / PostgreSQL (`sqlx`) |
| Security | `#![forbid(unsafe_code)]`, `deny.toml`, `cargo-audit`, `rustls >= 0.23.23` + `aws-lc-rs`, `secrecy`/`zeroize`, `cap-std` |
| Testing | `cargo nextest` + doctests, `insta`, `proptest`, `rstest`, `xtask check-deps` |

---

## Architecture

```text
{{PROJECT_NAME}}/
├── Cargo.toml                  # Workspace manifest ([workspace.dependencies], [workspace.lints])
├── clippy.toml                 # allow-unwrap-in-tests, allow-expect-in-tests, await-holding guards
├── deny.toml                   # cargo-deny policy (advisories, bans, licenses, sources)
├── migrations/                 # Versioned SQL migrations
├── crates/                     # Library crates (*-proto is zero-IO + #![forbid(unsafe_code)])
├── apps/                       # Executables / daemons / CLI / TUI (or src-tauri/ for Tauri v2)
├── xtask/                      # Optional workspace automation (`cargo xtask check-deps`)
└── scripts/
    ├── rust-dev.mjs            # doctor | init | check-workspace | verify | fix | fmt-check | lint | test | run | doc | machete | xtask | audit | gate
    └── check-rust-security.mjs # Offline static Rust security heuristic gate
```

---

## Quality Gates

```bash
node scripts/rust-dev.mjs doctor              # Verify rustc, cargo, cc/clang/cl, rustfmt, clippy, audit, deny, nextest, machete
node scripts/rust-dev.mjs init                # Idempotently seed clippy.toml, rustfmt.toml, deny.toml, .cargo/config.toml (add --scaffold on greenfield)
node scripts/rust-dev.mjs verify -p <crate>   # Fast edit loop (short check + auto-expanded E0382/E0502/E0277 diagnostics + crate tests)
node scripts/rust-dev.mjs gate --strict       # Full local CI gate (workspace -> security -> fmt -> clippy -> test+doc -> xtask -> audit)
```

---

## Critical Rules

- **Lint inheritance:** every member crate MUST declare `[lints]\nworkspace = true` so `[workspace.lints]` applies.
- **In-crate organization:** thin `lib.rs` facade, `pub(crate)` by default, Rust 2018+ sibling module files (no `mod.rs` / `utils.rs`), newtypes + `TryFrom` at boundaries, single config load in `apps/*/src/main.rs`.
- **Zero IO in pure protocol crates (`*-proto`):** enforce `#![forbid(unsafe_code)]` and validate transitive dependency edges in `xtask check-deps`.
- **Never block Tokio workers:** offload `rusqlite`, `argon2`, `portable-pty`, `tree-sitter`, `rhai`, and `wasmtime` via `spawn_blocking` or dedicated OS threads; never hold sync locks / `DashMap` guards across `.await`.
- **Parameterized SQL only:** `rusqlite::params![]` or `sqlx::query` bindings — never `format!` SQL. Enable SQLite `WAL` + `foreign_keys = ON` + `busy_timeout`.
- **Error & secret discipline:** typed `thiserror` in `crates/*`, `anyhow` only in binaries; wrap secrets with `secrecy`/`zeroize` (never `#[derive(Debug)]` on secrets).

---

## FORBIDDEN

| Action | Reason |
|---|---|
| `danger_accept_invalid_certs(true)` | Disables TLS certificate verification (CWE-295) |
| `format!` SQL queries | SQL injection (CWE-89) |
| `Command::new("sh").arg("-c")` with interpolated input | OS command injection (CWE-78) |
| `unsafe {` without `// SAFETY:` comment | Unaudited memory safety boundary (`undocumented_unsafe_blocks = "deny"`) |
| Holding `Mutex`/`DashMap` guard across `.await` | Deadlocks and Tokio executor starvation |
| Committing secrets or `.env` values | Secret exposure |
