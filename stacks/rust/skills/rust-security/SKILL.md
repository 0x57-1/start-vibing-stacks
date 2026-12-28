---
name: rust-security
version: 1.1.0
description: Defensive Rust security — #![forbid(unsafe_code)], cargo-audit, cargo-deny (deny.toml), rustls + aws-lc-rs TLS/mTLS (p256/opaque-ke), 256-bit AEAD Vault (chacha20poly1305/aes-gcm-siv/argon2/zeroize/keyring), cap-std sandboxing, Egress/DNS (hickory-proto >= 0.26.2, smoltcp/gotatun/hudsucker), and Tauri v2 hardening. Use when auditing or implementing Rust auth, crypto, network egress, FS access, or sandboxes.
---

# Rust Native Security, Vault Crypto, Egress & Supply-Chain Hardening

## Critical Rules (read first)

1. **Supply-chain gates from Commit 1:** maintain `deny.toml` at the workspace root and run `cargo audit` (RUSTSEC), `cargo deny check` (advisories, bans, licenses, sources), `node scripts/check-rust-security.mjs`, and `npx start-vibing-stacks doctor` on every PR.
2. **Minimize and isolate `unsafe`:** put `#![forbid(unsafe_code)]` on all protocol, parser, config, and HTTP handler crates. Any unavoidable FFI `unsafe` (e.g. `sqlite-vec` registration) MUST live in one leaf crate with an explicit `// SAFETY:` invariant comment.
3. **TLS / mTLS via `rustls` + `aws-lc-rs`:** never call `danger_accept_invalid_certs(true)` or `danger_accept_invalid_hostnames(true)`. Use `rustls >= 0.23.23` with `aws-lc-rs` (TLS 1.3 + hybrid PQC `X25519MLKEM768` where supported). For device/client pairing & mTLS, combine `rustls` client-cert verification with `p256` / `opaque-ke` PAKE so raw passwords never cross the wire.
4. **Vault & 256-bit cryptography hygiene:**
   - Symmetric AEAD: `chacha20poly1305` (or `XChaCha20Poly1305`) or `aes-gcm-siv` (256-bit keys, nonce-misuse resistant where needed, never reuse nonces with GCM/ChaCha).
   - Password / Vault KDF: `argon2` (`Argon2id` ≥ 64 MiB memory, t ≥ 3) + CSPRNG (`rand_core::OsRng`).
   - Secret memory & OS keystore: wrap keys/tokens in `zeroize::Zeroizing<Vec<u8>>` or `#[derive(Zeroize, ZeroizeOnDrop)]`, bind master keys to OS `keyring` when interactive, implement manual redacted `Debug` (NEVER `#[derive(Debug)]` on secret structs), and never emit secrets in `tracing` spans.
   - Constant-time MAC/token compare: `subtle::ConstantTimeEq` (`ct_eq`), never `==`.
5. **Egress, DNS & Sandbox boundaries:**
   - Pin **`hickory-proto >= 0.26.2`** / `hickory-resolver >= 0.26.2` for DNS parsing/resolution.
   - Block SSRF private/loopback/link-local/metadata CIDRs **after** DNS resolution (re-check resolved `SocketAddr`, not only hostname strings).
   - For userspace network/egress gateways (`gotatun` / `smoltcp` / `hudsucker`), default-deny outbound domains, generate per-install ephemeral CA keys with strict `0600` permissions (never commit static MITM CA private keys), and log metadata without leaking `Authorization` headers or cookies into `traffic.db`.
   - Use **`cap-std`** (`cap_std::fs::Dir`) for sandboxed file access; bound `wasmtime`, `rhai`, and `rmcp` as defined in `rust-systems-infra`.
   - On **Tauri v2**, enforce least-privilege `capabilities/*.json` and strict CSP (no `unsafe-inline`/`unsafe-eval` or `dangerousRemoteDomainIpcAccess`).

## Minimal `deny.toml` Baseline

```toml
[graph]
all-features = false

[advisories]
version = 2
yanked = "deny"
ignore = []

[licenses]
version = 2
allow = [
  "MIT",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "Unicode-3.0",
  "Zlib",
  "MPL-2.0",
]

[bans]
multiple-versions = "warn"
wildcards = "deny"
deny = [
  { crate = "openssl-sys", reason = "Prefer rustls + aws-lc-rs" },
  { crate = "md-5", reason = "Weak hash — use blake3 or sha2" },
  { crate = "sha-1", reason = "Weak hash — use blake3 or sha2" },
]

[sources]
unknown-registry = "deny"
unknown-git = "deny"
allow-registry = ["https://github.com/rust-lang/crates.io-index"]
```

## Forbidden Patterns (VETO in `security-auditor` & `check-rust-security.mjs`)

| Pattern | Why |
|---|---|
| `danger_accept_invalid_certs(true)` | Disables TLS certificate validation (CWE-295) |
| `format!` inside SQL queries (`rusqlite` / `sqlx`) | SQL injection (CWE-89) |
| `Command::new("sh"\|"bash")` + `-c` + interpolated input | OS command injection (CWE-78) — pass argv slice directly |
| `unsafe { ... }` without `// SAFETY:` invariant | Unaudited memory-safety boundary |
| `==` on HMACs / API keys / webhook signatures | Timing oracle (CWE-208) — use `subtle::ConstantTimeEq` |
| `hickory-proto < 0.26.2`, `rustls < 0.23.23`, `ring < 0.17.14` | Known CVE / security floor violation |
| Hardcoded keys/tokens or `#[derive(Debug)]` on secret structs | Secret disclosure (CWE-798 / CWE-532) |
| `dangerousRemoteDomainIpcAccess` or `unsafe-eval` CSP in Tauri | Webview IPC / XSS compromise |

## See Also

- `crypto-post-quantum` — hybrid PQC algorithms, crypto-agile envelopes, key rotation
- `security-baseline` — OWASP 2025/2026 & CWE baseline across all stacks
- `rust-systems-infra` — `cap-std`, `rhai`, `wasmtime`, `rmcp`, `portable-pty`, `tokio-vsock`
- `ai-llm-security` — OWASP LLM & Agentic Top 10 for agent/MCP/tool sandboxes
