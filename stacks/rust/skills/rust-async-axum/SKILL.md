---
name: rust-async-axum
version: 1.3.0
description: Tokio async runtime hygiene, Axum 0.8 + tower-http 0.7 services (AppState, typed DTOs, ApiError, From<DomainError>, graceful shutdown), WebSockets/SSE, reqwest 0.13 (rustls), DashMap concurrency, Actix Web, Tonic gRPC, and utoipa/ts-rs contracts. Use when building Rust HTTP/WS/gRPC APIs, daemons, or async workers.
---

# Rust Async, Tokio & HTTP/RPC Frameworks (Axum / Actix / Tonic / Reqwest)

## Critical Rules (read first)

1. **Never block Tokio worker threads:** offload synchronous SQLite (`rusqlite`), `argon2` hashing, heavy compression, `tree-sitter`/`grep-searcher` scans, or `portable-pty` IO to `tokio::task::spawn_blocking` (or a dedicated OS thread with bounded `mpsc` channel).
2. **Never hold sync locks across `.await`:** `std::sync::Mutex`, `RwLock`, and `DashMap` `Ref`/`RefMut` guards MUST be dropped in a tight `{ ... }` block before any `.await` point (enforce via `clippy.toml` `await-holding-invalid-types` + `await_holding_lock = "deny"`).
3. **Structured cancellation & graceful shutdown:** thread `tokio_util::sync::CancellationToken` (and `TaskTracker` for background workers) into `axum::serve(...).with_graceful_shutdown(...)` so daemons drain in-flight work, checkpoint SQLite WAL, and close sockets cleanly on `SIGINT`/`SIGTERM`.
4. **Hardened HTTP server defaults:** mount `RequestBodyLimitLayer`, `TimeoutLayer::with_status_code(StatusCode::REQUEST_TIMEOUT, ...)` (`tower-http 0.7+` — avoid deprecated `TimeoutLayer::new`), `TraceLayer`, and explicit origin `CorsLayer` (never wildcard `*` with `allow_credentials(true)`).
5. **Hardened HTTP client (`reqwest`):** use `default-features = false` with pure-Rust TLS — `features = ["rustls", "json", "http2", "stream"]` on `reqwest 0.13+` (`rustls-tls` on `0.12`). Always configure connect/request timeouts and `redirect::Policy::limited(...)`. Never call `danger_accept_invalid_certs(true)`.

## Axum 0.8 Router, Typed Error & Graceful Shutdown Baseline

> **Axum 0.8 & `tower-http` note:** path parameters use brace syntax `/{id}` and `{*rest}` (NOT legacy `/:id` or `/*rest`). Enable exact `tower-http` features in `Cargo.toml`: `tower-http = { version = "0.6", features = ["limit", "timeout", "trace"] }` (add `"cors"` only when needed). Place `build_router` and `ApiError` in `crates/*-api` so integration tests can call `oneshot` directly, and implement `From<DomainError> for ApiError` to redact internal causes (`Conflict` → 409, `Internal` → 500).

```rust
use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Serialize;
use std::{sync::Arc, time::Duration};
use tokio_util::sync::CancellationToken;
use tower_http::{limit::RequestBodyLimitLayer, timeout::TimeoutLayer, trace::TraceLayer};

#[derive(Clone)]
pub struct AppState {
    pub service_name: Arc<str>,
}

#[derive(Debug, Serialize)]
pub struct ItemResponse {
    pub id: String,
    pub service: String,
}

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("item not found")]
    NotFound,
    #[error("invalid id")]
    BadRequest,
    #[error("resource conflict")]
    Conflict,
    #[error("internal server error")]
    Internal,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = match self {
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::BadRequest => StatusCode::BAD_REQUEST,
            Self::Conflict => StatusCode::CONFLICT,
            Self::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (
            status,
            Json(serde_json::json!({ "error": self.to_string() })),
        )
            .into_response()
    }
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/healthz", get(|| async { StatusCode::OK }))
        .route("/v1/items/{id}", get(get_item))
        .with_state(state)
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            Duration::from_secs(30),
        ))
        .layer(TraceLayer::new_for_http())
}

async fn get_item(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<ItemResponse>, ApiError> {
    if id.is_empty() {
        return Err(ApiError::BadRequest);
    }
    Ok(Json(ItemResponse {
        id,
        service: state.service_name.to_string(),
    }))
}

pub async fn serve(
    listener: tokio::net::TcpListener,
    app: Router,
    shutdown: CancellationToken,
) -> std::io::Result<()> {
    axum::serve(listener, app)
        .with_graceful_shutdown(async move { shutdown.cancelled().await })
        .await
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

- `rust-workspace` — workspace manifest, `clippy.toml`, and `xtask check-deps`
- `rust-code-organization` — DTO/domain separation and error layering
- `rust-systems-infra` — `tokio-vsock`/UDS IPC, `portable-pty`, `cap-std`, `rhai`, `wasmtime`, `rmcp`
- `rust-persistence` — non-blocking SQLite/SQLx access patterns
- `rust-security` — TLS/mTLS, SSRF checks, and `check-rust-security.mjs`
