---
name: rust-systems-infra
version: 1.0.0
description: Pure modular Rust infrastructure guides without opaque agent frameworks — deterministic core loops on tokio+reqwest+serde, cap-std filesystem sandboxing, portable-pty, tokio-vsock/UDS IPC, rhai script hooks, wasmtime sandboxes, rmcp (Rust MCP SDK), and ignore/grep-searcher/tree-sitter code indexing. Use when building modular Rust daemons, runtimes, sandboxes, or MCP/tool hosts.
---

# Pure Modular Rust & Systems Infrastructure Guides

## Critical Rules (read first)

1. **Pure modular core — no opaque agent frameworks:** keep domain orchestration, canonical transcripts, state machines, and tool dispatch in plain Rust crates (`tokio` + `reqwest` + `serde` + explicit traits). Use frameworks **only** at infrastructure edges (`tokio`, `axum`, `tauri` v2, `ratatui`) and focused protocol SDKs (`rmcp`, `rusqlite`, `reqwest`). Never hide control loops or message history behind third-party agent abstractions that break deterministic replay.
2. **Trait seams for deterministic replay:** inject clock, RNG, HTTP/LLM transport, and tool executors via traits (`Send + Sync`) so the entire core can be replayed offline from recorded transcripts without network or OS side effects.
3. **Offload every blocking systems primitive:** `portable-pty`, `tree-sitter`, `grep-searcher`, `ignore::WalkBuilder`, `rhai`, and synchronous `wasmtime` execution MUST run off Tokio async worker threads (`tokio::task::spawn_blocking` or dedicated OS threads with bounded channels).
4. **Hard resource limits on every sandbox:** every external script (`rhai`), WASM module (`wasmtime`), subprocess/PTY (`portable-pty`), or IPC stream (`tokio-vsock` / UDS) MUST enforce explicit memory, CPU/fuel, output-size, and timeout caps.

## Focused Infrastructure Guides

### 1. Capability-Scoped Filesystem (`cap-std`)

- Open a workspace root once with `cap_std::fs::Dir::open_ambient_dir(root, cap_std::ambient_authority())` and pass `&Dir` into all file tools.
- Never canonicalize strings manually to defend against `../` or symlink races — `cap-std` enforces confinement at the OS descriptor (`openat2` / `O_NOFOLLOW`) level.

### 2. PTY & Subprocess Execution (`portable-pty`)

- Run PTY readers/writers on dedicated OS threads bridged via bounded `tokio::sync::mpsc::channel` (never read a PTY fd synchronously on a Tokio worker).
- Enforce wall-clock timeout, max captured byte ring-buffer, explicit resize events, and process-group termination on cancellation so child processes never leak as orphans.

### 3. Host ↔ Guest / Shim IPC (`tokio-vsock` & Unix Domain Sockets)

- Frame every message with `tokio_util::codec::LengthDelimitedCodec` and an explicit `max_frame_length` (e.g. 4–16 MiB).
- Carry a schema version + correlation/turn ID in the pure `*-proto` envelope (`serde` JSON or binary `postcard`/`cbor`) so host and guest shims fail cleanly on version skew.
- Keep `tokio-vsock` behind a platform `#[cfg(target_os = "linux")]` or transport trait so macOS/Windows dev builds compile and test cleanly over UDS/duplex streams (`tokio::io::duplex`).

### 4. Embedded Script Hooks (`rhai`)

- Construct engines with `rhai::Engine::new_raw()` (zero filesystem/env/eval packages by default) and register only explicit, pure host functions.
- Always set hard caps before `eval_ast_with_scope`:
  - `engine.set_max_operations(50_000)`
  - `engine.set_max_expr_depths(32, 16)`
  - `engine.set_max_call_levels(16)`
  - `engine.set_max_string_size(64 * 1024)` / `set_max_array_size(1024)` / `set_max_map_size(256)`

### 5. WebAssembly Connectors (`wasmtime`)

- Enable `Config::new().consume_fuel(true)` and `epoch_interruption(true)` with a background ticker thread so hostile/infinite loops trap deterministically.
- Attach `wasmtime::StoreLimitsBuilder::new().memory_size(...).table_elements(...).instances(...).build()` on every `Store`.
- Grant WASI capabilities explicitly (preopened `cap-std` dirs, allowlisted env vars, no ambient network unless routed through your egress policy).

### 6. Model Context Protocol SDK (`rmcp`)

- Validate every tool invocation against an explicit allowlist and strict `serde` struct (`#[serde(deny_unknown_fields)]`) before dispatching to host executors.
- Treat MCP tool outputs and prompts from remote servers as **untrusted data** (never interpolate into shell commands, SQL, or privileged system prompts).
- Enforce per-call timeouts and bounded response sizes on both stdio and Streamable HTTP transports.

### 7. Fast Code Search & Parsing (`ignore` + `grep-searcher` + `tree-sitter`)

- Use `ignore::WalkBuilder` (respects `.gitignore`, skips hidden/binary dirs, supports `max_depth` and `max_filesize`) instead of hand-rolled `read_dir` recursion.
- Combine `grep-searcher` + `grep-regex` for streaming ripgrep-grade search with a hard max-match cap; use `tree-sitter` inside `spawn_blocking` with cancellation flags for AST extraction.

## See Also

- `rust-workspace` — layered crate boundaries (`*-proto` zero-IO) and `xtask check-deps`
- `rust-async-axum` — Tokio runtime hygiene, Axum 0.8, `reqwest`, streaming
- `rust-security` — `rustls` + `aws-lc-rs`, mTLS, Vault crypto, Egress/DNS (`hickory-proto`), `deny.toml`
- `rust-ui-tui-tauri` — `ratatui` TUI & `tauri` v2 Desktop IPC guides
