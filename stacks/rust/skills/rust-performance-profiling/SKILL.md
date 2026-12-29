---
name: rust-performance-profiling
version: 1.0.0
description: >
  Rust CPU, memory, binary-size, async, and compile-time profiling — Criterion
  and Divan benchmarks, cargo-flamegraph, cargo-bloat, cargo-llvm-lines,
  cargo build --timings, mold/lld linkers, Cranelift dev codegen, PGO/LTO,
  tokio-console, and target-dir/RUSTC_WRAPPER hygiene. Use when optimizing Rust
  throughput, latency, binary size, or slow Cargo builds.
---

# Rust Performance Profiling & Build Speed

## Critical Rules (Top — Post-Compact Safe)

1. **Measure before and after on `--release` (or dedicated `[profile.bench]` / `[profile.profiling]` with `debug = "line-tables-only"`):** never draw performance conclusions from `--debug` builds.
2. **Keep Cargo `target/` disk footprint bounded during agent loops:** clean stale artifacts (`cargo-gc` / `cargo clean -p`) and never run parallel competing builds against different feature sets in the same `target/` without `sccache` (`RUSTC_WRAPPER=sccache`).
3. **Eliminate algorithmic & allocation waste before micro-tuning:** avoid per-iteration `String`/`Vec` allocations (`Vec::with_capacity`, `Cow<'_, str>`, `SmallVec` only when measured), unnecessary `.clone()`, and lock contention across `.await` points.
4. **Never compromise safety or crypto invariants for speed:** keep `#![forbid(unsafe_code)]` on `*-proto` crates and preserve constant-time comparisons (`subtle`) and `zeroize` on secrets.

## 1. Micro-Benchmarks & CPU Flamegraphs

- **Benchmarks:** use **Criterion** (statistical regression detection across commits) or **Divan** (low-boilerplate latency + allocation counting) under `benches/`; wrap inputs/outputs in `std::hint::black_box(...)` so LLVM cannot dead-code-eliminate the benchmarked path.
- **CPU profiling:** add a non-stripped profiling profile in workspace `Cargo.toml`:
  ```toml
  [profile.profiling]
  inherits = "release"
  debug = "line-tables-only"
  ```
  Then capture real stacks with `cargo flamegraph --profile profiling -- <args>` (or `samply record` on macOS/Linux) to inspect exact hot functions before editing code.

## 2. Async & Memory Diagnostics

- **Tokio task stalls:** enable `tokio_unstable` + `console-subscriber` in a dev feature and inspect long polls, blocked worker threads, and leaked tasks in `tokio-console`. Offload CPU-heavy work (> 100 µs) to `tokio::task::spawn_blocking` or a `rayon` pool (`rust-async-axum`).
- **Heap & allocator:** use `dhat` (heap profiling) or `jemalloc`/`mimalloc` (benchmarked against system allocator) to pinpoint allocation spikes and fragmentation.

## 3. Binary Size & Monomorphization Bloat

```bash
# Largest functions/crates in the release binary
cargo bloat --release --crates
cargo bloat --release -n 20

# Generic monomorphization hotspots (slows compile AND bloats binary)
cargo llvm-lines --lib | head -n 30
```

Fix heavy monomorphization by outlining non-generic inner helpers (`fn process_inner(bytes: &[u8])` called from `fn process<R: AsRef<[u8]>>(input: R)`). For production binaries, tune release profile deliberately (`lto = "thin"` or `"fat"`, `codegen-units = 1`, `strip = "symbols"` — keeping separate debuginfo/dSYM when crash symbolication is needed), and consider PGO (`cargo-pgo`) for hot CLI/server workloads.

## 4. Compile-Time Acceleration

```bash
# Visualize per-crate compilation bottlenecks
cargo build --timings
```

- **Fast linkers:** configure `lld` (or `mold` on Linux) in `.cargo/config.toml` — often cuts incremental relink time by 3–5×.
- **Dev backend & caching:** enable `sccache` (`RUSTC_WRAPPER=sccache`), workspace-wide `cargo-hakari` feature unification, and optionally Cranelift codegen on nightly for fast local `dev` builds while CI verifies LLVM release builds.

## See Also

- `rust-code-organization` — workspace layout, `cargo-machete`, `cargo-hakari`, and dependency hygiene
- `rust-async-axum` — Tokio runtime rules, `spawn_blocking`, and lock hygiene across `.await`
- `rust-fuzzing-verification` — `cargo-fuzz`, Miri, and sanitizers when optimizing low-level parsers or `unsafe` leaf crates
