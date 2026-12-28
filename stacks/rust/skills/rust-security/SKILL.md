---
name: rust-security
version: 1.2.1
description: Defensive Rust security — #![forbid(unsafe_code)], cargo-audit, cargo-deny (working deny.toml), cargo-vet/cargo-auditable, rustls >= 0.23.23 + aws-lc-rs TLS/mTLS, 256-bit AEAD Vault (chacha20poly1305/aes-gcm-siv/argon2/secrecy/zeroize/keyring), cap-std sandboxing, DNS/SSRF (hickory-proto >= 0.26.2), and Tauri v2 hardening. Use when auditing or implementing Rust auth, crypto, network egress, FS access, or sandboxes.
---

# Rust Native Security, Crypto, Supply-Chain & Sandbox Hardening

## Critical Rules (read first)

1. **Supply-chain gates from Commit 1:** maintain `deny.toml` at the workspace root and enforce `cargo deny check` (advisories, bans, licenses, sources), `cargo audit`, `node scripts/check-rust-security.mjs --strict`, and `npx start-vibing-stacks doctor` in CI. For high-assurance binaries, add `cargo-vet` (dependency audits) and `cargo-auditable` (embedded SBOM).
2. **Minimize and audit `unsafe`:** put `#![forbid(unsafe_code)]` on all protocol, parser, config, and HTTP handler crates, and enable `undocumented_unsafe_blocks = "deny"` in `[workspace.lints.clippy]`. Any unavoidable FFI `unsafe` MUST live in one leaf crate with an explicit `// SAFETY:` invariant comment.
3. **TLS / mTLS via `rustls >= 0.23.23` + `aws-lc-rs`:** never call `danger_accept_invalid_certs(true)` or `danger_accept_invalid_hostnames(true)`. Verify the resolved Cargo feature graph does not pull in `native-tls` or `openssl-sys` unintentionally. For device/client pairing & mTLS, combine `rustls` client certs with `p256` / `opaque-ke`.
4. **256-bit cryptography & secret hygiene:**
   - Symmetric AEAD: `chacha20poly1305` (or `XChaCha20Poly1305`) or `aes-gcm-siv` (256-bit keys; never reuse nonces); pin `ring >= 0.17.14` if any transitive crate pulls `ring`.
   - Password / Vault KDF: `argon2` (`Argon2id` ≥ 64 MiB memory, t ≥ 3) + CSPRNG (`rand_core::OsRng`).
   - Secret wrappers: prefer `secrecy::SecretString` / `SecretBox<T>` (automatic redacted `Debug` + `ZeroizeOnDrop`) or `zeroize::Zeroizing<Vec<u8>>`; bind interactive master keys to OS `keyring`; NEVER `#[derive(Debug)]` on secret structs or log secrets in `tracing` spans (add a unit test asserting formatted `Debug` output redacts secrets).
   - Constant-time MAC/token compare: `subtle::ConstantTimeEq` (`ct_eq`), never `==`.
5. **SSRF, DNS & capability-based FS:**
   - Pin **`hickory-proto >= 0.26.2`** and **`hickory-resolver >= 0.26.2`** whenever using Hickory DNS.
   - Prevent DNS rebinding/SSRF by resolving DNS once, rejecting private/loopback/link-local/metadata IPs on the resolved `SocketAddr`, and connecting directly to the validated IP (with explicit `redirect::Policy` re-checking every hop).
   - Use **`cap-std`** (`cap_std::fs::Dir`) for sandboxed file access; on **Tauri v2**, enforce least-privilege `src-tauri/capabilities/*.json` and strict CSP (no `'unsafe-eval'`, no `dangerousRemoteDomainIpcAccess`, no wildcard `shell:allow-execute`).

## Working `deny.toml` Baseline (Verified with `cargo-deny`)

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
  "CDLA-Permissive-2.0", # required by webpki-roots
  "CC0-1.0",             # required by rhai (tiny-keccak)
]

[bans]
multiple-versions = "warn"
wildcards = "deny"
allow-wildcard-paths = true # allows internal workspace path deps (with publish = false)
deny = [
  { crate = "openssl-sys", reason = "Prefer rustls + aws-lc-rs" },
  # If using sqlx-postgres, add `wrappers = ["sqlx-postgres"]` to the md-5 entry
  { crate = "md-5", reason = "Weak hash — use blake3 or sha2" },
  { crate = "sha-1", reason = "Weak hash — use blake3 or sha2" },
]

[sources]
unknown-registry = "deny"
unknown-git = "deny"
allow-registry = ["https://github.com/rust-lang/crates.io-index"]
```

## Optional: If Building an Egress / Proxy Gateway

- Default-deny outbound hostnames; enforce allowlists after DNS resolution.
- When running userspace tunnels or MITM inspection (`gotatun`, `smoltcp`, `hudsucker`), generate per-install ephemeral CA keys with `0600` permissions (never commit static CA keys), authenticate proxy callers, and strip `Authorization`/`Cookie` headers before writing audit logs.

## Forbidden Patterns (VETO in `security-auditor` & `check-rust-security.mjs`)

| Pattern | Why |
|---|---|
| `danger_accept_invalid_certs(true)` | Disables TLS certificate verification (CWE-295) |
| `format!` inside SQL queries (`rusqlite` / `sqlx`) | SQL injection (CWE-89) |
| `Command::new("sh"\|"bash")` + `-c` + interpolated input | OS command injection (CWE-78) — pass argv slice directly |
| `unsafe { ... }` without `// SAFETY:` invariant | Unaudited memory-safety boundary |
| `==` on HMACs / API keys / webhook signatures | Timing oracle (CWE-208) — use `subtle::ConstantTimeEq` |
| `hickory-proto < 0.26.2`, `rustls < 0.23.23`, `ring < 0.17.14` | Known CVE / security floor violation |
| Hardcoded keys/tokens or `#[derive(Debug)]` on secret structs | Secret disclosure (CWE-798 / CWE-532) |
| `dangerousRemoteDomainIpcAccess`, `'unsafe-eval'` CSP, or wildcard shell/fs Tauri capability | Webview IPC / XSS / RCE compromise |

## See Also

- `crypto-post-quantum` — hybrid PQC algorithms, crypto-agile envelopes, key rotation
- `security-baseline` — OWASP 2025/2026 & CWE baseline across all stacks
- `rust-systems-infra` — `cap-std`, `rhai`, `wasmtime`, `rmcp`, `portable-pty`, `tokio-vsock`
- `ai-llm-security` — OWASP LLM & Agentic Top 10 for agent/MCP/tool sandboxes
