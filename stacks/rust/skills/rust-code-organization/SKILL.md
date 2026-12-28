---
name: rust-code-organization
version: 1.1.0
description: Idiomatic Rust code organization inside crates and workspaces — function vs module vs crate boundaries, src/ layout, pub(crate) visibility, type-driven design (newtypes, TryFrom, enums over bools), error flow, async Send/borrow-checker anti-thrashing fixes, config wiring, and curated project-organization crates. Synthesizes Microsoft Pragmatic Rust Guidelines (MIT) and Rust API Guidelines. Use when structuring, refactoring, or fixing borrow-checker/Send/lifetime issues in Rust.
---

# Rust Code Organization & Pragmatic Project Hygiene

> Distilled from **Microsoft Pragmatic Rust Guidelines** (MIT, `M-*` rules) and **Rust API Guidelines** (`C-*` rules) into concrete rules the compiler and Clippy cannot judge alone.

## Critical Rules (read first)

1. **Right-size boundaries (function → module → crate):** do NOT create a new crate for every feature or dump unrelated code into `utils.rs`/`helpers.rs`. Deliberately stricter than `M-SMALLER-CRATES` ("split when in doubt"): split a new crate ONLY when it owns a distinct dependency boundary (e.g. zero-IO `*-proto`, isolated FFI `*-store`), compilation unit, or binary target.
2. **Thin `lib.rs` facade & `pub(crate)` by default:** keep `src/lib.rs` as module declarations, crate-level lints/docs, and curated re-exports — put logic in domain modules (`src/session.rs`, `src/store/sqlite.rs`). Default every item to private or `pub(crate)`; expose `pub` only at the crate's intentional API surface.
3. **Modern module style (no `mod.rs` sprawl):** use Rust 2018+ sibling files (`src/store.rs` + `src/store/migrations.rs`) consistently across the repo instead of `src/store/mod.rs`. **One exception:** shared integration test helpers under `tests/common/mod.rs` MUST keep `mod.rs` so Cargo does not compile `common.rs` as an empty test binary. Avoid glob re-exports (`pub use foo::*`).
4. **Parse, don't validate (`M-STRONG-TYPES-GUARD`):** wrap domain IDs and validated invariants in newtypes (`pub struct TurnId(Uuid)` / `NonEmptyString`) parsed via `TryFrom` at system boundaries; prefer two-variant `enum`s over obscure `bool` parameters.
5. **Single config load in `apps/*/src/main.rs`:** load and validate config once at process startup and pass typed config structs down via constructors. Library crates (`crates/*`) NEVER read `std::env::var` or global statics directly.
6. **Structured logs, never `println!` (`M-LOG-NOT-PRINT`):** library crates emit `tracing::{debug,info,warn,error}!`; reserve stdout/stderr writing for CLI presentation layers in `apps/*`.

## Decision Table: Function vs Module vs Crate

| Signal | Put it in |
|---|---|
| Helper used by one feature, < ~80 lines | Private `fn` in the same module |
| Distinct cohesive responsibility, own invariants/tests | New module (`src/<domain>.rs`) with `pub(crate)` API |
| Separate dependency boundary (zero-IO `*-proto`, isolated FFI/SQLite, proc-macro, reusable binary/lib) | New sibling crate under `crates/<name>/` registered in root `[workspace.dependencies]` |
| Executable entrypoint (daemon, CLI, TUI, Tauri host) | `apps/<name>/` — thin wiring calling `crates/*` |

## Reference Crate Tree

```text
crates/my-domain/
├── Cargo.toml               # [lints] workspace = true, deps via *.workspace = true
├── src/
│   ├── lib.rs               # Thin facade: module decls + curated `pub use`
│   ├── error.rs             # Typed `thiserror::Error` enum for this crate
│   ├── types.rs             # Newtypes (`UserId`, `TenantSlug`) + `TryFrom`
│   ├── service.rs           # Domain logic with trait seams (`Send + Sync`)
│   └── service/
│       └── policy.rs        # Focused sub-module (no `mod.rs`)
└── tests/
    └── integration.rs       # Public API & behavioral tests (no internal mocks)
```

## Type-Driven Boundaries & Error Flow

```rust
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct SessionId(Uuid);

impl SessionId {
    #[must_use]
    pub fn new() -> Self {
        Self(Uuid::now_v7())
    }
    #[must_use]
    pub fn as_uuid(self) -> Uuid {
        self.0
    }
}

impl Default for SessionId {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TenantSlug(String);

impl TenantSlug {
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for TenantSlug {
    type Error = DomainError;

    fn try_from(raw: String) -> Result<Self, Self::Error> {
        let valid = !raw.is_empty()
            && raw.len() <= 64
            && raw
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if valid {
            Ok(Self(raw))
        } else {
            Err(DomainError::InvalidSlug(raw))
        }
    }
}

#[derive(Debug, Error)]
pub enum DomainError {
    #[error("session not found: {0:?}")]
    NotFound(SessionId),
    #[error("invalid slug: {0}")]
    InvalidSlug(String),
    #[error("storage failure")]
    Storage(#[source] Box<dyn std::error::Error + Send + Sync>),
}
```

- **Library crates (`crates/*`):** return typed `DomainError` (`thiserror`); preserve root causes with `#[source]`, never stringify errors into `String`.
- **HTTP/IPC adapter crates (`crates/*-api`, `src-tauri`):** own `build_router` and `ApiError` (with `impl From<DomainError> for ApiError`) so `crates/*-api/tests/` can test routes in-process with `tower::ServiceExt::oneshot`, while **`apps/*`** stays pure startup wiring (config load, tracing init, `TcpListener`, graceful shutdown).
- **DTO separation:** keep HTTP/JSON wire structs (`CreateItemRequest`, `ItemResponse`) separate from persistence rows and domain entities so schema changes never leak across layers.

