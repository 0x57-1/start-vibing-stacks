---
name: rust-native
version: 1.3.0
description: Always-on Rust backend and systems workflow — deterministic edit-verify-gate loop, pure modular Cargo Workspace (frameworks only at infra edges), lint inheritance + clippy.toml, xtask transitive graph checks, Tokio/Axum/Tauri/Ratatui, SQLite/SQLx, rustls/PQC security, and CI gates.
---

# Rust Native Backend & Systems Workflow

- **Deterministic agent loop (run in order):**
  1. **Bootstrap once:** `node scripts/rust-dev.mjs doctor` then `node scripts/rust-dev.mjs init` (`init --scaffold` on empty repo) for `clippy.toml`, `rustfmt.toml`, `deny.toml`, `.cargo/config.toml`, `rust-toolchain.toml`.
  2. **Inner edit loop:** `node scripts/rust-dev.mjs verify -p <crate>` (short check + auto-expanded borrow/Send diagnostics + crate tests) — fix **only the FIRST** error; if the same error repeats twice, change ownership/types (`rust-code-organization` table) instead of `.clone()`/`unwrap()`/`#[allow]`. Format safely with `node scripts/rust-dev.mjs fix -p <crate>`.
  3. **Ship gate (mandatory before commit/push):** `node scripts/rust-dev.mjs gate --strict` (`check-workspace` + `check-rust-security.mjs --strict` + `fmt-check` + `clippy -D warnings` + `test` + doctests + `xtask check-deps` + `audit`/`deny`).
- **Pure modular Rust core:** keep domain orchestration, canonical state/transcripts, and tool dispatch in plain Rust crates (`tokio` + `reqwest` + `serde` + traits for deterministic replay). Use frameworks **only** at infrastructure edges (`tokio`, `axum` 0.8, `actix-web`, `tonic`, `tauri` v2, `ratatui`) and focused SDKs (`rmcp`, `rusqlite`, `reqwest`, `cap-std`, `portable-pty`, `rhai`, `wasmtime`) — avoid opaque third-party agent frameworks.
- **Workspace & lint inheritance:** use `resolver = "3"`, `members = ["crates/*", "apps/*", "xtask"]`, `[workspace.dependencies]` (including sibling crates), `[workspace.lints]` + **`[lints] workspace = true` in every member crate**, and root `clippy.toml` (`allow-unwrap-in-tests = true`, `allow-expect-in-tests = true`, DashMap guards). Keep `*-proto`/`*-types` crates `#![forbid(unsafe_code)]` with zero IO and verify **transitive** edges in `xtask check-deps`.
- **In-crate organization:** thin `lib.rs` facade, `pub(crate)` by default, Rust 2018+ module files (`tests/common/mod.rs` is the sole `mod.rs` exception), newtypes/`TryFrom`, single config load in `apps/*/src/main.rs`, `tracing` (never `println!`) in libs. Put `build_router`/`ApiError` in `crates/*-api` and startup wiring in `apps/*`.
- **Async, persistence & security floors:** offload `rusqlite`, `argon2`, `portable-pty`, `tree-sitter`, `rhai`, or `wasmtime` to `spawn_blocking` or dedicated OS threads; never hold `Mutex`/`DashMap` guards across `.await`. Enable SQLite `WAL` + `foreign_keys = ON` + `busy_timeout`; parameterized SQL only. Pin `rustls >= 0.23.23` + `aws-lc-rs`, `ring >= 0.17.14`, `hickory-proto >= 0.26.2`, `hickory-resolver >= 0.26.2`, `secrecy`/`zeroize`, 256-bit AEAD, and `argon2`.
