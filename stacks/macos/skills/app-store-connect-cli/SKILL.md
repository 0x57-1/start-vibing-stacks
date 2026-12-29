---
name: app-store-connect-cli
version: 1.0.0
description: >
  Automating iOS and macOS App Store Connect workflows with the asc CLI —
  metadata and localization sync, screenshot pipelines, TestFlight groups,
  pre-submission review health gates, and reproducible .asc/workflow.json
  releases. Use when uploading builds, syncing App Store metadata/localizations,
  or checking App Store Connect readiness.
---

# App Store Connect Automation (`asc` CLI)

## Critical Rules (Top — Post-Compact Safe)

1. **API keys stay out of git:** store the App Store Connect `.p8` private key, Key ID, and Issuer ID in Keychain or CI secrets (`ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_PRIVATE_KEY_PATH` / `ASC_PRIVATE_KEY_B64`), never committed into `.asc/` or `.env`.
2. **Dry-run and validate before mutating live store state:** run read-only status/validation checks before pushing metadata, screenshots, or submitting a version for App Review.
3. **Keep release metadata version-controlled:** track localized descriptions, release notes, keywords, and review contact info as structured files in the repo so diffs are peer-reviewed like code.
4. **Never submit without a green local gate:** `build`, unit/UI tests, `check-apple-entitlements.mjs`, and privacy-manifest (`PrivacyInfo.xcprivacy`) checks must pass before uploading a candidate build.

## 1. Installing & Authenticating `asc`

`asc` (`rorkai/App-Store-Connect-CLI`, MIT) provides fast, scriptable, JSON-output access to the App Store Connect API without Ruby/Fastlane runtime drift:

```bash
# Install (Homebrew or binary release)
brew install asc

# Authenticate non-interactively via App Store Connect API key (never Apple ID password)
asc auth login --key-id "$ASC_KEY_ID" --issuer-id "$ASC_ISSUER_ID" \
  --private-key "$ASC_PRIVATE_KEY_PATH"

# Verify credentials & list apps as structured JSON
asc apps list --output json
```

## 2. Core Release Workflows

- **Metadata & localization sync:** pull existing store metadata into git, edit per-locale release notes/keywords, and validate character limits (30-char name/subtitle, 100-char keywords, 4000-char description) before pushing.
- **TestFlight distribution:** inspect build processing state (`asc builds list`), attach "What to Test" notes, and assign builds to internal/external beta groups once processing completes.
- **Screenshot & preview checks:** verify required device display sizes (6.9" iPhone, 13" iPad, macOS 16:10) and locale completeness before submission.
- **Workflow automation (`.asc/workflow.json`):** commit non-secret workflow definitions (upload → wait for processing → attach changelog → notify testers) so CI and local maintainers run identical steps.

## 3. Pre-Submission App Review Health Gate

Before clicking or triggering `submit`:
- Confirm `PrivacyInfo.xcprivacy` declares every Required Reason API (`UserDefaults`, file timestamps, disk space, system boot time) and matches third-party SDK manifests.
- Confirm export compliance (`ITSAppUsesNonExemptEncryption`), age rating, support URL, and privacy policy URL are populated and return HTTP 200.
- For apps with subscriptions or In-App Purchases, verify StoreKit 2 products (or synced **RevenueCat** / Play Billing catalogs on cross-platform apps) match App Store Connect product IDs and include sandbox reviewer notes + demo credentials if login is required.

## See Also

- `apple-distribution` — Developer ID signing, `notarytool`, Sparkle 2 direct macOS releases, and dSYM archiving
- `ios-security-attest` / `apple-security` — entitlements, Keychain, App Attest, and ATS compliance
- `mobile-exploratory-qa` — pre-submission exploratory QA on Simulator / connected iPhone
