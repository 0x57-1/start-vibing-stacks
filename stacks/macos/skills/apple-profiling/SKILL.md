---
name: apple-profiling
version: 1.0.0
description: >
  Headless CLI performance profiling and build optimization for iOS and macOS —
  xcrun xctrace (Time Profiler, SwiftUI, Allocations, Hangs), vmmap, atos
  symbolication, SwiftUI view-invalidation & hitch auditing, and Xcode/SwiftPM
  build-time diagnostics. Use when debugging hangs, high CPU/memory, SwiftUI
  scroll jank, or slow Xcode builds.
---

# Apple Profiling, SwiftUI Performance & Build Diagnostics (iOS & macOS)

## Critical Rules (Top — Post-Compact Safe)

1. **Profile Release builds (with dSYM) — never guess from Debug:** Debug builds disable Swift optimizations and distort frame times and allocations. Always measure before and after a change.
2. **Drive profiling headlessly from the CLI (`xcrun xctrace`):** capture `.trace` files and export XML/CSV summaries so agents inspect real hot stacks instead of guessing.
3. **Eliminate SwiftUI invalidation storms before micro-optimizing Views:** broad `@Observable` reads at root views, unstable identities (`UUID()` inside `ForEach`), and work inside `body` cause 90% of scroll hitches.
4. **Symbolicate every crash and leak with `atos` against matching `.dSYM`:** keep release dSYMs archived alongside builds (`apple-distribution`).

## 1. Headless `xcrun xctrace` Loop

```bash
# List available templates and connected devices/simulators
xcrun xctrace list templates
xcrun xctrace list devices

# Record 15s Time Profiler or SwiftUI trace against a running process or launch target
xcrun xctrace record --template 'Time Profiler' --time-limit 15s \
  --attach MyApp --output /tmp/time.trace
xcrun xctrace record --template 'SwiftUI' --time-limit 15s \
  --attach MyApp --output /tmp/swiftui.trace

# Inspect exported trace TOC and tables without opening GUI
xcrun xctrace export --input /tmp/time.trace --toc
xcrun xctrace export --input /tmp/time.trace \
  --xpath '/trace-toc/run[@number="1"]/data/table[@schema="time-profile"]'
```

Use `os_signpost` (`OSSignposter`) around startup phases, DB queries, and local AI inference so custom intervals appear cleanly in `xctrace` traces.

## 2. Memory, Leaks & Symbolication

```bash
# Dirty memory & heap regions for a macOS process
vmmap --summary <PID>
leaks --atExit -- /path/to/MyApp.app/Contents/MacOS/MyApp

# Symbolicate a stack address against a release dSYM
atos -arch arm64 -o MyApp.app.dSYM/Contents/Resources/DWARF/MyApp -l <LOAD_ADDR> <FRAME_ADDR>
```

Watch for retain cycles in closures (`[weak self]`), uncanceled `AsyncStream` / Combine subscriptions, and unbounded image/MLX weight caches.

## 3. SwiftUI Hitch & View-Invalidation Audit

- **Narrow observation reads:** pass only the properties a child row needs (or read `@Observable` fields inside leaf subviews) so mutating an unrelated property doesn't re-evaluate an entire `List` / `LazyVStack`.
- **Keep `body` pure and O(1):** never sort arrays, create `DateFormatter`/`NumberFormatter`, decode images, or query SwiftData/GRDB synchronously inside `body`.
- **Stable list identity:** use persistent model IDs in `ForEach`, never array indices or newly generated `UUID()`.
- **Main-thread hang budget:** any synchronous work > 16 ms (60 Hz) or > 8.3 ms (120 Hz ProMotion) drops frames; > 250 ms triggers Apple micro-hang telemetry. Offload with `@concurrent` (`swift-concurrency`).

## 4. Xcode & SwiftPM Build-Time Diagnostics

```bash
# Surface slow type-checking expressions (> 100ms) and functions
xcodebuild build -scheme MyApp \
  OTHER_SWIFT_FLAGS="-Xfrontend -warn-long-function-bodies=100 -Xfrontend -warn-long-expression-type-checking=100"

# Build timing summary
xcodebuild build -scheme MyApp -showBuildTimingSummary
```

Fix top offenders by adding explicit type annotations on complex chained expressions/SwiftUI modifiers and splitting giant view builders into small subviews.

## See Also

- `swift-concurrency` — moving work off `@MainActor` safely with Swift 6/6.2
- `ios-app` / `macos-app` — build/test scripts (`ios-dev.mjs`, `macos-dev.mjs`)
- `apple-distribution` — archiving `.dSYM` alongside notarized releases
