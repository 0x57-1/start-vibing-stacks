---
name: rust-async-axum
version: 1.0.0
description: Tokio async runtime hygiene, Axum + tower-http services, WebSockets, tokio-vsock IPC, reqwest with rustls-tls, DashMap concurrency, graceful shutdown, and Tonic/Actix patterns. Use when building Rust HTTP/WS/gRPC APIs, daemons, or async workers.
---

# Rust Async, Tokio & Axum Services

## Critical Rules (read first)

1. **Never block Tokio worker threads:** offload synchronous SQLite (`rusqlite`), `argon2` hashing, heavy compression, `tree-sitter`/`grep-searcher` scans, or `portable-pty` IO to `tokio::task::spawn_blocking` (or a dedicated OS thread with bounded `mpsc` channel).
2. **Never hold sync locks across `.await`:** `std::sync::Mutex`, `RwLock`, and `DashMap` `Ref`/`RefMut` guards MUST be dropped in a tight `{ ... }` block before any `.await` point (prevents deadlocks and shard starvation).
3. **Structured cancellation & graceful shutdown:** thread `tokio_util::sync::CancellationToken` into background tasks and `axum::serve(...).with_graceful_shutdown(...)` so daemons flush WAL checkpoints and close sockets cleanly on `SIGINT`/`SIGTERM`.
4. **Hardened HTTP server defaults:** mount `tower_http::limit::RequestBodyLimitLayer`, `tower_http::timeout::TimeoutLayer`, `TraceLayer`, and explicit origin `CorsLayer` (never wildcard `*` with `allow_credentials(true)`).
5. **Hardened HTTP client (`reqwest`):** always configure `default-features = false, features = ["rustls-tls", "json", "http2"]` with explicit connect/request timeouts and `redirect::Policy::limited(...)`. Never call `danger_accept_invalid_certs(true)`.

## Axum Router Baseline

```rust
use axum::{routing::get, Router};
use std::time::Duration;
use tower_http::{
    limit::RequestBodyLimitLayer,
    timeout::TimeoutLayer,
    trace::TraceLayer,
};

pub fn build_router<S>(state: S) -> Router
where
    S: Clone + Send + Sync + 'static,
{
    Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .with_state(state)
        .layer(RequestBodyLimitLayer::new(1024 * 1024)) // 1 MiB default cap
        .layer(TimeoutLayer::new(Duration::from_secs(30)))
        .layer(TraceLayer::new_for_http())
}
```

## Backpressure & IPC

- Always use **bounded** channels (`tokio::sync::mpsc::channel(N)` or `broadcast::channel(N)`), never `unbounded_channel` for network-driven producers.
- For WebSockets (`axum::extract::ws` / `tokio-tungstenite`), enforce max frame/message sizes, heartbeat ping/pong timeouts, and split sink/stream cleanly with cancellation.
- For VM/sandbox IPC (`tokio-vsock` or Unix domain sockets), frame messages with length-prefixed `tokio_util::codec::LengthDelimitedCodec` and strict `max_frame_length`.
- For API schemas, prefer compile-time contract generation (`utoipa` for OpenAPI, `ts-rs` for TypeScript types) when serving a web or Tauri v2 frontend.

## Actix Web & Tonic Notes

- **Tonic (gRPC):** enforce `max_decoding_message_size`, deadlines, and mTLS (`rustls` + `aws-lc-rs`); map domain `thiserror` variants explicitly to `tonic::Status` without leaking internal stack/SQL strings.
- **Actix Web:** share immutable config via `web::Data<Arc<T>>`, configure `web::JsonConfig::default().limit(...)`, and offload blocking DB calls via `web::block`.

## See Also

- `rust-workspace` — crate layering and `xtask check-deps`
- `rust-persistence` — non-blocking SQLite/SQLx access patterns
- `rust-security` — TLS/mTLS, SSRF checks, `cap-std`, and `check-rust-security.mjs`
