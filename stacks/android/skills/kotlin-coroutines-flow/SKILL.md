---
name: kotlin-coroutines-flow
version: 1.0.0
description: >
  Kotlin Coroutines and Flow correctness for Android — structured concurrency,
  CoroutineScope ownership, eliminating init { launch {} } and runBlocking,
  CancellationException propagation, StateFlow vs SharedFlow vs Channel,
  SharingStarted.WhileSubscribed, and Coroutines Test discipline. Use when
  writing ViewModels, repositories, Flow pipelines, or fixing coroutine leaks.
---

# Kotlin Coroutines & Flow (Android)

## Critical Rules (Top — Post-Compact Safe)

1. **Never use `GlobalScope` or `runBlocking` in production app code:** every coroutine must belong to a lifecycle-bound `CoroutineScope` (`viewModelScope`, `repeatOnLifecycle`, or an injected application `CoroutineScope` with `SupervisorJob()`).
2. **Never swallow `CancellationException`:** in `try { ... } catch (e: Exception)`, always rethrow `CancellationException` (or catch specific domain/IO exceptions) so structured cancellation is never broken.
3. **Avoid side-effecting `init { viewModelScope.launch { ... } }`:** prefer cold Flows converted via `.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), initialState)` so work starts on collection, survives configuration changes cleanly, and stays deterministic in unit tests.
4. **Inject `CoroutineDispatcher`s (never hardcode `Dispatchers.IO` inside testable classes):** default to `Dispatchers.Main.immediate` in ViewModels and switch inside repository/data-source `suspend` functions using `withContext(ioDispatcher)`.

## 1. Choosing the Right Stream Primitive

| Primitive | Semantics | Use For |
|---|---|---|
| **`StateFlow<UiState>`** | Hot, conflated, always holds latest value, distinct-until-changed | Screen UI state collected via `collectAsStateWithLifecycle()` |
| **`SharedFlow<Event>`** | Hot multicast broadcast (configurable replay/buffer) | Multi-subscriber domain events (e.g., auth session invalidated) |
| **`Channel<Effect>`** (`BUFFERED`) | Point-to-point single-consumer queue | One-shot UI effects (snackbar, navigation) — or model as state with explicit consumption ID |
| **Cold `Flow<T>`** | Lazy producer per collector | Room queries, DataStore, paginated streams, upstream transforms |

## 2. Lifecycle-Safe Collection & `stateIn`

```kotlin
class FeedViewModel(
    private val repo: FeedRepository,
) : ViewModel() {
    val uiState: StateFlow<FeedUiState> = repo.observeFeed()
        .map<List<Post>, FeedUiState> { FeedUiState.Ready(it) }
        .catch { emit(FeedUiState.Error(it.message ?: "Failed to load")) }
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(stopTimeoutMillis = 5_000),
            initialValue = FeedUiState.Loading,
        )
}
```

- In Jetpack Compose, always collect with **`collectAsStateWithLifecycle()`** (not `collectAsState()`), so upstream Flows pause when the app enters the background.
- Inside `coroutineScope { ... }`, launch independent parallel calls with `async { ... }` + `awaitAll()` instead of sequential `suspend` calls; use `supervisorScope` when one child failure must not cancel siblings.

## 3. Testing with `kotlinx-coroutines-test`

- Use `runTest` with `StandardTestDispatcher` (explicit `advanceUntilIdle()` / `runCurrent()`) to verify loading → success/error state transitions deterministically without `Thread.sleep` or flaky real-clock delays.
- Test Flows with **Turbine** (`flow.test { expectMostRecentItem() ... }`) to assert exact emissions and cancellation behavior.

## 4. Forbidden Patterns

| Pattern | Why |
|---|---|
| `catch (e: Exception)` swallowing `CancellationException` | Leaks zombie coroutines and breaks parent cancellation |
| Exposing `MutableStateFlow` publicly from ViewModel | Lets UI mutate state directly; expose `StateFlow` (or `.asStateFlow()`) |
| `Dispatchers.Unconfined` in production code | Unpredictable thread execution, breaks Compose main-thread assumptions |
| Blocking JDBC/File/Crypto calls on `Dispatchers.Main` | Triggers jank frames and ANRs |

## See Also

- `android-performance` — ANR/Perfetto profiling, Compose stability, and Baseline Profiles
- `android-testing` — JUnit 5 + `runTest` + Compose UI testing
- `android-persistence` — Room Flow queries and Proto DataStore
