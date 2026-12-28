---
name: rust-native
version: 1.1.0
description: Always-on Rust backend and systems workflow — pure modular Cargo Workspace (no opaque agent frameworks), xtask graph checks, Tokio/Axum/Tauri/Ratatui infra boundaries, SQLite/SQLx persistence, rustls/PQC security, and CI gates.
---

# Rust Native Backend & Systems Workflow

- **Pure modular Rust core:** keep domain orchestration, canonical state/transcripts, and tool dispatch in plain Rust crates (`tokio` + `reqwest` + `serde` + traits for deterministic replay). Use frameworks **only** at infrastructure edges (`tokio`, `axum`, `actix-web`, `tonic`, `tauri` v2, `ratatui`) and focused SDKs (`rmcp`, `rusqlite`, `reqwest`, `cap-std`, `portable-pty`, `rhai`, `wasmtime`) — avoid opaque third-party agent frameworks.
- **Environment preflight first:** run `node scripts/rust-dev.mjs doctor` on a fresh machine to verify `rustc`/`cargo` (stable), `cc`/`clang` (required for `rusqlite` `bundled` and `sqlite-vec`), `rustfmt`, `clippy`, `cargo-audit`, `cargo-deny`, and `cargo-nextest`.
- **Cargo Workspace discipline:** organize multi-crate repos as `members = ["crates/*", "apps/*", "xtask"]` with centralized `[workspace.dependencies]` and `[workspace.lints]`. Keep protocol/domain crates pure (`#![forbid(unsafe_code)]`, zero IO, zero async runtime deps) and enforce crate dependency boundaries via `xtask check-deps` (`cargo_metadata`).
- **Async & persistence rules:** never block Tokio worker threads — offload `rusqlite`, `argon2`, `portable-pty`, `tree-sitter`, `rhai`, or `wasmtime` to `tokio::task::spawn_blocking` or dedicated OS threads; never hold `std::sync::Mutex` or `DashMap` shard guards across `.await`. Enable SQLite `WAL` + `PRAGMA foreign_keys = ON` + `busy_timeout`; use parameterized SQL only (`rusqlite` `params![]` or `sqlx::query` bindings — never `format!` SQL).
- **Security & quality gates (mandatory before commit/push):** run `node scripts/rust-dev.mjs gate` (`check-rust-security.mjs`, `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test`/`nextest`, `xtask check-deps`, `cargo audit`, `cargo deny check`). Use `rustls >= 0.23.23` + `aws-lc-rs`, 256-bit AEAD (`chacha20poly1305` / `aes-gcm-siv`) + `argon2` + `zeroize`, `cap-std`, and `hickory-proto >= 0.26.2`.
