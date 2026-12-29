---
name: mobile-exploratory-qa
version: 1.0.0
description: >-
  Optional multi-persona exploratory mobile QA on GitHub Actions (iOS Simulator
  + Android Emulator) via pierridotite/mobile-agent-testers and
  Explore-Compile-Replay (ECR to Maestro). Use when auditing real-user flows,
  i18n/RTL, Dynamic Type or 200% font scaling, dark mode, tablet layouts, or
  reproducing mobile UI bugs on React Native/Expo, iOS Native, or Android
  Native. Complementary and non-blocking — never replaces deterministic tests.
---

# Mobile Exploratory QA (`mobile-agent-testers`)

**CRITICAL RULES (always apply):**

1. **Complementary & non-blocking only:** run manually, nightly, or pre-release (**Shadow -> Triage -> Compile/Replay**). **NEVER** gate PR merges on LLM exploratory runs, and **NEVER** replace deterministic suites (`expo-testing` Jest+RNTL, `apple-testing`/`ios-app` XCUITest, `android-testing` JUnit+Robolectric+Roborazzi+Compose UI, deterministic Maestro flows) or physical-device checks (biometrics, App Attest, Play Integrity, camera, APNs/FCM, frame time).
2. **Private-repo CI economics & GitHub ToS:** GitHub-hosted runners are free only on **public** repos. On **private** repos, macOS runner minutes count **10x** — prefer Linux/Android runs, small iOS persona batches, or self-hosted macOS runners. Never pull a closed-source app into a public repo solely to get free macOS runners.
3. **Zero-secret exposure:** treat the app under test as untrusted. Keep the decryption private key strictly on the operator's machine (`~/.mobile-agent-testers/` — never read, print, commit, or paste keys/tokens in chat). Put credentials only in GitHub Secrets (`BUILD_ARGS`, `SOURCE_REPO_TOKEN`, API keys), never in workflow inputs (`-f build_args=...`), and never echo decrypted reports/screenshots to public CI logs.
4. **Block production telemetry:** add the app's analytics, crash-reporting, and ad domains to `block_hosts` so exploratory personas never pollute production metrics.
5. **Verify screenshots before filing:** exploratory agents can misread a screen. Always inspect the decrypted screenshots in `runs/<id>/` before opening issues or writing fixes.

## 1. Where It Fits Across SVS Mobile Stacks

| Stack | Detection (`detect.sh`) | Runner & Driver | ECR -> Maestro Replay |
|---|---|---|---|
| **React Native / Expo** | `expo` / `react-native` | Linux (Android Emulator + `adb`) + macOS (iOS Simulator + `simctl`/AXe) | Android (experimental) |
| **Android Native** | `native` (`applicationId`) | Linux runners (`adb`, API 29-35, 200% font, `deuteranopia`, flaky net; GitLab CI supported) | Android (experimental) |
| **iOS Native** | `native` (set repo var `IOS_SCHEME` if multi-scheme) | macOS runners (`xcrun simctl` + AXe, iPhone SE/Pro/iPad, AX-XXXL Dynamic Type, `reduce_motion`) | Not yet on iOS |

Do **not** use `mobile-agent-testers` for desktop `macos`, `rust`, or web stacks (`php`/`nodejs`/`python` already use local Playwright on `127.0.0.1`; for exploratory web personas, use `pierridotite/web-agent-testers`).

## 2. Three-Stage Adoption Flow

### Stage 1 — Shadow (Dedicated Testers Repo, Small Batch)

The operator creates the testers repo in their own terminal from `pierridotite/mobile-agent-testers` and runs `./setup.sh` (Windows: `.\setup.ps1`) to generate the RSA keypair (`results_public.pem`) and configure secrets locally:

```bash
gh repo create my-app-testers --template pierridotite/mobile-agent-testers --clone
cd my-app-testers && ./setup.sh
```

Start with **2-6 personas** matching target markets instead of all 20 (20 simultaneous agents on a Claude Pro/Max subscription exhaust a 5-hour window in ~15 min):

