---
name: rust-workspace
version: 1.0.0
description: Rust Cargo Workspace architecture, crate boundaries, xtask dependency-graph verification (cargo_metadata), error handling (thiserror/anyhow), tracing, and phased dependency adoption. Use when designing or modifying Cargo.toml workspaces, xtask automation, or Rust crate structure.
---

# Rust Cargo Workspace & Architecture

## Critical Rules (read first)

1. **Workspace layout:** use `members = ["crates/*", "apps/*", "xtask"]` with `resolver = "2"` (or `"3"` on Rust 2024 edition), centralized `[workspace.dependencies]`, and shared `[workspace.lints]` so versions and warnings never drift across crates.
2. **Pure protocol / domain crates:** core protocol and schema crates (e.g. `crates/*-proto`, `crates/*-types`) MUST start with `#![forbid(unsafe_code)]`, perform **zero IO**, and avoid pulling in `tokio`, `rusqlite`, `axum`, or `reqwest` — depend only on `serde`, `uuid` (`v7`), `thiserror`, etc.
3. **Verify the crate graph in `xtask`:** enforce acyclic and layered dependencies (`proto` ← `config`/`trace`/`store` ← `apps/*`) in `xtask` using `cargo_metadata` (`cargo run -p xtask -- check-deps`) on every CI run.
4. **Error boundary:** library crates (`crates/*`) return typed errors via `thiserror`; only binaries (`apps/*`, `xtask`) use `anyhow` at top-level boundaries. Never use `.unwrap()` or `.expect()` on runtime/external inputs in production code.
5. **Phase-gated dependencies:** start lean (Phase 0: `tokio`, `serde`, `toml`, `clap`, `uuid` v7, `thiserror`, `anyhow`, `tracing`, `rusqlite` bundled, `sqlite-vec`, `blake3`, `xtask`) and add heavier layers (HTTP/WS, crypto/vault, egress/DNS, WASM/MCP, TUI/Tauri) only when that phase begins.

## Workspace `Cargo.toml` Baseline

```toml
[workspace]
resolver = "2"
members = ["crates/*", "apps/*", "xtask"]

[workspace.package]
edition = "2024"
rust-version = "1.85"
license = "MIT OR Apache-2.0"

[workspace.lints.rust]
unsafe_code = "warn"

[workspace.lints.clippy]
all = { level = "warn", priority = -1 }
unwrap_used = "deny"
expect_used = "deny"
dbg_macro = "deny"
todo = "deny"

[workspace.dependencies]
tokio = { version = "1", features = ["full"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
toml = "0.8"
clap = { version = "4", features = ["derive", "env"] }
uuid = { version = "1", features = ["v7", "serde"] }
thiserror = "2"
anyhow = "1"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter", "json"] }
blake3 = "1"
```

## Native Build Toolchain (`cc` / `clang`)

- `rusqlite` with `features = ["bundled"]` and `sqlite-vec` compile embedded C sources via `cc`.
- Always verify a C compiler (`cc` / `clang`) is installed (`node scripts/rust-dev.mjs doctor`) before running `cargo build` or `cargo test`.
- Pin toolchain versions with `rust-toolchain.toml` (`channel = "stable"`, `components = ["rustfmt", "clippy"]`).

## Structured Logging & Tracing

- Initialize `tracing-subscriber` **once** in `apps/*/src/main.rs` with `EnvFilter` (`RUST_LOG`), never inside library crates.
- Annotate boundaries with `#[tracing::instrument(skip(secret_param, db_conn))]` — explicitly `skip` credentials, tokens, PII, and large payloads.
- Prefer `Uuid::now_v7()` for sortable, time-ordered IDs across traces, events, and SQLite primary keys.

## `xtask check-deps` Pattern

- Add `.cargo/config.toml` alias: `[alias] xtask = "run --package xtask --"`.
- In `xtask`, run `cargo_metadata::MetadataCommand::new().no_deps().exec()` and assert allowed edges per crate (e.g., `agent-proto` has zero internal crate deps and zero forbidden IO crates like `tokio`/`rusqlite`/`reqwest`).

## See Also

- `rust-async-axum` — Tokio runtime hygiene, Axum/Tower, WebSockets, IPC
- `rust-persistence` — isolated SQLite databases, `rusqlite` + `sqlite-vec`, SQLx
- `rust-security` — `deny.toml`, `cargo-audit`, `rustls`, AEAD/Argon2/Zeroize, `cap-std`
- `rust-testing` — `cargo nextest`, `insta`, `proptest`, deterministic async tests
