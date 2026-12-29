---
name: android-testing
version: 1.1.1
description: >-
  Test native Android Kotlin code with JVM JUnit, Coroutines Test, Turbine,
  Robolectric, Roborazzi JVM Compose screenshot tests, MockWebServer3, Room
  in-memory databases, Compose UI semantics, and connected instrumentation on
  Android Emulator.
---

# Android JVM & Instrumented Tests

Keep fast logic tests in `src/test` and device-dependent behavior in `src/androidTest`. A green local JVM run does not verify emulator behavior.

## 1. Local JVM Tests

- Use JUnit 5 with `useJUnitPlatform()` where configured, or JUnit 4 for existing runners. If both share a JVM task, configure the Vintage engine so JUnit 4 tests are discovered.
- Use Kotlin Coroutines Test `runTest` and inject test dispatchers sharing `testScheduler`. Replace `Dispatchers.Main` only for tests that require it and reset it in teardown.
- Collect `Flow` with Turbine before triggering the event. Assert initial and subsequent emissions; finish finite streams with `awaitComplete()` and cancel ongoing collectors. Avoid sleeps and assumptions about intermediate conflated `StateFlow` values.
- Use **Robolectric (`4.18.x`)** + **Roborazzi (`1.82.x`)** for fast, deterministic JVM Compose UI and screenshot regression tests inside `testDebugUnitTest` (no emulator required in CI; prefer over stale Paparazzi `1.3.5`). Use **OkHttp `mockwebserver3` (`5.5.x`)** to test signed request headers, nonces, and TLS behavior. Verify platform-dependent behavior on an emulator/device too.

## 2. Room & Migrations

Use `Room.inMemoryDatabaseBuilder()` with an application context for isolated DAO tests. Assert inserts, updates, missing rows, and transaction rollback. Close the database after each test. For upgrades, use `MigrationTestHelper` with exported schemas and a file-backed historical database; assert existing rows survive.

## 3. Compose UI & Android Emulator

Use `AndroidJUnitRunner` with JUnit 4 and `createComposeRule()` for isolated content. Use `createAndroidComposeRule<MainActivity>()` when testing activity navigation or intents.

```kotlin
@get:Rule val compose = createComposeRule()

@Test
fun retryDispatchesOnce() {
    var attempts = 0
    compose.setContent {
        Button(onClick = { attempts++ }) { Text("Retry") }
    }
    compose.onNodeWithText("Retry").assertIsDisplayed().performClick()
    compose.runOnIdle { assertEquals(1, attempts) }
}
```

Run `node scripts/android-dev.mjs test`, then boot an Android Emulator and run `node scripts/android-dev.mjs instrumented` (`./gradlew connectedDebugAndroidTest`). Check the executed test counts. Exercise rotation, dark mode, large fonts, and denied permissions with synthetic data. See `android-ui-compose` for visual checks, `kotlin-android` for device commands, and `mobile-exploratory-qa` for optional non-blocking CI persona QA (`mobile-agent-testers` + ECR -> Maestro replay).
