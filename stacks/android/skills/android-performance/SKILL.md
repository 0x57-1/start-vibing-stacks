---
name: android-performance
version: 1.0.0
description: >
  Android release optimization and runtime profiling — R8 full mode, AGP 9.3
  optimization DSL and keep-rule audits, Baseline Profiles (:baselineprofile),
  Macrobenchmark (StartupTimingMetric, FrameTimingMetric, ReportDrawn),
  Jetpack Compose stability/recomposition gates, ANR/Perfetto traces, and
  Google Play pre-submission checks. Use when tuning Android startup, scroll
  jank, APK/AAB size, or Play release readiness.
---

# Android Performance, R8, Baseline Profiles & Play Readiness

## Critical Rules (Top — Post-Compact Safe)

1. **Benchmark release builds on real hardware (or non-debuggable benchmark build types):** never measure startup or Compose frame times on `debug` builds or slow software-rendered emulators.
2. **Enable R8 full mode + resource shrinking on every release build:** audit custom ProGuard/R8 `-keep` rules — overly broad `-keep class com.example.** { *; }` silently disables tree-shaking and class merging.
3. **Ship Baseline Profiles (`:baselineprofile`) for non-trivial Compose apps:** cold startup and first-scroll jank drop dramatically when critical user journeys are pre-compiled via ART profile installation.
4. **Verify Android 16 KB page-size alignment and Play Policy gates before uploading AABs:** all bundled JNI/native `.so` binaries must be 16 KB aligned on Android 15+/16 devices.

## 1. R8 Full Mode & Keep-Rule Audit

- Use `isMinifyEnabled = true` and `isShrinkResources = true` (AGP 9.x `optimization {}` / release `buildTypes`), keeping R8 full mode enabled (`android.enableR8.fullMode=true` default).
- Prefer compile-time serialization (`kotlinx.serialization` / Moshi codegen) over reflection so you don't need wide `-keep` rules.
- Inspect `mapping.txt` and `usage.txt` (or Android Studio APK Analyzer) after dependency bumps; upload `mapping.txt` + native debug symbols to Play Console / Crashlytics automatically.

## 2. Baseline Profiles & Macrobenchmark

```kotlin
@Test
fun startupAndScrollFeed() = benchmarkRule.measureRepeated(
    packageName = "com.example.app",
    metrics = listOf(StartupTimingMetric(), FrameTimingMetric()),
    compilationMode = CompilationMode.Partial(BaselineProfileMode.Require),
    iterations = 5,
    startupMode = StartupMode.COLD,
) {
    pressHome()
    startActivityAndWait()
    device.wait(Until.hasObject(By.res("feed_list")), 5_000)
}
```

- Emit `ReportDrawnWhen { uiState.isReady }` (from `androidx.activity.compose`) so `StartupTimingMetric` measures real time-to-full-display (TTFD), not just blank first frame.
- Generate Baseline Profiles in a dedicated `:baselineprofile` Gradle module and commit the generated `baseline-prof.txt` so every release AAB ships pre-warmed ART profiles.

## 3. Compose Stability, Recomposition & ANR/Perfetto

- Enable **Strong Skipping Mode** (default in Kotlin 2.0.20+ Compose compiler) and pass immutable collections (`kotlinx.collections.immutable`) or `@Immutable`/`@Stable` wrappers into hot `LazyColumn` rows; inspect Compose compiler metrics (`composeCompiler { reportsDestination = ... }`) in CI to catch unstable parameters.
- Keep `LazyColumn` / `LazyRow` keys stable (`key = { it.id }`), defer state reads inside lambdas (`Modifier.offset { IntOffset(...) }`, `graphicsLayer { alpha = ... }`), and never allocate formatters or sort lists inside `@Composable` bodies.
- Diagnose ANRs (> 5 s main-thread block) and jank frames (> 16.6 ms / 8.3 ms) with **Perfetto / Android System Trace** (`adb shell perfetto` or Android Studio Profiler); move all disk/Room/JSON/crypto work onto `Dispatchers.IO` or `Dispatchers.Default` (`kotlin-coroutines-flow`).

## 4. Play Release & Monetization Readiness

- Verify targetSdk meets current Google Play minimum, Data Safety declarations match actual SDK telemetry, and permissions are strictly scoped (Photo Picker instead of broad storage permissions).
- For in-app subscriptions/purchases, validate Play Billing Library receipts server-side (or via **RevenueCat** / backend webhook verification) and never trust client-only purchase flags.

## See Also

- `kotlin-coroutines-flow` — eliminating main-thread blocking (`runBlocking`) and coroutine leaks
- `android-ui-compose` — Edge-to-Edge, `WindowInsets`, Material 3, and TalkBack
- `android-testing` — JUnit 5, Compose UI tests, and `node scripts/android-dev.mjs`
- `android-security-integrity` — Play Integrity, Keystore/StrongBox, and `check-android-security.mjs`
