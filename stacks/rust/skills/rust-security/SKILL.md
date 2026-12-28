---
name: rust-security
version: 1.0.0
description: Defensive Rust security — #![forbid(unsafe_code)], cargo-audit, cargo-deny (deny.toml), rustls + aws-lc-rs TLS/mTLS, 256-bit AEAD (chacha20poly1305/aes-gcm-siv), Argon2id, zeroize, cap-std sandboxing, hickory-proto >= 0.26.2, and wasmtime/rmcp/rhai boundaries. Use when auditing or implementing Rust auth, crypto, network egress, FS access, or sandboxes.
---

# Rust Native Security & Supply-Chain Hardening

## Critical Rules (read first)

1. **Supply-chain gates from Commit 1:** maintain `deny.toml` at the workspace root and run `cargo audit` (RUSTSEC), `cargo deny check` (advisories, bans, licenses, sources), and `node scripts/check-rust-security.mjs` on every PR.
2. **Minimize and isolate `unsafe`:** put `#![forbid(unsafe_code)]` on all protocol, parser, config, and HTTP handler crates. Any unavoidable FFI `unsafe` (e.g. `sqlite-vec` registration) MUST live in one leaf crate with an explicit `// SAFETY:` invariant comment.
3. **TLS / mTLS via `rustls` + `aws-lc-rs`:** never use `danger_accept_invalid_certs(true)` or `danger_accept_invalid_hostnames(true)`. Prefer `rustls` with `aws-lc-rs` crypto provider (enables TLS 1.3 + hybrid PQC `X25519MLKEM768` where supported).
4. **Modern 256-bit cryptography & secret hygiene:**
   - Symmetric AEAD: `chacha20poly1305` (or `XChaCha20Poly1305`) or `aes-gcm-siv` (256-bit keys, never reuse nonces).
   - Password / Vault KDF: `argon2` (`Argon2id` ≥ 64 MiB memory, t ≥ 3) + CSPRNG (`rand_core::OsRng`).
   - Memory zeroing: wrap keys/tokens/passwords in `zeroize::Zeroizing<Vec<u8>>` or `#[derive(Zeroize, ZeroizeOnDrop)]`, redact in `Debug` impls, and never log secrets in `tracing` fields.
   - Constant-time MAC/token compare: `subtle::ConstantTimeEq` (`ct_eq`), never `==`.
5. **Capability-based FS & Egress / DNS hardening:**
   - Use **`cap-std`** (`cap_std::fs::Dir`) for workspace/sandbox file access so path traversal (`../`, symlink escapes) is blocked at the OS descriptor level.
   - Pin **`hickory-proto >= 0.26.2`** / `hickory-resolver >= 0.26.2` for DNS/egress components.
   - Block SSRF private/loopback/link-local CIDRs after DNS resolution before opening outbound connections (except explicit loopback services).
   - Bound embedded runtimes: fuel + memory + epoch interruption on `wasmtime`; operation/depth/string limits on `rhai`; strict tool/schema allowlists on `rmcp` / MCP connectors.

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
| `hickory-proto < 0.26.2` or unmaintained TLS/crypto crates | Known CVE / supply-chain exposure |
| Hardcoded keys/tokens or `#[derive(Debug)]` on secret structs | Secret disclosure (CWE-798 / CWE-532) |

## See Also

- `crypto-post-quantum` — hybrid PQC algorithms, crypto-agile envelopes, key rotation
- `security-baseline` — OWASP 2025/2026 & CWE baseline across all stacks
- `ai-llm-security` — OWASP LLM & Agentic Top 10 for agent/MCP/tool sandboxes
