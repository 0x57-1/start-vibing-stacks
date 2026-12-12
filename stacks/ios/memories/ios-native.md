---
name: ios-native
version: 1.0.0
description: Native iOS stack (iPhone & iPad). SwiftUI + UIKit, iPhone Simulator
  (xcodebuild + simctl), App Attest, Keychain + Secure Enclave, APNs push
  notifications, TestFlight / App Store Connect, SwiftData / GRDB + sqlite-vec,
  Metal 4, and on-device Apple AI.
---

# Native iOS (iPhone & iPad — SwiftUI + UIKit)

SwiftUI and UIKit both stay. Screens, navigation, and state are SwiftUI (`@Observable`, `TabView`, `NavigationStack`, `.sheet`). Controls SwiftUI does not own cleanly (camera capture, complex `UICollectionView` compositional layouts, custom gesture recognizers, `UIApplicationDelegate` hooks for APNs) live in UIKit bridged via `UIViewRepresentable` / `UIApplicationDelegateAdaptor`.

- App lifecycle, Xcode MCP (`xcrun mcpbridge`), iPhone Simulator workflow, APNs push notifications, Privacy Manifest (`PrivacyInfo.xcprivacy`), and TestFlight / App Store Connect uploads live in skill `ios-app`.
- Native iPhone & iPad UI, iOS 26 Liquid Glass (`.glassEffect()`), `TabView`, `NavigationStack`, sheets/detents, Safe Area & Dynamic Island, semantic colors, Dynamic Type, haptics, VoiceOver, and visual verification on iPhone Simulator / `XCUITest` live in skill `ios-ui-hig`.
- Device identity & hardware-backed auth — **App Attest (`DCAppAttestService`)**, **Keychain + Secure Enclave (`SecureEnclave.P256.Signing.PrivateKey`)**, single-flight `URLSession` token refresh, and Universal Links — live in skill `ios-security-attest` (paired with `apple-security` for CryptoKit PQC & ATS).
- Local iPhone Simulator build, test, boot, install, launch, and log commands live in skill `swift-ios` (`node scripts/ios-dev.mjs build|test|run|lint|format|simulators`).
- Xcode's bundled Apple skills live at `xcrun agent plugin path --plugin-format claude`. Read them there; do not copy them into the repo.
- The only MCP is `xcrun mcpbridge`. Playwright, Figma, and Context7 do not load on this stack.
- Stores: SwiftData (`apple-persistence`) for new SwiftUI apps; Core Data when already present or targeting < iOS 17; GRDB (`grdb-sqlite`) + `sqlite-vec` for migrated SQL and on-device hybrid FTS5 + vector search.
- On-device GPU/AI: Metal 4 (`apple-metal`) and Foundation Models / MLX Swift / Core ML (`apple-ai`).
- Secrets, auth tokens, and device signing keys live **only** in Keychain / Secure Enclave — never in `UserDefaults`, `@AppStorage`, SwiftData, or `Info.plist`. Never upload to TestFlight or App Store Connect unless the user explicitly asked to ship.