```bash
gh workflow run agent-testers.yml \
  -f source_repo=org/my-app \
  -f app_id=com.org.myapp \
  -f android_personas=anna,malik,grace \
  -f ios_personas=clara,sven
```

- Set `MAX_BUDGET_USD` repo variable to cap per-agent spend (default `$3`; observed Sonnet cost ~$0.14/phone, Haiku ~$0.03/phone).
- Adapt `AGENT_BRIEF.md` (test accounts, `success+<id>@simulator.amazonses.com` emails, out-of-scope flows) and keep targeted feature briefs short (`-f brief=briefs/checkout.md`).

### Stage 2 — Multi-CLI & Model Selection (Vision Required)

Every runner feeds screenshots to the model — **never pick a text-only model**.

| Harness | Workflow Input | Secret |
|---|---|---|
| **Claude Code** (default) | `-f model=sonnet` or `-f model=haiku` | Claude OAuth / `ANTHROPIC_API_KEY` |
| **Codex CLI** | `-f model=codex:<vision-model>` | `OPENAI_API_KEY` (or Azure `llm_base_url` + `LLM_API_KEY`) |
| **Gemini CLI** | `-f model=gemini:<vision-model>` | `GEMINI_API_KEY` |
| **OpenCode / OpenRouter / Kimi / GLM** | `-f llm_base_url=<url> -f model=<vision-model>` | `LLM_API_KEY` |

Test **1 persona first** whenever switching models/providers to confirm image reading and tool reliability.

### Stage 3 — Local Triage & Compile to Deterministic Maestro (Android)

```bash
# Decrypt artifacts locally with the operator's private key -> writes runs/<id>/SUMMARY.md
bash scripts/collect.sh <run_id>

# Inspect screen map, tap heatmaps, and per-persona paths locally (127.0.0.1 only)
python3 scripts/dashboard.py runs/<id>
```

- Run `-f replay_path=true` on Android to compile a confirmed bug path into a **deterministic Maestro flow** (runs with zero LLM tokens and no model API key).
- Only promote a compiled Maestro flow into CI after it passes reliably on a **fresh** emulator (first-launch dialogs and permission sheets can break unseeded replays).

## 3. High-Signal Starter Personas

| Persona | Platform | What It Catches |
|---|---|---|
| `grace` | Android (Pixel 7, API 34, 200% font, high contrast) | Clipped labels, overlapping buttons, unreachable CTAs |
| `felipe` | Android (Pixel 3a, pt-BR, `deuteranopia`) | Color-only status indicators, small-screen overflow, Portuguese i18n |
| `layla` / `amira` | Android / iOS (`ar-EG` / `ar-SA`) | Broken RTL mirroring of arrows, tabs, and padding |
| `sven` | iOS (iPhone SE, `sv-SE`, AX-XXXL text, dark, `reduce_motion`) | Blocker dialogs/inputs pushed off-screen on compact iPhones |
| `jonas` / `lucia` | iOS iPad Air / Android Pixel Tablet | Stretched phone layouts and broken tablet navigation |

## Forbidden

| Action | Why |
|---|---|
| Making LLM exploratory runs a required PR check | Non-deterministic; false positives block shipping |
| Dropping Jest/RNTL, XCUITest, Compose UI, or physical device tests | Exploratory agents do not prove invariants or test hardware |
| Printing `~/.mobile-agent-testers/` keys or passing secrets in `-f build_args` | Public workflow logs and run inputs leak secrets |
| Running 20 personas at once on a personal Claude Pro/Max plan | Exhausts 5-hour quota in ~15 minutes |

## See Also

- `expo-testing` — deterministic Jest + RNTL suite (must pass first on `react-native`)
- `expo-device` — local simulator, emulator, and Expo Go checks
- `ios-app` & `apple-testing` — XCUITest, `xcrun mcpbridge`, and connected physical iPhone debugging (`ios-dev.mjs`)
- `android-testing` — JUnit, Robolectric, Roborazzi, and Compose UI instrumented tests (`android-dev.mjs`)
- `react-native-a11y` — accessibility labels and contrast rules verified by these personas
