---
name: rust-testing
version: 1.0.0
description: Rust testing strategy — cargo test, cargo nextest, snapshot tests (insta), property-based testing (proptest), deterministic Tokio tests, Axum oneshot HTTP tests, isolated SQLite fixtures, and xtask graph tests. Use when writing or debugging Rust tests.
---

# Rust Testing (`cargo test` / `nextest` / `insta` / `proptest`)

## Critical Rules (read first)

1. **Zero shared mutable global state:** every test creates its own `tempfile::TempDir` / isolated SQLite file (or `:memory:` with migrations applied) and unique ports (`127.0.0.1:0`) so parallel `cargo test` / `cargo nextest run` never flake.
2. **Deterministic async tests:** use `#[tokio::test]` (add `start_paused = true` when testing timeouts, retries, or backoff so tests finish in milliseconds without real sleeps).
3. **In-process HTTP tests first:** test Axum routers with `tower::ServiceExt::oneshot(Request::builder()...)` instead of binding ports when possible; reserve full TCP socket tests for WebSocket/TLS/vsock integration tests.
4. **Snapshot & property testing for parsers/protocols:** use **`insta`** (`assert_json_snapshot!` / `assert_yaml_snapshot!`) for wire schemas, CLI output, and SQL plans; use **`proptest`** for round-trip serialization, framing, and security invariant fuzzing (path traversal, canonicalization, auth boundaries).
5. **Test architectural invariants:** keep `xtask check-deps` in the test/CI gate so forbidden crate edges fail the build immediately.

## Recommended Test Layout

- **Unit tests:** inline `#[cfg(test)] mod tests` inside `crates/*/src/*.rs` for private invariants and fast pure logic.
- **Integration tests:** `crates/*/tests/*.rs` and `apps/*/tests/*.rs` testing the public crate API, real SQLite migrations (`migrations/{state,memory,traffic}/*.sql`), and end-to-end vertical slices.
- **Snapshots:** commit reviewed `*.snap` files under `snapshots/`; never commit `.snap.new` files (`cargo insta test --check` in CI).

## Commands

```bash
# Fast unified runner (prefers cargo-nextest when installed)
node scripts/rust-dev.mjs test

# Full local CI gate (security check + fmt + clippy -D warnings + test + xtask + audit)
node scripts/rust-dev.mjs gate

# Targeted crate / test filter
cargo test -p agent-store -- --nocapture

# Snapshot review
cargo insta review
```

## See Also

- `test-coverage` — universal isolation, naming, and no-skip rules
- `rust-workspace` — `xtask check-deps` architectural verification
- `rust-persistence` — testing SQLite WAL + `sqlite-vec` migrations cleanly
