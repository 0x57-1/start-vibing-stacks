---
name: rust-native
version: 1.2.0
description: Always-on Rust backend and systems workflow — pure modular Cargo Workspace (frameworks only at infra edges), lint inheritance + clippy.toml, xtask transitive graph checks, Tokio/Axum/Tauri/Ratatui, SQLite/SQLx, rustls/PQC security, and CI gates.
---

# Rust Native Backend & Systems Workflow

- **Pure modular Rust core:** keep domain orchestration, canonical state/transcripts, and tool dispatch in plain Rust crates (`tokio` + `reqwest` + `serde` + traits for deterministic replay). Use frameworks **only** at infrastructure edges (`tokio`, `axum` 0.8, `actix-web`, `tonic`, `tauri` v2, `ratatui`) and focused SDKs (`rmcp`, `rusqlite`, `reqwest`, `cap-std`, `portable-pty`, `rhai`, `wasmtime`) — avoid opaque third-party agent frameworks.
- **Workspace & lint inheritance:** use `resolver = "3"`, `members = ["crates/*", "apps/*", "xtask"]`, `[workspace.dependencies]` (including sibling crates), `[workspace.lints]` + **`[lints] workspace = true` in every member crate**, and root `clippy.toml` (`allow-unwrap-in-tests = true`, `allow-expect-in-tests = true`). Keep `*-proto` crates `#![forbid(unsafe_code)]` with zero IO and verify **transitive** edges in `xtask check-deps`.
- **In-crate organization:** keep `lib.rs` as a thin facade, default visibility to `pub(crate)`, use Rust 2018+ module files (avoid `mod.rs` and `utils.rs` junk drawers), model invariants with newtypes/`TryFrom`, load config once in `apps/*/src/main.rs`, and use `tracing` (never `println!`) in libs. See `rust-code-organization`.
- **Async & persistence rules:** never block Tokio workers — offload `rusqlite`, `argon2`, `portable-pty`, `tree-sitter`, `rhai`, or `wasmtime` to `spawn_blocking` or dedicated OS threads; never hold `Mutex`/`DashMap` guards across `.await`. Enable SQLite `WAL` + `foreign_keys = ON` + `busy_timeout`; parameterized SQL only.
- **Preflight & gates (mandatory before commit/push):** run `node scripts/rust-dev.mjs doctor` on a fresh machine (checks `rustc`, `cargo`, `cc`/`clang`/`cl`, `rustfmt`, `clippy`, `cargo-audit`, `cargo-deny`, `nextest`, `machete`, `llvm-cov`, `tauri-cli`) and `node scripts/rust-dev.mjs gate` (`check-rust-security.mjs`, `fmt-check`, `clippy -D warnings`, `test` + doctests, `xtask check-deps`, `audit`/`deny`). Pin `rustls >= 0.23.23` + `aws-lc-rs`, `ring >= 0.17.14`, `hickory-proto >= 0.26.2`, `secrecy`/`zeroize`, 256-bit AEAD, and `argon2`.
