---
name: rust-native
version: 1.0.0
description: Always-on Rust backend and systems workflow — Cargo Workspace, xtask graph checks, Tokio/Axum async hygiene, SQLite/SQLx persistence, rustls/PQC security, and CI gates.
---

# Rust Native Backend & Systems Workflow

- **Environment preflight first:** run `node scripts/rust-dev.mjs doctor` on a fresh machine to verify `rustc`/`cargo` (stable), `cc`/`clang` (required for `rusqlite` `bundled` and `sqlite-vec`), `rustfmt`, `clippy`, `cargo-audit`, `cargo-deny`, and `cargo-nextest`.
- **Cargo Workspace discipline:** organize multi-crate repos as `members = ["crates/*", "apps/*", "xtask"]` with centralized `[workspace.dependencies]` and `[workspace.lints]`. Keep protocol/domain crates pure (`#![forbid(unsafe_code)]`, zero IO, zero async runtime deps) and enforce crate dependency boundaries via `xtask check-deps` (`cargo_metadata`).
- **Async & persistence rules:** never block Tokio worker threads — offload `rusqlite`, `argon2`, compression, or PTY work to `tokio::task::spawn_blocking` or a dedicated DB thread; never hold `std::sync::Mutex` or `DashMap` shard guards across `.await`. Enable SQLite `WAL` + `PRAGMA foreign_keys = ON` + `busy_timeout`; use parameterized SQL only (`rusqlite` `params![]` or `sqlx::query` bindings — never `format!` SQL).
- **Security & quality gates (mandatory before commit/push):** run `node scripts/check-rust-security.mjs`, `node scripts/rust-dev.mjs fmt-check`, `node scripts/rust-dev.mjs lint` (`clippy --workspace --all-targets -- -D warnings`), `node scripts/rust-dev.mjs test`, `xtask check-deps` (when present), and `cargo audit` + `cargo deny check` (`deny.toml`). Use `rustls` + `aws-lc-rs` (never `danger_accept_invalid_certs`), 256-bit AEAD (`chacha20poly1305` / `aes-gcm-siv`) + `argon2` + `zeroize`, `cap-std` for sandboxed FS, and `hickory-proto >= 0.26.2`.
