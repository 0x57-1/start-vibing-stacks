---
name: rust-workspace
version: 1.3.0
description: Pure modular Rust Cargo Workspace architecture, resolver 3, [lints] workspace = true inheritance, clippy.toml, rustfmt.toml, .cargo/config.toml, transitive xtask check-deps (cargo_metadata), error boundaries, and phased dependency adoption. Use when designing or modifying Cargo.toml workspaces, xtask automation, or Rust crate boundaries.
---

# Rust Cargo Workspace & Pure Modular Architecture

## Critical Rules (read first)

1. **Workspace topology (`M-CARGO-WORKSPACE`, `M-CRATES-FLAT-FOLDER`, `M-CRATES-IN-WORKSPACE`):** use one root `Cargo.toml` with `resolver = "3"`, `members = ["crates/*", "apps/*", "xtask"]`, centralized `[workspace.dependencies]` (including sibling crates!), and `[workspace.lints]`. Never nest crates inside another crate's `src/`.
2. **Every member crate MUST inherit lints:** defining `[workspace.lints]` at the root does NOTHING unless every member `Cargo.toml` contains `[lints]\nworkspace = true`!
3. **Ship `clippy.toml` alongside `unwrap_used = "deny"`:** running `cargo clippy --all-targets -- -D warnings` with `unwrap_used = "deny"` breaks unit/integration tests unless `clippy.toml` enables `allow-unwrap-in-tests = true` and `allow-expect-in-tests = true`.
4. **Pure protocol / domain crates:** core protocol crates (`crates/*-proto`, `crates/*-types`) start with `#![forbid(unsafe_code)]`, perform **zero IO**, and NEVER pull in `tokio`, `rusqlite`, `sqlx`, `axum`, or `reqwest`.
5. **Transitive `xtask check-deps`:** enforce layered dependencies across the **resolved transitive graph** (NOT `--no-deps`!), so `*-proto` cannot depend on a crate that transitively brings in `tokio` or `rusqlite`.
6. **Lean Phase 0:** keep Phase 0 minimal (`serde`, `thiserror`, `anyhow`, `tracing`, `clap`, `uuid` v7, `xtask`); enable `tokio = { features = ["full"] }` only in `apps/*` (minimal features in libs) and add persistence/HTTP/sandbox/UI crates only when their vertical slice begins.

## Root `Cargo.toml` Baseline

```toml
[workspace]
resolver = "3"
members = ["crates/*", "apps/*", "xtask"]

[workspace.package]
edition = "2024"
rust-version = "1.89" # bump to 1.94 when using sqlx 0.9+
license = "MIT OR Apache-2.0"

[workspace.lints.rust]
unsafe_code = "warn"

[workspace.lints.clippy]
all = { level = "warn", priority = -1 }
unwrap_used = "deny"
expect_used = "deny"
dbg_macro = "deny"
todo = "deny"
undocumented_unsafe_blocks = "deny"
await_holding_lock = "deny"

[workspace.dependencies]
# Declare internal crates here so siblings use `my-proto.workspace = true`
tokio = { version = "1", default-features = false }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
toml = "1.2"
clap = { version = "4", features = ["derive", "env"] }
uuid = { version = "1", features = ["v7", "serde"] }
thiserror = "2"
anyhow = "1"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter", "json"] }
```

## Member Crate `Cargo.toml` Template (MANDATORY `[lints]`)

```toml
[package]
name = "my-proto"
version = "0.1.0"
edition.workspace = true
rust-version.workspace = true
license.workspace = true
publish = false

[lints]
workspace = true

[dependencies]
serde.workspace = true
thiserror.workspace = true
uuid.workspace = true
```

## Root `clippy.toml`, `rustfmt.toml`, `.cargo/config.toml` & `rust-toolchain.toml`

Run `node scripts/rust-dev.mjs init` to create missing baseline files idempotently (or `init --scaffold` on an empty repo). `allow-unwrap-in-tests` covers `#[test]` functions and `#[cfg(test)]` modules; for helper functions in `tests/*.rs` integration files, add `#![allow(clippy::unwrap_used, clippy::expect_used)]` at the top of the integration test file. Note: `await-holding-invalid-types` does not always catch wrapped `Option<Ref<...>>`, so always drop DashMap guards inside a tight `{ ... }` scope before `.await`.

```toml
# clippy.toml
allow-unwrap-in-tests = true
allow-expect-in-tests = true
await-holding-invalid-types = [
  "dashmap::mapref::one::Ref",
  "dashmap::mapref::one::RefMut",
  "dashmap::mapref::multiple::RefMulti",
  "dashmap::mapref::multiple::RefMutMulti",
  "dashmap::mapref::entry::Entry",
]
```

