---
name: rust-ui-tui-tauri
version: 1.0.1
description: Native Rust UI infrastructure guides for Ratatui (crossterm async TUI, TEA state architecture, TTY panic restore) and Tauri v2 (typed IPC commands, least-privilege capabilities, strict CSP, ts-rs/specta contracts, shared Tokio state). Use when building Rust terminal UIs or Tauri v2 desktop apps.
---

# Rust UI Infrastructure (`ratatui` TUI & `tauri` v2 Desktop)

## Critical Rules (read first)

1. **Keep UI thin — zero business logic in widgets/commands:** both `ratatui` views and `#[tauri::command]` handlers are thin adapters calling pure `crates/*` services over typed messages/DTOs.
2. **Always restore the terminal on panic (`ratatui`):** install a panic hook before entering raw mode (`disable_raw_mode()` + `LeaveAlternateScreen`) so crashes never corrupt the user's shell.
3. **Never block the render or IPC thread:** run network, SQLite, and subprocess IO on Tokio tasks communicating via bounded `mpsc`/`watch` channels (`ratatui`) or `async fn` commands (`tauri` v2).
4. **Least-privilege Tauri v2 capabilities & strict CSP:** declare narrow permissions in `src-tauri/capabilities/*.json`, keep a strict CSP in `tauri.conf.json` (no `unsafe-inline`/`unsafe-eval`), never enable `dangerousRemoteDomainIpcAccess`, and never send raw vault keys/secrets to the Webview.

## Ratatui (`ratatui` + `crossterm`) Architecture

Use a deterministic **TEA (The Elm Architecture)** loop: `AppState` + `Action`/`Event` enum + pure `update(&mut state, event)` + pure `render(frame, &state)`.

```rust
use crossterm::{
    execute,
    terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen},
};
use std::io;

pub fn install_tty_panic_hook() {
    let original = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let _ = disable_raw_mode();
        let _ = execute!(io::stdout(), LeaveAlternateScreen);
        original(info);
    }));
}
```

- Drive input asynchronously with `crossterm::event::EventStream` + `tokio::select!` alongside backend state updates and a throttled tick (`16–50 ms`) — never call blocking `event::read()` inside Tokio tasks.
- Test rendering deterministically with `ratatui::backend::TestBackend` + `insta::assert_snapshot!`.

## Tauri v2 Desktop (`tauri` v2 + `ts-rs` / `tauri-specta`)

- **Typed commands & structured errors:** return `Result<OutputDto, ApiError>` where `ApiError` implements `serde::Serialize` and maps internal `thiserror` variants cleanly without leaking file paths, SQL, or stack traces.
- **Shared state:** register `Arc<AppHandleState>` via `.manage(...)` and access via `tauri::State<'_, Arc<AppHandleState>>` (or register `AppHandleState` directly and access via `tauri::State<'_, AppHandleState>`) — use `tokio::sync::RwLock`/`Mutex` (or lock-free channels) inside `async fn` commands.
- **Type-safe frontend contracts:** derive `#[derive(ts_rs::TS)]` (or `specta::Type` with `tauri-specta`) on command DTOs and events so TypeScript bindings stay in lockstep with `crates/*-proto` in CI.
- **Capabilities & Webview hardening (`src-tauri/tauri.conf.json` & `capabilities/default.json`):**
  - Keep `"withGlobalTauri": false` unless explicitly needed; import `@tauri-apps/api/core` via bundler.
  - Scope `fs`, `shell`, and `http` plugin permissions to exact paths/domains (prefer keeping FS/HTTP execution in Rust core via `cap-std` + `reqwest` rather than exposing raw plugins to the Webview).
  - Never disable CSP (`"csp": null`) in production builds.

## See Also

- `rust-workspace` — keeping UI crates in `apps/tui` or `apps/desktop/src-tauri` separated from `crates/*`
- `rust-async-axum` — Tokio channels, cancellation, and `utoipa`/`ts-rs`
- `rust-security` — `check-rust-security.mjs` Tauri config checks & secret hygiene