## Async `Send`, Borrow-Checker & Error Anti-Thrashing Guide

When `node scripts/rust-dev.mjs verify -p <crate>` fails with the same error code twice, change the ownership/type design using this table instead of patching with `.clone()` or `#[allow]`:

| Symptom / Compiler Error | Root Cause | Canonical Fix |
|---|---|---|
| `future cannot be sent between threads safely` (`!Send`) | Holding `Rc`, `RefCell`, `MutexGuard`, `DashMap` `Ref`, or `rusqlite::Connection` across `.await` | Drop the guard in a tight `{ ... }` block before `.await`; replace `Rc` with `Arc`; offload `rusqlite` to `spawn_blocking` |
| `E0502` / `E0499` (mutable + immutable borrow conflict) | Calling `&mut self` while holding a slice/ref borrowed from `self` | Split `self` into distinct field borrows (`fn helper(&mut self.items, &self.config)`), return an owned key/index, or finish reading before mutating |
| `E0597` / `borrowed value does not live long enough` in `tokio::spawn` | `tokio::spawn` requires `'static` futures, not `&self` references | Clone an `Arc<T>` handle (`let state = Arc::clone(&state);`) before `async move { ... }` |
| `clippy::unwrap_used` inside `tests/*.rs` helper | `allow-unwrap-in-tests` only covers `#[test]` / `#[cfg(test)]`, not plain helpers in `tests/` | Return `Result<(), Box<dyn std::error::Error>>` with `?` from integration tests/helpers (or `#![allow(clippy::unwrap_used, clippy::expect_used)]` at file top) |
| `Box<dyn Error>` fails `Send + Sync` bound | Missing trait object bounds in async/Tokio context | Use `Box<dyn std::error::Error + Send + Sync>` or typed `thiserror::Error` |
| `trait bound ...: Handler<_, _> is not satisfied` (Axum) | Extractor order wrong (`State`/`Path` must precede body `Json`) or non-`IntoResponse` return type | Put `Json<T>`/`Bytes` **last** in handler args; ensure error implements `IntoResponse`; check with `#[axum::debug_handler]` |

## Curated Packages & Tools for Rust Project Organization

Start lean in Phase 0 and adopt optional crates only when the repo actually needs them:

| Stage | Tool / Crate | Purpose |
|---|---|---|
| **Phase 0 (zero install)** | `[workspace.lints]` + `[lints] workspace = true` + `clippy.toml` + `rustfmt.toml` | Enforces identical lints (`unwrap_used`, `expect_used`, `undocumented_unsafe_blocks`, `await_holding_lock`) across every crate |
| **Phase 0 (dev tools)** | `cargo-deny`, `cargo-nextest` | Advisories/licenses/bans (`deny.toml`) and fast isolated test execution |
| **Workspace hygiene** | `cargo-machete` | Fast detection of unused `Cargo.toml` dependencies (`node scripts/rust-dev.mjs machete`) |
| **Large workspaces (10+ crates)** | `cargo-hakari` | Generates workspace-hack crate to unify features and cut rebuild time |
| **Published libraries** | `cargo-semver-checks`, `cargo-hack` | Catches accidental breaking API changes and tests `--each-feature` matrices |
| **Supply chain (prod)** | `cargo-audit`, `cargo-vet`, `cargo-auditable` | RUSTSEC checks, recorded human dependency audits, and embedded SBOM metadata in binaries |
| **On demand (domain)** | `secrecy` | `SecretString` / `SecretBox<T>` with automatic redacted `Debug` + `ZeroizeOnDrop` |
| **On demand (domain)** | `camino`, `etcetera` | UTF-8 `Utf8PathBuf` and cross-platform XDG/macOS/Windows config/cache dirs |
| **On demand (domain)** | `figment` | Layered config (defaults → TOML → env → CLI) when `toml` + `clap` outgrow simple files |
| **On demand (domain)** | `nutype` or `derive_more`, `bon` | Validated newtypes and type-safe builders once handwritten boilerplate repeats |
| **On demand (testing)** | `insta`, `proptest`, `rstest`, `cargo-llvm-cov` | Snapshots, property fuzzing, parameterized fixtures, and line coverage |

## Common AI-Agent Anti-Patterns in Rust (Avoid)

- **Tautological tests (`M-TAUTOLOGICAL-TESTS`):** asserting a mock returns what you just programmed it to return — test real invariants, state transitions, and error paths.
- **Blind `.clone()` to silence the borrow checker:** borrow (`&str`, `&[T]`, `Arc<T>`) first; clone only when ownership transfer is intentional.
- **`utils.rs` / `common.rs` junk drawers:** name modules after the domain capability they own.
- **Non-deterministic ordering in serialized output/tests:** use `BTreeMap` / `BTreeSet` (or explicit `.sort()`) instead of `HashMap` iteration order when emitting JSON, snapshots, or hashes.
- **Leaking `tokio` full features into libraries:** enable only the minimal Tokio features each library crate needs (keep `features = ["full"]` in `apps/*`).

## See Also

- `rust-workspace` — Cargo Workspace topology, `resolver = "3"`, `clippy.toml`, and transitive `xtask check-deps`
- `rust-async-axum` — concrete Axum 0.8 `AppState`, `ApiError`, and graceful shutdown
- `rust-security` — `deny.toml`, `secrecy`/`zeroize`, `rustls`, and `check-rust-security.mjs`
- `rust-testing` — `nextest` + doctests, `insta`, `proptest`, `oneshot` HTTP tests
