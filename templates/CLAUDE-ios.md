# {{PROJECT_NAME}}

## Recent Changes

<!-- APPEND-ONLY LIFO. Each Claude instance PREPENDS a new `### YYYY-MM-DD · branch · vX.Y.Z` heading
     + 1-4 lines below it. Drop only the OLDEST entry when count > 10. NEVER edit a peer's entry. -->

### {{DATE}} · main · v0.1.0
Native iOS app (SwiftUI + UIKit). Built and tested on iPhone Simulator with Keychain, Secure Enclave, App Attest, APNs, and TestFlight workflows.

## 30 Seconds Overview

{{PROJECT_NAME}} is a native iOS app built in Swift and SwiftUI (with UIKit bridged where needed). Builds and tests run on iPhone Simulator via `node scripts/ios-dev.mjs` and Xcode MCP (`xcrun mcpbridge`). Distribution goes through TestFlight and App Store Connect only when explicitly requested.

## Stack

| Piece | Where it lives |
|---|---|
| Interface | SwiftUI 6+ (`TabView`, `NavigationStack`, `.sheet`, Liquid Glass) + UIKit via `UIViewRepresentable` (`ios-ui-hig`) |
| Build & Devices | `node scripts/ios-dev.mjs` (`build`, `test`, `run`, `simulators` on Simulator; `devices`, `device-build`, `device-run --console`, `device-test`, `device-screenshot` on connected physical iPhone via `xcrun devicectl`) (`swift-ios`) |
| Device Auth & Security | Keychain + Secure Enclave (`SecureEnclave.P256`), App Attest (`DCAppAttestService`), ATS + PQ TLS 1.3 (`ios-security-attest`, `apple-security`) |
| Push Notifications | APNs via `UIApplicationDelegateAdaptor` + `UNUserNotificationCenter` (`ios-app`) |
| Store & Vectors | SwiftData / Core Data / GRDB + on-device hybrid search (`sqlite-vec` + FTS5) |
| GPU & On-device AI | Metal 4 (`apple-metal`), Foundation Models / MLX Swift / Core ML (`apple-ai`) |
| Ship | Archive, `ExportOptions.plist`, TestFlight / App Store Connect (`ios-app`, `apple-distribution`) |
| MCP | `xcrun mcpbridge` only. Apple's skills stay in the Xcode plugin |

## Checklist

Follow `ios-app`, `ios-ui-hig`, and `ios-security-attest`. Build and test on iPhone Simulator before finishing (`node scripts/ios-dev.mjs test`). Run `node scripts/check-apple-entitlements.mjs` before commit. Do not archive or upload to TestFlight unless the user asked to ship.

## Forbidden

| Action | Why |
|---|---|
| Storing tokens or signing keys in `UserDefaults` / `@AppStorage` | Use Keychain and Secure Enclave only |
| Shipping App Attest simulator/debug bypasses in Release builds | Must stay strictly inside `#if DEBUG && targetEnvironment(simulator)` |
| Using Playwright / web CSS / Expo idioms on native SwiftUI | Verify on iPhone Simulator, Xcode Previews, and `XCUITest` |
| Uploading to TestFlight or creating certificates unprompted | Signing & distribution are explicit user actions |
| Disabling ATS (`NSAllowsArbitraryLoads = true`) | Breaks TLS 1.3 transport security |
