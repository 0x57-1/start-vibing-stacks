---
name: rust-ui-tui-tauri
version: 1.1.0
description: Native Rust UI infrastructure guides for Ratatui (crossterm async TUI, TEA state architecture, TTY panic restore) and Tauri v2 (src-tauri layout, typed IPC commands, cap-std FS sandboxing, least-privilege capabilities, strict CSP, ts-rs/specta contracts, Vitest mockIPC, shared Tokio state). Use when building Rust terminal UIs or Tauri v2 desktop apps.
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
    terminal::{LeaveAlternateScreen, disable_raw_mode},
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

- Enter raw mode (`enable_raw_mode()` + `execute!(io::stdout(), EnterAlternateScreen)`) **after** calling `install_tty_panic_hook()`.
- Drive input asynchronously with `crossterm::event::EventStream` + `tokio::select!` alongside backend state updates and a throttled tick (`16–50 ms`) — never call blocking `event::read()` inside Tokio tasks.
- Test rendering deterministically with `ratatui::backend::TestBackend` + `insta::assert_snapshot!`.

## Tauri v2 Desktop (`tauri` v2 + `ts-rs` / `tauri-specta`)

- **Canonical `src-tauri/` layout:** place the Tauri host in root `src-tauri/` (with frontend `package.json` at repo root) so `tauri` CLI, `node scripts/rust-dev.mjs run`, and `check-rust-security.mjs` discover it automatically. In a multi-crate workspace, include `"src-tauri"` in root `Cargo.toml` `members` (or keep root `Cargo.toml` focused on `crates/*` and list `"src-tauri"` explicitly as a member with `[lints] workspace = true`).
- **Typed commands & structured errors:** return `Result<OutputDto, ApiError>` where `ApiError` implements `serde::Serialize` and maps internal `thiserror` variants cleanly without leaking file paths, SQL, or stack traces.
- **Argument naming (`camelCase` ↔ `snake_case`):** Tauri v2 automatically converts JS `invoke('read_doc', { relPath })` `camelCase` keys to Rust `snake_case` parameter names (`rel_path: String`); keep JS calls `camelCase` unless annotated with `#[tauri::command(rename_all = "snake_case")]`.
- **Shared state & `cap-std` sandboxing:** register `Arc<AppHandleState>` (holding a pre-opened `cap_std::fs::Dir` root) via `.manage(...)`, access via `tauri::State<'_, Arc<AppHandleState>>`, and register handlers via `.invoke_handler(tauri::generate_handler![read_doc])`:

```rust
// Inside src-tauri/src/commands.rs (requires `cap-std` + `tauri` + `serde`)
// #[tauri::command]
// pub async fn read_doc(
//     state: tauri::State<'_, Arc<AppHandleState>>,
//     rel_path: String,
// ) -> Result<DocDto, ApiError> {
//     let root = Arc::clone(&state.docs_root); // cap_std::fs::Dir
//     tokio::task::spawn_blocking(move || {
//         let text = root.read_to_string(&rel_path).map_err(|_| ApiError::NotFound)?;
//         Ok(DocDto { path: rel_path, text })
//     })
//     .await
//     .map_err(|_| ApiError::Internal)?
// }
```

- **Type-safe frontend contracts & tests:** derive `#[derive(ts_rs::TS)]` + `#[ts(export)]` (or `specta::Type` with `tauri-specta`) on command DTOs so `cargo test` exports TypeScript bindings; test frontend IPC calls in Vitest using `mockIPC` from `@tauri-apps/api/mocks` and run `node scripts/rust-dev.mjs run` (`cargo tauri dev`) for full desktop verification.
- **Capabilities & Webview hardening (`src-tauri/tauri.conf.json` & `capabilities/default.json`):**
  - Keep `"withGlobalTauri": false` unless explicitly needed; import `@tauri-apps/api/core` via bundler.
  - Scope `fs`, `shell`, and `http` plugin permissions to exact paths/domains (prefer keeping FS/HTTP execution in Rust core via `cap-std` + `reqwest` rather than exposing raw plugins to the Webview).
  - Never disable CSP (`"csp": null`) in production builds.

## See Also

- `rust-workspace` — keeping UI crates in `apps/tui` or `apps/desktop/src-tauri` separated from `crates/*`
- `rust-async-axum` — Tokio channels, cancellation, and `utoipa`/`ts-rs`
- `rust-security` — `check-rust-security.mjs` Tauri config checks & secret hygiene
