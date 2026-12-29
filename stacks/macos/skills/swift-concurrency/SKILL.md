---
name: swift-concurrency
version: 1.0.0
description: >
  Swift 6 / 6.2 strict and approachable concurrency for iOS and macOS —
  SWIFT_DEFAULT_ACTOR_ISOLATION, SWIFT_APPROACHABLE_CONCURRENCY,
  NonisolatedNonsendingByDefault, @concurrent vs @MainActor, actor reentrancy,
  Sendable design, structured TaskGroup cancellation, and zero undocumented
  @unchecked Sendable. Use when writing async Swift code, fixing Swift 6
  data-race errors, or auditing actor isolation.
---

# Swift 6 / 6.2 Concurrency (iOS & macOS)

## Critical Rules (Top — Post-Compact Safe)

1. **Inspect build settings before touching isolation:** check `Package.swift` / `.xcodeproj` for `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor` and `SWIFT_APPROACHABLE_CONCURRENCY = YES` (Swift 6.2 `NonisolatedNonsendingByDefault`) so you don't sprinkle redundant `@MainActor` annotations or fight the project's default isolation.
2. **Never silence data-race errors with blind `@unchecked Sendable` or `nonisolated(unsafe)`:** prefer immutable value types (`struct`/`enum`), actor-isolated state, or `OSAllocatedUnfairLock` / `Mutex` (`Synchronization`) with a comment explaining the invariant if an escape hatch is truly unavoidable.
3. **Structured concurrency first:** prefer `async let` and `withThrowingTaskGroup` over unstructured `Task { ... }` / `Task.detached { ... }`; every long-lived task must handle cancellation (`Task.checkCancellation()` / `withTaskCancellationHandler`).
4. **Offload heavy work explicitly:** under Swift 6.2 approachable concurrency, a plain `nonisolated async func` inherits the caller's executor — mark CPU-heavy or blocking work `@concurrent` (or run inside a dedicated actor) so it never stalls `@MainActor`.
5. **Expect actor reentrancy across every `await`:** re-validate invariants and cached state after any `await` inside an `actor`; store in-flight `Task` handles (single-flight map) instead of boolean `isLoading` flags to prevent duplicate work.

## 1. Choosing Isolation Cleanly

| Workload | Isolation Choice | Why |
|---|---|---|
| SwiftUI `@Observable` view models & UI state | `@MainActor` (or default `MainActor` isolation) | Zero main-thread hops; compiler proves UI thread safety |
| Shared mutable cache / DB coordinator / token manager | `actor` (with single-flight `Task` map across `await`) | Serialized access without manual locks |
| Pure parsing, crypto, image/JSON decode, MLX pre-processing | `@concurrent` `nonisolated async func` | Explicitly runs on the cooperative thread pool off `@MainActor` |
| Pure data DTOs crossing boundaries | Immutable `struct` / `enum` conforming to `Sendable` | Zero synchronization overhead |

## 2. Reentrancy-Safe Single-Flight Pattern

```swift
actor TokenStore {
    private var inFlight: Task<String, Error>?

    func validToken(refresh: @Sendable @escaping () async throws -> String) async throws -> String {
        if let existing = inFlight {
            return try await existing.value
        }
        let task = Task { try await refresh() }
        inFlight = task
        defer { inFlight = nil }
        return try await task.value
    }
}
```

## 3. Cancellation & Lifecycle Hygiene

- Tie view-scoped async work to SwiftUI `.task(id:)` (auto-cancels on disappear or `id` change) rather than spawning untracked `Task` inside `onAppear`.
- Inside loops over large collections or streams, call `try Task.checkCancellation()` periodically.
- Never use `DispatchSemaphore.wait()` or blocking locks inside Swift Concurrency cooperative threads — it starves the fixed-width thread pool and causes deadlocks.
- Bridge legacy delegate/callback APIs with `withCheckedThrowingContinuation` (resumed **exactly once** on every code path) or `AsyncStream` with `continuation.onTermination` cleanup.

## 4. Forbidden Patterns

| Pattern | Why |
|---|---|
| `@unchecked Sendable` with mutable `var` and no lock | Reintroduces silent data races Swift 6 was meant to eliminate |
| `Task.detached` as a reflex to escape `@MainActor` | Drops task priority, task-locals, and structured cancellation; use `@concurrent` or a scoped actor |
| Blocking I/O or `DispatchSemaphore.wait()` inside `async` | Starves Swift's cooperative thread pool |
| Ignoring `Task` handles stored on `@Observable` models | Leaks work past view teardown; cancel in `deinit` or use `.task` |

## See Also

- `apple-profiling` — diagnosing main-thread hangs, actor contention, and SwiftUI view invalidations with `xctrace`
- `ios-app` / `macos-app` — `@Observable`, Swift Testing (`@Test`, `#expect`), and project workflows
- `apple-ai` — keeping Foundation Models, MLX, and Core ML inference off `@MainActor`
