---
name: apple-distribution
version: 1.2.0
description: >
  Signing, Hardened Runtime, notarization (notarytool), DMG / PKG / Sparkle
  updates, App Store Connect uploads, and Background Assets for large local
  AI models (Core ML / MLX) on macOS and iOS. Use when packaging, signing,
  notarizing, or shipping an Apple app.
---

# Apple Distribution, Notarization & Local Model Delivery

## 1. Signing & Hardened Runtime (macOS Direct Distribution)

- Sign every bundled binary, framework, dylib, and helper XPC **inside-out** with `--options runtime --timestamp`.
- Keep entitlements minimal:
  - App Store: `com.apple.security.app-sandbox = true` + explicit user-selected file/network entitlements.
  - Direct DMG/PKG: enable Hardened Runtime; NEVER enable `disable-library-validation` or `allow-unsigned-executable-memory` unless a documented JIT requirement forces it.
  - Run `node scripts/check-apple-entitlements.mjs` before archiving.
- Verify signature locally before uploading:
  ```bash
  codesign --verify --deep --strict --verbose=2 MyApp.app
  spctl --assess --type execute --verbose=4 MyApp.app
  ```

## 2. Notarization Pipeline (`notarytool`)

Store App Store Connect API credentials in Keychain once (`xcrun notarytool store-credentials`), never in repo files or `.env`:

```bash
# Archive & export Developer ID signed app
xcodebuild archive -scheme MyApp -archivePath build/MyApp.xcarchive
xcodebuild -exportArchive -archivePath build/MyApp.xcarchive \
  -exportOptionsPlist ExportOptions.plist -exportPath build/export

# Zip / DMG → submit & wait → staple ticket
ditto -c -k --keepParent build/export/MyApp.app build/MyApp.zip
xcrun notarytool submit build/MyApp.zip --keychain-profile "AC_NOTARY" --wait
xcrun stapler staple build/export/MyApp.app
xcrun stapler validate build/export/MyApp.app
```

## 3. Delivering Large Local AI Models (MLX / Core ML)

- **Never bake multi-GB `.safetensors` / `.mlpackage` weights inside the `.app` bundle** (bloats updates, breaks App Store size limits, slows notarization).
- Use **Apple Background Assets** (App Store / TestFlight) or a signed manifest (ML-DSA-65 / EdDSA) with **SHA-384 / SHA-256 verification** into `Application Support/<BundleID>/Models/` (marked `isExcludedFromBackup = true` so Time Machine / iCloud don't upload gigabytes of regenerable weights).
- Always verify model file checksums and manifest signatures before loading into MLX or Core ML.

## 4. Auto-Updates & Direct macOS Release Pipeline (Sparkle 2 / Homebrew / SwiftPM)

- **Sparkle 2 (`SPUStandardUpdaterController`):** initialize once at startup (guarded with `#if !DEBUG` so dev builds never nag or self-replace), set `SUFeedURL` (HTTPS only, TLS 1.3 PQ hybrid) and `SUPublicEDKey` (EdDSA Ed25519) in `Info.plist`. For menu-bar (`LSUIElement`) apps, switch activation policy to `.regular` before presenting Sparkle update sheets so dialogs are never buried behind other apps.
- **Appcast generation & verification:** sign archives with `sign_update`, generate `appcast.xml` via `generate_appcast`, and verify signature validity, enclosure HTTPS URL, and strictly increasing `CFBundleVersion` before publishing.
- **Draft-first GitHub Releases + dSYM:** create a **draft** GitHub Release, upload notarized & stapled `.dmg`/`.zip` plus zipped `.dSYM` symbols (for `atos` crash symbolication), verify SHA-256 digests, and only then flip the release to published.
- **Isolated CI signing keychain:** import Developer ID `.p12` into a temporary keychain (`security create-keychain` + `set-key-partition-list`) in CI, never the login keychain, and delete it in an `always()` cleanup step.
- **SwiftPM `.app` & Homebrew Cask:** for SwiftPM-only macOS apps without `.xcodeproj`, assemble `App.app/Contents/{MacOS,Resources,Info.plist}`, sign inside-out with `--options runtime --timestamp`, and bump the Homebrew Cask `version` + `sha256` after the release is live.
- **App Store / TestFlight:** distribute via `app-store-connect-cli` (`asc`) or Xcode Cloud.

## See Also

- `app-store-connect-cli` — `asc` CLI metadata sync, screenshots, TestFlight, and pre-submission health checks
- `apple-security` — macOS/iOS 26 CryptoKit PQC, Keychain/Secure Enclave, ATS, entitlements
- `crypto-post-quantum` — cross-stack PQC & crypto-agility standards
