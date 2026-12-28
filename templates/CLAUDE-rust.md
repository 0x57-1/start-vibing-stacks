# {{PROJECT_NAME}}

> **SIZE LIMIT**: Target ≤ 20 KB / ~280 lines. Validate with `wc -c -l CLAUDE.md` before commit.

---

## Recent Changes

<!-- APPEND-ONLY LIFO. Prepend a new `### YYYY-MM-DD · branch · vX.Y.Z` entry (cap 10). Never edit a peer's entry. -->

### {{DATE}} · main · init
Initial Rust Native setup with `start-vibing-stacks`.

---

## 30 Seconds Overview

{{PROJECT_DESCRIPTION}}

---

## Stack

| Component | Technology |
|---|---|
| Language | Rust stable (Edition 2024, MSRV 1.85+) |
| Architecture | Pure Modular Cargo Workspace (`crates/*`, `apps/*`, `xtask`) — no opaque agent frameworks |
| Infra Edges | Tokio (`full`) · Axum 0.8 / Tower · Reqwest (`rustls-tls`) · Ratatui / Tauri v2 · `rmcp` |
| Persistence | SQLite (`rusqlite >= 0.41` bundled + `sqlite-vec` WAL) / PostgreSQL (`sqlx`) |
| Security | `#![forbid(unsafe_code)]`, `deny.toml`, `cargo-audit`, `rustls >= 0.23.23` + `aws-lc-rs`, `zeroize`, `cap-std` |
| Testing | `cargo test` / `cargo nextest`, `insta`, `proptest`, `xtask check-deps` |

---

## Architecture

```
{{PROJECT_NAME}}/
├── Cargo.toml                  # Workspace manifest ([workspace.dependencies], [workspace.lints])
├── deny.toml                   # cargo-deny policy (advisories, bans, licenses, sources)
├── migrations/                 # Versioned SQL migrations (e.g. state/, memory/, traffic/)
├── crates/                     # Library crates (*-proto is zero-IO + #![forbid(unsafe_code)])
├── apps/                       # Executables / daemons / CLI / TUI
├── xtask/                      # Workspace automation (`cargo run -p xtask -- check-deps`)
└── scripts/
    ├── rust-dev.mjs            # doctor | check | build | fmt-check | lint | test | xtask | audit | gate
    └── check-rust-security.mjs # Offline static Rust security gate
```

---

## Quality Gates

```bash
node scripts/rust-dev.mjs doctor        # Verify rustc, cargo, cc/clang, rustfmt, clippy, audit, deny
node scripts/rust-dev.mjs gate          # Full local CI gate (security -> fmt -> clippy -> test -> xtask -> audit)
```

---

## Critical Rules

- **Zero IO in pure protocol crates (`*-proto`):** enforce `#![forbid(unsafe_code)]` and validate dependency edges in `xtask check-deps`.
- **Never block Tokio workers:** offload `rusqlite`, `argon2`, compression, and PTY work via `tokio::task::spawn_blocking` or dedicated DB threads; never hold sync locks / `DashMap` guards across `.await`.
- **Parameterized SQL only:** `rusqlite::params![]` or `sqlx::query` bindings — never `format!` SQL. Enable SQLite `WAL` + `foreign_keys = ON` + `busy_timeout`.
- **Error discipline:** typed `thiserror` in `crates/*`, `anyhow` only in binaries (`apps/*`, `xtask`); no `.unwrap()`/`.expect()` on external input.
- **Crypto & TLS:** `rustls` + `aws-lc-rs`, 256-bit AEAD (`chacha20poly1305` / `aes-gcm-siv`), `argon2`, `zeroize`, `cap-std` FS sandboxing, `hickory-proto >= 0.26.2`.

---

## FORBIDDEN

| Action | Reason |
|---|---|
| `danger_accept_invalid_certs(true)` | Disables TLS certificate verification (CWE-295) |
| `format!` SQL queries | SQL injection (CWE-89) |
| `Command::new("sh").arg("-c")` with interpolated input | OS command injection (CWE-78) |
| `unsafe {` without `// SAFETY:` comment | Unaudited memory safety boundary |
| Holding `Mutex`/`DashMap` guard across `.await` | Deadlocks and Tokio executor starvation |
| Committing secrets or `.env` values | Secret exposure |
