---
name: rust-async-axum
version: 1.1.0
description: Tokio async runtime hygiene, Axum 0.8 + tower-http services, WebSockets/SSE, reqwest with rustls-tls, DashMap concurrency, graceful shutdown, Actix Web, Tonic gRPC, and utoipa/ts-rs contracts. Use when building Rust HTTP/WS/gRPC APIs, daemons, or async workers.
---

# Rust Async, Tokio & HTTP/RPC Frameworks (Axum / Actix / Tonic / Reqwest)

## Critical Rules (read first)

1. **Never block Tokio worker threads:** offload synchronous SQLite (`rusqlite`), `argon2` hashing, heavy compression, `tree-sitter`/`grep-searcher` scans, or `portable-pty` IO to `tokio::task::spawn_blocking` (or a dedicated OS thread with bounded `mpsc` channel).
2. **Never hold sync locks across `.await`:** `std::sync::Mutex`, `RwLock`, and `DashMap` `Ref`/`RefMut` guards MUST be dropped in a tight `{ ... }` block before any `.await` point (prevents deadlocks and shard starvation).
3. **Structured cancellation & graceful shutdown:** thread `tokio_util::sync::CancellationToken` (and `TaskTracker` for background workers) into `axum::serve(...).with_graceful_shutdown(...)` so daemons drain in-flight work, checkpoint SQLite WAL, and close sockets cleanly on `SIGINT`/`SIGTERM`.
4. **Hardened HTTP server defaults:** mount `tower_http::limit::RequestBodyLimitLayer`, `tower_http::timeout::TimeoutLayer`, `TraceLayer`, and explicit origin `CorsLayer` (never wildcard `*` with `allow_credentials(true)`).
5. **Hardened HTTP client (`reqwest`):** configure `default-features = false, features = ["rustls-tls", "json", "http2", "stream"]` with explicit connect/read/total timeouts, `redirect::Policy::limited(...)`, and connection pool idle limits. Never call `danger_accept_invalid_certs(true)`.

## Axum 0.8 Router Baseline

> **Axum 0.8 note:** path parameters use brace syntax `/{id}` and `{*rest}` (NOT legacy `/:id` or `/*rest`).

```rust
use axum::{extract::{Path, State}, routing::get, Json, Router};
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
        .route("/v1/items/{id}", get(get_item::<S>))
        .with_state(state)
        .layer(RequestBodyLimitLayer::new(1024 * 1024)) // 1 MiB default cap
        .layer(TimeoutLayer::new(Duration::from_secs(30)))
        .layer(TraceLayer::new_for_http())
}

async fn get_item<S>(State(_s): State<S>, Path(id): Path<String>) -> Json<serde_json::Value> {
    Json(serde_json::json!({ "id": id }))
}
```

## Streaming, Backpressure & Contracts

- Always use **bounded** channels (`tokio::sync::mpsc::channel(N)` or `broadcast::channel(N)`), never `unbounded_channel` for network-driven producers.
- For **SSE** (`axum::response::sse::Sse`) and **WebSockets** (`axum::extract::ws` / `tokio-tungstenite`), attach keepalive heartbeats, enforce max frame/message sizes, and exit cleanly when `CancellationToken::cancelled()` fires.
- For typed API contracts with web or Tauri v2 clients, generate OpenAPI via **`utoipa`** and TypeScript types via **`ts-rs`** directly from `crates/*-proto` DTOs and assert zero drift in CI.

## Actix Web & Tonic gRPC Guides

- **Tonic (gRPC):** set `max_decoding_message_size`, per-RPC timeouts/deadlines, and mTLS (`rustls` + `aws-lc-rs`); map domain `thiserror` errors to explicit `tonic::Status` codes without exposing internal SQL/OS details.
- **Actix Web:** share state via `web::Data<Arc<T>>`, cap payloads via `web::JsonConfig::default().limit(...)`, and offload blocking work via `web::block`.

## See Also

- `rust-workspace` — pure modular core and `xtask check-deps`
- `rust-systems-infra` — `tokio-vsock`/UDS IPC, `portable-pty`, `cap-std`, `rhai`, `wasmtime`, `rmcp`
- `rust-persistence` — non-blocking SQLite/SQLx access patterns
- `rust-security` — TLS/mTLS, SSRF checks, Egress proxy, and `check-rust-security.mjs`
