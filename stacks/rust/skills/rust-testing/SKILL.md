---
name: rust-testing
version: 1.1.1
description: Rust testing strategy — cargo test, cargo nextest + doctests, snapshot tests (insta), property-based testing (proptest), parameterized tests (rstest), deterministic Tokio tests, Axum oneshot HTTP tests, isolated SQLite fixtures, and xtask graph tests. Use when writing or debugging Rust tests.
---

# Rust Testing (`cargo test` / `nextest` / `insta` / `proptest`)

## Critical Rules (read first)

1. **Zero shared mutable global state:** every test creates its own `tempfile::TempDir` / isolated SQLite file (or `:memory:` with migrations applied) and unique ports (`127.0.0.1:0`) so parallel `cargo test` / `cargo nextest run` never flake.
2. **Always include doctests alongside `nextest`:** `cargo nextest run` skips doctests by design — always pair it with `cargo test --doc` (`node scripts/rust-dev.mjs test` runs both automatically).
3. **Deterministic async & replay tests:** use `#[tokio::test(start_paused = true)]` when testing timeouts, retries, or backoff so tests finish in milliseconds without real sleeps; inject transport/clock traits to replay recorded transcripts offline.
4. **In-process HTTP tests first:** test Axum routers with `tower::ServiceExt::oneshot(Request::builder()...)` instead of binding ports when possible; reserve full TCP socket tests for WebSocket/TLS/vsock integration tests.
5. **Snapshot & property testing for parsers/protocols:** use **`insta`** (`assert_json_snapshot!`) for wire schemas, CLI/Ratatui `TestBackend` output, and SQL plans; use **`proptest`** for round-trip serialization, framing, and security invariant fuzzing (path traversal, canonicalization, auth boundaries); use **`rstest`** for clean parameterized tables.
6. **No tautological tests (`M-TAUTOLOGICAL-TESTS`):** test real domain behavior, error transitions, and secret redaction (e.g. `assert!(!format!("{secret:?}").contains("raw-key"))`), not mock echo chambers.

## Complete Axum `oneshot` Integration Test

```rust
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use tower::ServiceExt; // for `oneshot`

#[tokio::test]
async fn healthz_returns_ok() {
    let app = my_api::build_router(my_api::AppState {
        service_name: std::sync::Arc::from("test"),
    });
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/healthz")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
}
```

## Recommended Test Layout & Commands

- **Unit tests:** inline `#[cfg(test)] mod tests` inside `crates/*/src/*.rs` for private invariants (`clippy.toml` enables `allow-unwrap-in-tests` + `allow-expect-in-tests`).
- **Integration tests:** `crates/*/tests/*.rs` and `apps/*/tests/*.rs` testing the public crate API, real SQLite migrations, and end-to-end vertical slices.
- **Snapshots:** commit reviewed `*.snap` files under `snapshots/`; never commit `.snap.new` files (`cargo insta test --check` in CI).

```bash
node scripts/rust-dev.mjs test          # Runs nextest + doctests (or cargo test)
node scripts/rust-dev.mjs gate          # Full local CI gate (security + fmt + clippy + test + xtask + audit)
node scripts/rust-dev.mjs coverage      # Line coverage via cargo-llvm-cov
cargo test -p my-store -- --nocapture   # Targeted crate filter
```

## See Also

- `test-coverage` — universal isolation, naming, and no-skip rules
- `rust-workspace` — `clippy.toml` test lints and `xtask check-deps`
- `rust-persistence` — testing SQLite WAL + `sqlite-vec` migrations cleanly
