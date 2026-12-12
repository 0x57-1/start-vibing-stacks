---
name: swift-ios
version: 1.0.0
description: >-
  Local iOS Swift build, test, and iPhone Simulator CLI workflow via
  scripts/ios-dev.mjs, xcodebuild, and xcrun simctl. Use when compiling,
  running tests, booting/launching an app on iPhone Simulator, capturing
  screenshots, simulating push payloads, or inspecting simulator logs.
---

# Local iOS Build, Test & iPhone Simulator CLI

Prefer the project runner `node scripts/ios-dev.mjs` (auto-detects `.xcworkspace`, `.xcodeproj`, or `Package.swift`, scheme name, and booted/newest iPhone Simulator without hardcoding UDIDs):

```bash
node scripts/ios-dev.mjs simulators   # list available iPhone simulators
node scripts/ios-dev.mjs build        # Debug build for iPhone Simulator
node scripts/ios-dev.mjs test         # Run unit + UI tests on iPhone Simulator (or swift test)
node scripts/ios-dev.mjs run          # Boot Simulator, build, install .app, launch app
node scripts/ios-dev.mjs lint         # Run swiftlint / swift-format when installed
node scripts/ios-dev.mjs format       # Format Swift sources when installed
```

Override defaults via environment variables when targeting a specific scheme or device:

```bash
IOS_SIMULATOR="iPhone 16 Pro" node scripts/ios-dev.mjs run
XCODE_SCHEME="MyAppTests" node scripts/ios-dev.mjs test
```

## Direct `xcrun simctl` Utilities

```bash
# Inspect booted device & capture a verification screenshot
xcrun simctl io booted screenshot /tmp/ios-screen.png

# Toggle Dark / Light appearance and Dynamic Type for HIG checks
xcrun simctl ui booted appearance dark
xcrun simctl ui booted appearance light
xcrun simctl ui booted content_size extra-extra-extra-large

# Simulate a local APNs push payload
xcrun simctl push booted com.example.myapp payload.apns

# Open a Universal Link / custom URL scheme
xcrun simctl openurl booted "https://example.com/app/verify"

# Stream app-scoped OSLog output (no PII/secrets)
xcrun simctl spawn booted log stream --level debug --predicate 'subsystem == "com.example.myapp"'
```

## Swift Package Logic Targets

For pure Swift modules (`Package.swift` without `.xcodeproj`), `node scripts/ios-dev.mjs test` delegates to `swift test`, which executes fast without booting a simulator.

## See Also

- `ios-app` — Xcode MCP (`xcrun mcpbridge`), APNs, TestFlight
- `ios-ui-hig` — SwiftUI 6+ / iPhone HIG verification checklist
- `apple-testing` — Swift Testing (`@Test`, `#expect`), `XCUITest`, GRDB/AI test helpers