```toml
# rustfmt.toml
style_edition = "2024"
newline_style = "Unix"
```

```toml
# .cargo/config.toml
[alias]
xtask = "run --package xtask --"
```

```toml
# rust-toolchain.toml
[toolchain]
channel = "stable"
components = ["rustfmt", "clippy"]
```

## Transitive `xtask check-deps` (`cargo_metadata`)

In `xtask/Cargo.toml`, depend on `anyhow.workspace = true` and `cargo_metadata = "0.19"` (with `[lints] workspace = true`). Pass `--filter-platform` (via `rustc --print host-tuple`) so unrelated wasm/target-specific edges (e.g. `uuid → js-sys → tokio`) do not false-fail, and filter out `Development`-only edges so test harnesses don't false-positive:

```rust
use anyhow::{Context, Result, bail};
use cargo_metadata::{DependencyKind, MetadataCommand, PackageId};
use std::collections::{HashMap, HashSet, VecDeque};
use std::process::Command;

const FORBIDDEN_IN_PROTO: &[&str] = &[
    "tokio",
    "rusqlite",
    "sqlx",
    "reqwest",
    "axum",
    "actix-web",
    "tonic",
];

pub fn check_deps() -> Result<()> {
    let host_out = Command::new("rustc")
        .args(["--print", "host-tuple"])
        .output()?;
    let host = String::from_utf8(host_out.stdout)?.trim().to_owned();
    let meta = MetadataCommand::new()
        .other_options(vec!["--filter-platform".into(), host])
        .exec()?;
    let resolve = meta
        .resolve
        .as_ref()
        .context("missing resolved dependency graph")?;
    let pkg_names: HashMap<&PackageId, &str> = meta
        .packages
        .iter()
        .map(|p| (&p.id, p.name.as_str()))
        .collect();
    let edges: HashMap<&PackageId, Vec<&PackageId>> = resolve
        .nodes
        .iter()
        .map(|n| {
            let deps = n
                .deps
                .iter()
                .filter(|d| {
                    d.dep_kinds
                        .iter()
                        .any(|k| k.kind != DependencyKind::Development)
                })
                .map(|d| &d.pkg)
                .collect();
            (&n.id, deps)
        })
        .collect();

    for pkg in meta.workspace_packages() {
        if !(pkg.name.ends_with("-proto") || pkg.name.ends_with("-types")) {
            continue;
        }
        let mut seen = HashSet::new();
        let mut queue = VecDeque::from([&pkg.id]);
        while let Some(cur) = queue.pop_front() {
            for dep in edges.get(cur).into_iter().flatten() {
                if !seen.insert(*dep) {
                    continue;
                }
                let dep_name = pkg_names.get(dep).copied().unwrap_or("");
                if FORBIDDEN_IN_PROTO.contains(&dep_name) {
                    bail!(
                        "{} transitively depends on forbidden IO crate `{}`",
                        pkg.name,
                        dep_name
                    );
                }
                queue.push_back(dep);
            }
        }
    }
    Ok(())
}
```

## Native Build Toolchain & Structured Tracing

- `rusqlite` (`features = ["bundled"]`) and `sqlite-vec` compile embedded C sources via `cc` — verify `cc`/`clang` (macOS/Linux) or `cl.exe` (Windows MSVC) with `node scripts/rust-dev.mjs doctor`.
- Initialize `tracing-subscriber` **once** in `apps/*/src/main.rs` with `EnvFilter` (`RUST_LOG`); annotate functions with `#[tracing::instrument(skip(secret, conn))]` to redact credentials and PII.
- Prefer `Uuid::now_v7()` for time-ordered IDs across traces, events, and SQLite primary keys.

## See Also

- `rust-code-organization` — in-crate `src/` layout, visibility, newtypes, errors, config, and curated organization crates
- `rust-async-axum` — Tokio runtime hygiene, Axum 0.8 / Tower, `reqwest`, Actix, Tonic
- `rust-systems-infra` — `cap-std`, `portable-pty`, `tokio-vsock`, `rhai`, `wasmtime`, `rmcp`, `tree-sitter`
- `rust-persistence` — SQLite (`rusqlite` + `sqlite-vec` + WAL) and PostgreSQL (`sqlx`)
- `rust-security` — `deny.toml`, `cargo-audit`, `rustls`, Vault AEAD/Argon2/Zeroize, Egress/mTLS
- `rust-ui-tui-tauri` — `ratatui` TUI & `tauri` v2 Desktop guides
- `rust-testing` — `cargo nextest` + doctests, `insta`, `proptest`, deterministic replay tests
