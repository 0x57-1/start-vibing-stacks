---
name: mobile-device-loop
version: 1.0.0
description: >
  Fast local interactive mobile device/simulator verification loop using
  callstack/agent-device (MIT) — accessibility-tree @ref snapshots, tap/fill/scroll
  interactions, React DevTools inspection, and worktree-safe device locks on
  iOS Simulator, Android Emulator, and connected devices. Complements Jest/RNTL,
  XCUITest, Compose UI tests, and Maestro across React Native, iOS, and Android.
---

# Interactive Mobile Device Verification Loop (`agent-device`)

## Critical Rules (Top — Post-Compact Safe)

1. **Complements — never replaces — automated test suites:** use `agent-device` (`callstack/agent-device`, MIT) during feature work to verify real rendered screens, navigation, and accessibility trees on a running iOS Simulator / Android Emulator / connected device; lock durable checks in Jest/RNTL, XCUITest, Compose UI tests, or Maestro.
2. **Drive UI via accessibility `@ref` snapshots, not fragile screen coordinates:** capture an accessibility tree snapshot (`snapshot`), interact using returned element refs (`press`, `fill`, `scroll`), and re-snapshot after state transitions.
3. **Never collide across parallel sessions/worktrees:** acquire a per-session device target/lock (explicit UDID / emulator serial) so two concurrent agents never hijack the same simulator or emulator.
4. **Stay strictly on local project builds:** only launch and inspect the project's own locally built app bundle (`com.example.*`) — never automate unrelated apps or third-party production accounts.

## 1. Fast Verification Workflow

```bash
# 1. Discover booted simulators/emulators or connected devices
npx --yes agent-device devices

# 2. Target a specific device (UDID / adb serial) and open the local dev build
npx --yes agent-device open com.example.myapp --device <DEVICE_ID>

# 3. Inspect compact accessibility tree with stable @ref handles
npx --yes agent-device snapshot --device <DEVICE_ID>

# 4. Interact by @ref (never blind pixel coordinates)
npx --yes agent-device fill @e12 "test@example.test" --device <DEVICE_ID>
npx --yes agent-device press @e15 --device <DEVICE_ID>

# 5. Capture evidence screenshot & check logs/console errors
npx --yes agent-device screenshot /tmp/mobile-after-login.png --device <DEVICE_ID>
```

On React Native / Expo dev builds, pair `agent-device` with React DevTools inspection to verify component hierarchy, props, and unexpected rerenders alongside native accessibility labels.

## 2. When to Use `mobile-device-loop` vs `mobile-exploratory-qa`

| Need | Skill |
|---|---|
| **During development:** fast inner loop verifying the screen/form you just built (`@ref` snapshot → tap → check state) | **`mobile-device-loop`** (`agent-device`) |
| **Before shipping:** full multi-persona exploratory QA pass hunting edge-case crashes, broken states, and UX regressions with structured bug reports | **`mobile-exploratory-qa`** |
| **CI regression gate:** deterministic repeatable assertions | **`expo-testing`** / **`ios-app`** (XCUITest) / **`android-testing`** (Compose UI) |

## 3. Accessibility & Monetization Spot Checks

- If an interactive button has no clear label or ref in `snapshot`, fix its `accessibilityLabel` / `testID` / `contentDescription` in source code immediately — broken agent refs usually mean broken VoiceOver/TalkBack too.
- When verifying paywalls or in-app purchases on simulator/sandbox devices (StoreKit 2 configuration files, Google Play Billing test tracks, or **RevenueCat** sandbox offerings), confirm purchase restore, cancellation, and offline error states cleanly without hardcoded production credentials.

## See Also

- `mobile-exploratory-qa` — structured multi-persona exploratory QA before release
- `expo-testing` / `ios-app` / `android-testing` — permanent automated test suites
- `react-native-performance` / `apple-profiling` / `android-performance` — profiling when interactive checks reveal jank
