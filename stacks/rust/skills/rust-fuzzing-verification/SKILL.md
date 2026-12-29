---
name: rust-fuzzing-verification
version: 1.0.0
description: >
  Rust security verification, fuzzing, and soundness auditing — cargo-fuzz with
  Arbitrary harnesses, Miri (cargo +nightly miri test) for UB detection,
  ASan/TSan sanitizers, leaf-crate unsafe and Edition 2024 unsafe extern "C"
  FFI checklists, compiler-level zeroize/constant-time awareness, and
  parity-first porting. Use when fuzzing parsers, auditing unsafe/FFI code, or
  hardening crypto and protocol crates.
---

# Rust Fuzzing, Miri & Soundness Verification

## Critical Rules (Top — Post-Compact Safe)

1. **Zero `unsafe` in protocol / domain crates:** keep `#![forbid(unsafe_code)]` on `*-proto` and core business crates (`rust-code-organization`); isolate any unavoidable FFI or SIMD `unsafe` in a dedicated leaf crate with a narrow safe API and a `// SAFETY:` comment on **every** `unsafe` block proving all preconditions.
2. **Fuzz every parser, decoder, and untrusted-input boundary:** unit tests miss malformed lengths, integer overflows, UTF-8 edge cases, and panic paths — add `cargo-fuzz` + `arbitrary::Arbitrary` harnesses for every network/file/IPC parser.
3. **Run Miri on every crate containing `unsafe` or raw pointers:** `cargo +nightly miri test` catches stacked/tree-borrows aliasing UB, uninitialized memory reads, data races, and leaks that normal `cargo test` silently passes.
4. **Never assume source-level `zeroize` or constant-time code survived optimization blindly:** use `zeroize::ZeroizeOnDrop` / `secrecy::SecretString` and `subtle::ConstantTimeEq`, avoid formatting secrets (`Debug` redaction), and remember compiler-level dead-store elimination or branching on secret lengths can still leak without audited primitives (`ring`, `aws-lc-rs`, `argon2`, `chacha20poly1305`).

## 1. Fuzzing with `cargo-fuzz` + `Arbitrary`

```rust
// fuzz/fuzz_targets/parse_frame.rs
#![no_main]
use libfuzzer_sys::fuzz_target;
use my_proto::decode_frame;

fuzz_target!(|data: &[u8]| {
    if let Ok(frame) = decode_frame(data) {
        // Roundtrip property: valid decoded frames must re-encode cleanly
        let encoded = frame.encode();
        let reparsed = decode_frame(&encoded).expect("roundtrip must succeed");
        assert_eq!(frame, reparsed);
    }
});
```

- Commit minimized regression seeds from `fuzz/artifacts/` into `tests/` (never leave crashing inputs unfixed).
- Pair `cargo-fuzz` with `proptest` (`rust-testing`) so fast deterministic property tests run on every PR in CI while longer fuzzing runs nightly.

## 2. Miri & Sanitizers (`ASan` / `TSan`)

```bash
# Detect undefined behavior, aliasing violations, and leaks in unsafe Rust
cargo +nightly miri test -p my-leaf-unsafe-crate

# Detect C/FFI memory errors (ASan) or concurrency races (TSan) on nightly
RUSTFLAGS="-Z sanitizer=address" cargo +nightly test --target aarch64-apple-darwin -p my-ffi-crate
RUSTFLAGS="-Z sanitizer=thread" cargo +nightly test --target aarch64-apple-darwin -p my-ffi-crate
```

## 3. Leaf-Crate `unsafe` & Edition 2024 FFI Checklist

- **Edition 2024 FFI syntax:** declare foreign blocks as `unsafe extern "C" { ... }` and mark safe-to-call foreign functions explicitly only after proving C-side soundness; keep `unsafe_op_in_unsafe_fn = "deny"` workspace-wide.
- **Pointer & slice preconditions:** before `slice::from_raw_parts(ptr, len)`, verify `ptr` is non-null, properly aligned, valid for `len * size_of::<T>()` bytes (`len <= isize::MAX`), and never mutably aliased.
- **No panics across FFI:** wrap any Rust callback invoked from C in `std::panic::catch_unwind` and translate errors into C status codes — unwinding across `extern "C"` is UB.
- **Parity-first porting:** when porting a C/Python/Node library to Rust, lock an oracle differential test suite (shared golden vectors + property tests comparing old vs new output) before optimizing internals.

## See Also

- `rust-testing` — `cargo-nextest`, `proptest`, snapshot testing, and `rust-dev.mjs`
- `rust-security-crypto` — `check-rust-security.mjs`, `rustls`, `aws-lc-rs`, `secrecy`, and `zeroize`
- `rust-performance-profiling` — flamegraphs and benchmarks after soundness is proven
