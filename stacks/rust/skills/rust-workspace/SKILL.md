---
name: rust-workspace
version: 1.1.0
description: Pure modular Rust Cargo Workspace architecture, crate boundaries, xtask dependency-graph verification (cargo_metadata), error handling (thiserror/anyhow), tracing, and phased dependency adoption. Use when designing or modifying Cargo.toml workspaces, xtask automation, or Rust crate structure.
---

# Rust Cargo Workspace & Pure Modular Architecture

## Critical Rules (read first)

1. **Pure modular Rust core — frameworks only at infra edges:** keep core domain logic (orchestration, state machines, canonical protocols, policy guards) in pure Rust crates with explicit traits — avoid opaque all-in-one frameworks (e.g. third-party agent frameworks) that hide control loops, message state, or tool dispatch. Use frameworks only at infrastructure boundaries (`tokio`, `axum`, `actix-web`, `tonic`, `tauri` v2, `ratatui`) and focused SDKs (`rmcp`, `rusqlite`, `reqwest`).
2. **Workspace layout:** use `members = ["crates/*", "apps/*", "xtask"]` with `resolver = "2"` (or `"3"` on Rust 2024 edition), centralized `[workspace.dependencies]`, and shared `[workspace.lints]` so versions and warnings never drift across crates.
3. **Pure protocol / domain crates:** core protocol and schema crates (e.g. `crates/*-proto`, `crates/*-types`) MUST start with `#![forbid(unsafe_code)]`, perform **zero IO**, and avoid pulling in `tokio`, `rusqlite`, `axum`, or `reqwest` — depend only on `serde`, `uuid` (`v7`), `thiserror`, etc.
4. **Verify the crate graph in `xtask`:** enforce acyclic and layered dependencies (`*-proto` ← core/store/config/trace ← `apps/*`) in `xtask` using `cargo_metadata` (`cargo run -p xtask -- check-deps`) on every CI run.
5. **Error boundary & zero panics:** library crates (`crates/*`) return typed errors via `thiserror`; only binaries (`apps/*`, `xtask`) use `anyhow` at top-level boundaries. Never use `.unwrap()` or `.expect()` on runtime/external inputs in production code.
6. **Phase-gated dependencies:** start lean (Phase 0: `tokio`, `serde`, `toml`, `clap`, `uuid` v7, `thiserror`, `anyhow`, `tracing`, `rusqlite` bundled, `sqlite-vec`, `blake3`, `xtask`, `insta`) and introduce heavier layers (HTTP/WS, PTY/vsock/rhai, Vault/mTLS/egress, WASM/MCP, Ratatui/Tauri) only when that vertical slice begins.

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

## `xtask check-deps` Pattern (`cargo_metadata`)

- Add `.cargo/config.toml` alias: `[alias] xtask = "run --package xtask --"`.
- Keep `xtask/src/main.rs` small and deterministic:

```rust
use anyhow::{bail, Result};
use cargo_metadata::MetadataCommand;

const FORBIDDEN_IN_PROTO: &[&str] = &["tokio", "rusqlite", "sqlx", "reqwest", "axum", "actix-web", "tonic"];

pub fn check_deps() -> Result<()> {
    let meta = MetadataCommand::new().no_deps().exec()?;
    for pkg in meta.workspace_packages() {
        if pkg.name.ends_with("-proto") {
            for dep in &pkg.dependencies {
                if FORBIDDEN_IN_PROTO.contains(&dep.name.as_str()) {
                    bail!("{} must stay zero-IO (forbidden dep: {})", pkg.name, dep.name);
                }
            }
        }
    }
    Ok(())
}
```

## Native Build Toolchain (`cc` / `clang`) & Structured Tracing

- `rusqlite` (`features = ["bundled"]`) and `sqlite-vec` compile embedded C sources via `cc` — verify `cc`/`clang` with `node scripts/rust-dev.mjs doctor` and pin toolchain components (`rustfmt`, `clippy`) in `rust-toolchain.toml`.
- Initialize `tracing-subscriber` **once** in `apps/*/src/main.rs` with `EnvFilter` (`RUST_LOG`), never inside library crates. Explicitly `#[tracing::instrument(skip(secret, conn))]` for credentials, tokens, and PII.
- Prefer `Uuid::now_v7()` for time-ordered IDs across traces, turns, events, and SQLite primary keys.

## See Also

- `rust-async-axum` — Tokio runtime hygiene, Axum 0.8 / Tower, `reqwest`, Actix, Tonic
- `rust-systems-infra` — `cap-std`, `portable-pty`, `tokio-vsock`, `rhai`, `wasmtime`, `rmcp`, `tree-sitter`
- `rust-persistence` — isolated SQLite databases (`rusqlite` + `sqlite-vec` + WAL) and SQLx
- `rust-security` — `deny.toml`, `cargo-audit`, `rustls`, Vault AEAD/Argon2/Zeroize, Egress/mTLS
- `rust-ui-tui-tauri` — `ratatui` TUI & `tauri` v2 Desktop guides
- `rust-testing` — `cargo nextest`, `insta`, `proptest`, deterministic replay tests
