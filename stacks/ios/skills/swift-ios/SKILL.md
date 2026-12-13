---
name: swift-ios
version: 1.1.0
description: >-
  Local iOS Swift build, test, iPhone Simulator (`xcrun simctl`), and connected
  physical iPhone (`xcrun devicectl` + `xcrun lldb`) CLI workflow via
  scripts/ios-dev.mjs and xcodebuild. Use when compiling, running tests,
  booting/launching an app on Simulator or physical iPhone, streaming live
  console logs, capturing screenshots, simulating push/location/biometrics, or
  debugging on device.
---

# Local iOS Build, Test, Simulator & Physical iPhone CLI

Prefer the project runner `node scripts/ios-dev.mjs` (auto-detects `.xcworkspace`, `.xcodeproj`, or `Package.swift`, scheme name, booted/newest iPhone Simulator, and connected physical iPhone/iPad without hardcoding UDIDs):

## iPhone Simulator Commands

```bash
node scripts/ios-dev.mjs simulators   # list available iPhone simulators
node scripts/ios-dev.mjs build        # Debug build for iPhone Simulator
node scripts/ios-dev.mjs test         # Run unit + XCUITest on iPhone Simulator (or swift test)
node scripts/ios-dev.mjs run          # Boot Simulator, build, install .app, launch app
node scripts/ios-dev.mjs lint         # Run swiftlint / swift-format when installed
node scripts/ios-dev.mjs format       # Format Swift sources when installed
```

## Connected Physical iPhone Commands (`xcrun devicectl`)

Real-time testing & debugging on a USB or Wi-Fi paired physical iPhone (unlocked + Developer Mode ON):

```bash
node scripts/ios-dev.mjs devices                          # list paired/connected physical iPhones & iPads
node scripts/ios-dev.mjs device-build                     # signed Debug build (-allowProvisioningUpdates)
node scripts/ios-dev.mjs device-run --console             # build, install, launch & stream live stdout/errors
node scripts/ios-dev.mjs device-test                      # run unit + XCUITest directly on the physical iPhone
node scripts/ios-dev.mjs device-screenshot /tmp/phone.png # capture live PNG from the physical iPhone
```

Override defaults via environment variables when targeting a specific scheme, simulator, or physical device:

```bash
IOS_SIMULATOR="iPhone 17 Pro" node scripts/ios-dev.mjs run
IOS_DEVICE="My iPhone" IOS_CONSOLE=1 node scripts/ios-dev.mjs device-run
XCODE_SCHEME="MyAppTests" node scripts/ios-dev.mjs device-test
```

## Direct `xcrun devicectl` & `lldb` Utilities (Physical iPhone)

```bash
# List devices & capture live screen / video
xcrun devicectl list devices
xcrun devicectl device capture screenshot --device "$UDID" --destination /tmp/ios-device.png
xcrun devicectl device capture screen-record --device "$UDID" --destination /tmp/ios-device.mov

# Launch with live console output, open Universal Link, or trigger memory warning
xcrun devicectl device process launch --console --terminate-existing --device "$UDID" com.example.myapp
xcrun devicectl device process openURL --device "$UDID" "https://example.com/app/verify"
xcrun devicectl device process sendMemoryWarning --device "$UDID" --pid "$PID"

# Simulate GPS location & Face ID / Touch ID events
xcrun devicectl device simulate location --device "$UDID" --latitude -23.5505 --longitude -46.6333
xcrun devicectl device simulate biometrics --device "$UDID" --match

# Attach LLDB live to a running app on the connected iPhone
# xcrun lldb
# (lldb) device select <DeviceName>
# (lldb) device process attach -p <PID>
```

## Direct `xcrun simctl` Utilities (Simulator)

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

- `ios-app` — Xcode MCP (`xcrun mcpbridge`), Simulator & physical-iPhone debugging, APNs, TestFlight
- `ios-ui-hig` — SwiftUI 6+ / iPhone HIG verification checklist
- `apple-testing` — Swift Testing (`@Test`, `#expect`), `XCUITest`, GRDB/AI test helpers
