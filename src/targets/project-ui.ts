/**
 * Project UI standard — seed and protect `.claude/skills/design-system`,
 * mirror copies (never symlinks) to `.agents/skills/`, `.grok/skills/`, and
 * `.kimi-code/skills/`, and optionally point at the operator's global Preline
 * moon corpus when Preline is actually used.
 *
 * The npm tarball does not ship the ~100 MB 5.0 capture. Agents Read
 * `$HOME/.claude/skills/preline-moon` when the project actually uses Preline.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { destHasLocalCorpus } from './skill-corpus.js';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export const PROJECT_UI_CONFIG_REL = '.claude/config/project-ui.json';
export const DESIGN_SYSTEM_SKILL_REL = '.claude/skills/design-system/SKILL.md';
export const GROK_DESIGN_SYSTEM_REL = '.grok/skills/design-system/SKILL.md';
export const AGENTS_DESIGN_SYSTEM_REL = '.agents/skills/design-system/SKILL.md';
export const KIMI_DESIGN_SYSTEM_REL = '.kimi-code/skills/design-system/SKILL.md';

export const DESIGN_SYSTEM_MIRROR_RELS = [
  GROK_DESIGN_SYSTEM_REL,
  AGENTS_DESIGN_SYSTEM_REL,
  KIMI_DESIGN_SYSTEM_REL,
] as const;

export interface ProjectUiFile {
  prelineMoon: boolean;
  designSystem: boolean;
  sources: string[];
}

export interface PrelineDetection {
  used: boolean;
  evidence: string[];
}

const FRONTEND_DEPS = [
  'react',
  'next',
  '@angular/core',
  'vue',
  'svelte',
  '@sveltejs/kit',
  'tailwindcss',
  '@inertiajs/react',
  '@inertiajs/vue3',
  'preline',
  'expo',
  'react-native',
  'expo-router',
];

const FRONTEND_MARKERS = [
  'resources/js',
  'resources/css',
  'src/components',
  'src/app',
  'src/styles.css',
  'angular.json',
  'vite.config.ts',
  'vite.config.js',
  'app/_layout.tsx',
  'app/globals.css',
  'tailwind.config.js',
  'tailwind.config.ts',
  'components.json',
];

const DESIGN_SOURCE_CANDIDATES = [
  '.claude/skills/design-system/SKILL.md',
  '.agents/skills/design-system/SKILL.md',
  '.grok/skills/design-system/SKILL.md',
  '.kimi-code/skills/design-system/SKILL.md',
  'docs/design/style-guide/README.md',
  'docs/design/style-guide',
  'docs/design/README.md',
  'docs/style-guide.md',
  'docs/DESIGN.md',
  'DESIGN.md',
  'src/app/globals.css',
  'src/styles.css',
  'resources/css/app.css',
  'resources/js/Components/Common/uiStyles.js',
  'resources/js/Components/Common/uiStyles.ts',
  'src/lib/uiStyles.js',
  'src/lib/uiStyles.ts',
  'lib/theme.ts',
  'src/lib/theme.ts',
];

function readJson(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function pkgDeps(projectDir: string): Record<string, string> {
  const pkg = readJson(join(projectDir, 'package.json'));
  if (!pkg) return {};
  const deps = (pkg['dependencies'] as Record<string, string>) ?? {};
  const dev = (pkg['devDependencies'] as Record<string, string>) ?? {};
  return { ...deps, ...dev };
}

function hasMacosBundleMarker(projectDir: string): boolean {
  try {
    const entries = readdirSync(projectDir);
    if (entries.some((e) => e.endsWith('.xcodeproj') || e.endsWith('.xcworkspace'))) {
      return true;
    }
  } catch {
    /* ignore */
  }
  return existsSync(join(projectDir, 'Package.swift'));
}

export function globalPrelineCorpusDir(): string {
  return join(homedir(), '.claude', 'skills', 'preline-moon');
}

export function hasGlobalPrelineCorpus(): boolean {
  return destHasLocalCorpus(globalPrelineCorpusDir());
}

export function isNativeUi(frontend?: string, stack?: string): boolean {
  return frontend === 'native' || stack === 'react-native';
}

export function isIosUi(projectDir: string, stack?: string): boolean {
  if (stack === 'ios') return true;
  if (stack && stack !== 'ios') return false;
  try {
    const entries = readdirSync(projectDir);
    for (const proj of entries.filter((e) => e.endsWith('.xcodeproj'))) {
      const pbx = join(projectDir, proj, 'project.pbxproj');
      if (!existsSync(pbx)) continue;
      const txt = readFileSync(pbx, 'utf8');
      if (/\bSDKROOT\s*=\s*iphoneos\b/i.test(txt) || /\bIPHONEOS_DEPLOYMENT_TARGET\s*=/.test(txt)) {
        return true;
      }
    }
  } catch {
    /* ignore */
  }
  return false;
}

export function isAndroidUi(projectDir: string, stack?: string): boolean {
  if (stack === 'android') return true;
  if (stack && stack !== 'android') return false;
  return (
    existsSync(join(projectDir, 'app', 'src', 'main', 'AndroidManifest.xml')) &&
    !existsSync(join(projectDir, 'app.json')) &&
    !existsSync(join(projectDir, 'app.config.ts'))
  );
}

export function isMacosUi(projectDir: string, stack?: string): boolean {
  if (stack === 'ios' || stack === 'android') return false;
  return stack === 'macos' || (!isIosUi(projectDir, stack) && hasMacosBundleMarker(projectDir));
}

export function isAngularUi(projectDir: string, frontend?: string): boolean {
  if (frontend === 'angular') return true;
  if (existsSync(join(projectDir, 'angular.json'))) return true;
  const deps = pkgDeps(projectDir);
  return '@angular/core' in deps;
}

export function hasFrontendLayout(
  projectDir: string,
  frontend?: string,
  stack?: string
): boolean {
  if (stack === 'macos' || stack === 'ios' || stack === 'android' || stack === 'react-native') return true;
  if (frontend === 'none' || frontend === 'ratatui') return false;
  if (frontend) return true;
  const deps = pkgDeps(projectDir);
  if (FRONTEND_DEPS.some((d) => d in deps)) return true;
  if (FRONTEND_MARKERS.some((rel) => existsSync(join(projectDir, rel)))) return true;
  return hasMacosBundleMarker(projectDir);
}

/** True when a frontend/native UI project is missing the protected design-system skill or its mirrors. */
export function projectDesignSystemNeedsSeed(
  projectDir: string,
  frontend?: string,
  stack?: string
): boolean {
  if (!hasFrontendLayout(projectDir, frontend, stack)) return false;
  if (!existsSync(join(projectDir, DESIGN_SYSTEM_SKILL_REL))) return true;
  for (const rel of DESIGN_SYSTEM_MIRROR_RELS) {
    if (!existsSync(join(projectDir, rel))) return true;
  }
  return false;
}

export function detectPreline(projectDir: string): PrelineDetection {
  const evidence: string[] = [];
  const deps = pkgDeps(projectDir);
  if (deps['preline']) evidence.push('package.json#preline');

  const probes = [
    ['resources/views/app.blade.php', 'data-theme="theme-moon"'],
    ['resources/css/app.css', 'preline'],
    ['src/app/globals.css', 'preline'],
    ['index.html', 'data-theme="theme-moon"'],
  ] as const;
  for (const [rel, needle] of probes) {
    const p = join(projectDir, rel);
    if (!existsSync(p)) continue;
    try {
      if (readFileSync(p, 'utf8').includes(needle)) evidence.push(rel);
    } catch {
      /* ignore */
    }
  }

  return { used: evidence.length > 0, evidence };
}

export function findExistingDesignSources(projectDir: string): string[] {
  return DESIGN_SOURCE_CANDIDATES.filter((rel) => existsSync(join(projectDir, rel)));
}

export function readProjectUiFile(projectDir: string): ProjectUiFile | null {
  const j = readJson(join(projectDir, PROJECT_UI_CONFIG_REL));
  if (!j || typeof j['prelineMoon'] !== 'boolean') return null;
  return {
    prelineMoon: j['prelineMoon'] === true,
    designSystem: j['designSystem'] !== false,
    sources: Array.isArray(j['sources']) ? (j['sources'] as string[]) : [],
  };
}

export function writeProjectUiFile(projectDir: string, data: ProjectUiFile): void {
  const dest = join(projectDir, PROJECT_UI_CONFIG_REL);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, JSON.stringify(data, null, 2) + '\n');
}

/** True when this project should get the Preline pointer (not the 100 MB dump). */
export function wantsPrelineMoon(
  projectDir: string,
  configPrelineMoon?: boolean,
  frontend?: string,
  stack?: string
): boolean {
  if (
    frontend === 'none' ||
    frontend === 'ratatui' ||
    isNativeUi(frontend, stack) ||
    isMacosUi(projectDir, stack) ||
    isAngularUi(projectDir, frontend)
  ) {
    return false;
  }
  if (configPrelineMoon === true) return true;
  if (configPrelineMoon === false) return false;
  const file = readProjectUiFile(projectDir);
  if (file) return file.prelineMoon;
  if (existsSync(join(projectDir, '.claude', 'skills', 'preline-moon', 'SKILL.md'))) {
    return true;
  }
  return detectPreline(projectDir).used;
}

function seedDesignSystemBody(
  projectName: string,
  sources: string[],
  preline: boolean,
  globalOk: boolean
): string {
  const sourceList =
    sources.length > 0
      ? sources.map((s) => `- \`${s}\``).join('\n')
      : '- _(none found — fill Decisions as you decide)_';
  const corpus = preline
    ? globalOk
      ? 'GLOBAL `~/.claude/skills/preline-moon` (5.0 markup / 4.2 runtime). Pointer skill `preline-moon` in this repo. Never copy the dump here.'
      : 'Preline is in use but `~/.claude/skills/preline-moon` is missing. Use installed package source, official Preline docs, and existing project components; request the capture only for exact proprietary markup.'
    : 'Tailwind CSS 4 `@theme` + shadcn/ui (`cva()` + `cn()`) or project primitives. This project is **not** on Preline — do not load `preline-moon`.';
  const recipeGuidance = preline
    ? 'Point at the project file that owns class strings (e.g. `uiStyles.js`) and CSS-first `@theme` tokens. Parents pass **role** (`variant`, `size`), not raw style strings. See memory `react-theme-parity`.'
    : 'Define semantic color/spacing/radius tokens in CSS-first `@theme` (`globals.css` / `app.css`) and expose component variants via `cva()` + `cn()` (`components/ui/*`). Parents pass **role** (`variant`, `size`), not ad-hoc hex or class soup.';

  return `---
name: design-system
description: >-
  THE ${projectName} UI standard — decisions THIS project already made
  (surfaces, buttons, layout, tokens). Start here for any frontend or
  layout edit. Preserve a coherent look while allowing explicit redesigns
  and evidence-backed evolution. Companion protocol: project-ui-standard.
---

# ${projectName} — project UI standard

**You are in the right place if the question is "what does THIS project do".**
This file is the standard. It is not a vendor dump.

Claude, Codex, Cursor, Grok, and Kimi all Read this standard (mirrored as real
copies to \`.agents/skills/design-system/\`, \`.grok/skills/design-system/\`, and
\`.kimi-code/skills/design-system/\`). **Never delete or rewrite this skill** on
migrate. Append a decision in the same commit as the UI change.

## Precedence

| Layer | Where | Job |
|---|---|---|
| **1. Standard** | this skill | What this repo already decided |
| **2. In-repo authority** | docs / tokens / primitives listed below | Measurements win if this file is stale — fix this file in the same pass |
| **3. Styling system** | ${corpus} | Only for an element **not yet defined** in 1–2 |

## Sources already in the repo

${sourceList}

Read those first. Lift decisions here. Do not start a parallel design system.

## Decisions

<!-- Append. Do not erase a row because a new page looks different — fix the page. -->

| Area | Use | Do not |
|---|---|---|
| Tokens | CSS-first \`@theme\` semantic tokens (OKLCH) | Raw hex colors scattered in JSX |
| Primitives | \`components/ui/*\` (\`variant\` / \`size\`) | Ad-hoc styled \`<div onClick>\` |
| States | Skeleton + Error + Empty on every async view | Blank screens or layout shift |

## Recipes / tokens

${recipeGuidance}

## Maintenance

When a pattern is decided: update this file in the same commit. A standard
that lives only in the diff is not a standard; the next agent re-derives it.

## See Also

- \`project-ui-standard\` — create/protect this skill
- \`tailwind-patterns\` — Tailwind CSS 4.3 \`@theme\` & responsive utilities
- \`ui-ux-audit\` + \`accessibility-wcag22\` — WCAG 2.2 AA & multi-viewport checks
`;
}

function seedDesignSystemBodyAngular(projectName: string, sources: string[]): string {
  const sourceList =
    sources.length > 0
      ? sources.map((s) => `- \`${s}\``).join('\n')
      : '- _(none found — fill Decisions as you decide)_';

  return `---
name: design-system
description: >-
  THE ${projectName} UI standard — decisions THIS Angular project already made
  (surfaces, tokens, Material M3 / CDK / Tailwind 4 primitives, layout). Start
  here for any Angular UI edit. Companion: angular-ui-patterns.
---

# ${projectName} — project UI standard (Angular)

**You are in the right place if the question is "what does THIS Angular app look like".**
This file is the standard. It is not a vendor dump.

Claude, Codex, Cursor, Grok, and Kimi all Read this standard (mirrored as real
copies to \`.agents/skills/design-system/\`, \`.grok/skills/design-system/\`, and
\`.kimi-code/skills/design-system/\`). **Never delete or rewrite this skill** on
migrate. Append a decision in the same commit as the UI change.

## Precedence

| Layer | Where | Job |
|---|---|---|
| **1. Standard** | this skill | What this repo already decided |
| **2. In-repo tokens** | \`src/styles.css\` (\`@theme\`) / Material M3 theme | Measurements win if this file is stale |
| **3. Implementation** | skills \`angular-ui-patterns\` + \`tailwind-patterns\` | Standalone components + CDK / Material M3 / Tailwind 4 |

Do **not** load React/Preline recipes.

## Sources already in the repo

${sourceList}

Read those first. Lift decisions here.

## Decisions

<!-- Append. Do not erase a row because a new page looks different — fix the page. -->

| Area | Use | Do not |
|---|---|---|
| Tokens | \`src/styles.css\` \`@theme\` / Material M3 vars | Raw hex colors or \`::ng-deep\` |
| Overlays / Modals | \`@angular/cdk/dialog\` / \`Overlay\` + \`cdkTrapFocus\` | Hand-rolled modal without focus trap |
| Async Views | \`@if\` / \`@for (track id)\` / \`@empty\` / \`@defer\` | Blank loading states or \`*ngIf\` |

## Recipes / tokens

Keep semantic tokens in \`src/styles.css\` and expose clean \`input()\` variants on
standalone UI components.

## Maintenance

When a pattern is decided: update this file in the same commit.

## See Also

- \`angular-standards\` — Signals, zoneless \`OnPush\`, Typed Forms
- \`angular-ui-patterns\` — Tailwind 4, Material M3 / CDK, \`@defer\`
- \`angular-testing\` — Vitest/Harnesses + Playwright on \`127.0.0.1:4200\`
`;
}

function seedDesignSystemBodyNative(projectName: string, sources: string[]): string {
  const sourceList =
    sources.length > 0
      ? sources.map((s) => `- \`${s}\``).join('\n')
      : '- _(none found — fill Decisions as you decide)_';

  return `---
name: design-system
description: >-
  THE ${projectName} UI standard — decisions THIS Expo / React Native
  project already made (color, type, spacing, roles). Start here for any
  screen. Implement with StyleSheet or existing NativeWind — not web HTML.
  Companion: react-native-theme.
---

# ${projectName} — project UI standard (React Native / Expo)

**You are in the right place if the question is "what does THIS app look like".**
This file is the standard. It is not a vendor dump.

Claude, Codex, Cursor, Grok, and Kimi all Read this standard (mirrored as real
copies to \`.agents/skills/design-system/\`, \`.grok/skills/design-system/\`, and
\`.kimi-code/skills/design-system/\`). **Never delete or rewrite this skill** on
migrate. Append a decision in the same commit as the UI change.

## Precedence

| Layer | Where | Job |
|---|---|---|
| **1. Standard** | this skill | What this repo already decided |
| **2. In-repo tokens** | \`lib/theme.ts\` / StyleSheet listed below | Measurements win if this file is stale |
| **3. Implementation** | skill \`react-native-theme\` | \`View\` / \`Text\` / \`Pressable\` + SafeArea |

Do **not** load Preline, \`react-theme-apply\`, or memory \`react-theme-parity\`.

## Sources already in the repo

${sourceList}

Read those first. Lift decisions here.

## Decisions

<!-- Append. Do not erase a row because a new screen looks different — fix the screen. -->

| Area | Use | Do not |
|---|---|---|
| Primitives | \`View\` / \`Text\` / \`Pressable\` / \`@expo/ui\` | \`div\` / HTML \`className\` |
| Lists | \`FlashList\` / \`FlatList\` | \`ScrollView\` of 100+ rows |
| Theme | \`lib/theme.ts\` + \`useColorScheme()\` | Raw hex on every screen |
| Touch & Insets | \`44×44 pt\` targets + \`SafeAreaView\` (Edge-to-Edge) | Hardcoded status-bar margins |

## Recipes / tokens

Point at \`lib/theme.ts\` (or existing NativeWind/Uniwind theme).
Parents pass **role** (\`primary\`, \`ghost\`), not a style string.

## Maintenance

When a pattern is decided: update this file in the same commit.

## See Also

- \`react-native-theme\` — tokens, Edge-to-Edge, Reanimated 4, Maestro E2E
- \`react-native-patterns\` — lists / SafeArea / on-device AI
- \`react-native-a11y\` — labels + 44pt targets + Dynamic Type
- \`project-ui-standard\` — create/protect this skill
`;
}

function seedDesignSystemBodyMacos(projectName: string, sources: string[]): string {
  const sourceList =
    sources.length > 0
      ? sources.map((s) => `- \`${s}\``).join('\n')
      : '- _(none found — fill Decisions as you decide)_';

  return `---
name: design-system
description: >-
  THE ${projectName} UI standard — native macOS / Apple HIG decisions THIS app
  already made (window chrome, semantic colors, typography, Liquid Glass,
  SwiftUI vs AppKit surfaces, shortcuts). Start here for any macOS UI edit.
  Companion: macos-ui-hig.
---

# ${projectName} — project UI standard (macOS / Apple HIG)

**You are in the right place if the question is "what does THIS Mac app look like".**
This file is the standard. It is not a vendor dump.

Claude, Codex, Cursor, Grok, and Kimi all Read this standard (mirrored as real
copies to \`.agents/skills/design-system/\`, \`.grok/skills/design-system/\`, and
\`.kimi-code/skills/design-system/\`). **Never delete or rewrite this skill** on
migrate. Append a decision in the same commit as the UI change.

## Precedence

| Layer | Where | Job |
|---|---|---|
| **1. Standard** | this skill | What this repo already decided |
| **2. In-repo assets** | Asset Catalog color sets / Theme Swift files | Measurements win if this file is stale |
| **3. Implementation** | skill \`macos-ui-hig\` + \`macos-app\` | SwiftUI 6+ / AppKit / Apple HIG |

Do **not** load web Tailwind/Preline/Playwright routines on this stack.

## Sources already in the repo

${sourceList}

Read those first. Lift decisions here.

## Decisions

<!-- Append. Do not erase a row because a new window looks different — fix the window. -->

| Area | Use | Do not |
|---|---|---|
| Navigation | \`NavigationSplitView\` + \`.inspector\` + \`Settings\` scene | Web-style top navbars or preference modals |
| Colors | Semantic system colors / Asset Catalog Light+Dark+HighContrast | Hardcoded light-only hex values |
| Glass & Chrome | Selective \`.glassEffect()\` on floating controls/toolbars | Stacked glass over dense data tables |
| Shortcuts & A11y | Standard \`Commands\` (\`⌘,\`/\`⌘N\`/\`⌘W\`/\`⌘F\`), \`@FocusState\`, VoiceOver | Mouse-only controls or blocked focus |

## Maintenance

When a pattern is decided: update this file in the same commit.

## See Also

- \`macos-ui-hig\` — SwiftUI 6+ / Liquid Glass / AppKit bridging / XCUITest
- \`macos-app\` — Xcode MCP (\`xcrun mcpbridge\`), signing, notarization
- \`swift-macos\` — local \`xcodebuild\` / \`swift test\` commands
`;
}

function seedDesignSystemBodyIos(projectName: string, sources: string[]): string {
  const sourceList =
    sources.length > 0
      ? sources.map((s) => `- \`${s}\``).join('\n')
      : '- _(none yet — add your Asset Catalog color sets, font tokens, or Theme Swift file here once created)_';

  return `---
name: design-system
description: >-
  THE ${projectName} UI standard — native iOS / Apple HIG decisions THIS app
  already made (TabView, NavigationStack, sheets/detents, Liquid Glass,
  semantic colors, Dynamic Type, haptics, SwiftUI vs UIKit surfaces). Start
  here for any iOS UI edit. Companion: ios-ui-hig.
---

# ${projectName} — project UI standard (iOS / Apple HIG)

**You are in the right place if the question is "what does THIS iOS app look like".**
This file is the standard. It is not a vendor dump.

Claude, Codex, Cursor, Grok, and Kimi all Read this standard (mirrored as real
copies to \`.agents/skills/design-system/\`, \`.grok/skills/design-system/\`, and
\`.kimi-code/skills/design-system/\`). **Never delete or rewrite this skill** on
migrate. Append a decision in the same commit as the UI change.

## Precedence

| Layer | Where | Job |
|---|---|---|
| **1. Standard** | this skill | What this repo already decided |
| **2. In-repo assets** | Asset Catalog color sets / Theme Swift files | Measurements win if this file is stale |
| **3. Implementation** | skill \`ios-ui-hig\` + \`ios-app\` | SwiftUI 6+ / UIKit / iOS HIG |

Do **not** load web Tailwind/Preline/Playwright routines on this stack.

## Sources already in the repo

${sourceList}

Read those first. Lift decisions here.

## Decisions

<!-- Append. Do not erase a row because a new screen looks different — fix the screen. -->

| Area | Use | Do not |
|---|---|---|
| Navigation | \`TabView\` + \`NavigationStack(path:)\` + \`.sheet\` with \`.presentationDetents\` | Nested \`NavigationStack\` or custom fake bottom tab bars |
| Colors & Mode | Asset Catalog Light+Dark+HighContrast + \`Color(.systemBackground)\` | Hardcoded light-only hex values |
| Glass & Safe Area | Selective \`.glassEffect()\` on floating controls + \`.safeAreaInset\` | Hardcoded notch/Dynamic Island pixel offsets |
| Type, Haptics & A11y | Dynamic Type (\`relativeTo:\` / \`@ScaledMetric\`), 44pt targets, \`.sensoryFeedback\`, VoiceOver | Fixed heights that clip scaled text or missing labels |

## Maintenance

When a pattern is decided: update this file in the same commit.

## See Also

- \`ios-ui-hig\` — SwiftUI 6+ / iOS 26 Liquid Glass / TabView / sheets / UIKit bridging / XCUITest
- \`ios-app\` — Xcode MCP (\`xcrun mcpbridge\`), APNs, Privacy Manifest, TestFlight
- \`ios-security-attest\` — App Attest, Keychain + Secure Enclave, URLSession auth
- \`swift-ios\` — local \`node scripts/ios-dev.mjs\` & \`xcrun simctl\` commands
`;
}

function seedDesignSystemBodyAndroid(projectName: string, sources: string[]): string {
  const sourceList =
    sources.length > 0
      ? sources.map((s) => `- \`${s}\``).join('\n')
      : '- _(none yet — add your Material 3 `Theme.kt`, `Color.kt`, `Type.kt`, or shared `tokens.json` here once created)_';

  return `---
name: design-system
description: >-
  THE ${projectName} UI standard — native Android / Material 3 decisions THIS
  app already made (Jetpack Compose theme, ColorScheme, Typography, Edge-to-Edge
  WindowInsets, NavigationBar/Rail, ModalBottomSheet, TalkBack). Start here for
  any Android UI edit. Companion: android-ui-compose.
---

# ${projectName} — project UI standard (Android / Material 3)

**You are in the right place if the question is "what does THIS Android app look like".**
This file is the standard. It is not a vendor dump.

Claude, Codex, Cursor, Grok, and Kimi all Read this standard (mirrored as real
copies to \`.agents/skills/design-system/\`, \`.grok/skills/design-system/\`, and
\`.kimi-code/skills/design-system/\`). **Never delete or rewrite this skill** on
migrate. Append a decision in the same commit as the UI change.

## Precedence

| Layer | Where | Job |
|---|---|---|
| **1. Standard** | this skill | What this repo already decided |
| **2. In-repo assets** | \`Theme.kt\` / \`Color.kt\` / \`Type.kt\` / \`tokens.json\` | Measurements win if this file is stale |
| **3. Implementation** | skill \`android-ui-compose\` + \`android-app\` | Jetpack Compose + Material 3 |

Do **not** load web Tailwind/Preline/Playwright routines on this stack.

## Sources already in the repo

${sourceList}

Read those first. Lift decisions here.

## Decisions

<!-- Append. Do not erase a row because a new screen looks different — fix the screen. -->

| Area | Use | Do not |
|---|---|---|
| Navigation | Type-safe Navigation Compose + \`Scaffold\` + \`NavigationBar\` / \`ModalBottomSheet\` | Legacy Fragment transactions or untyped string routes |
| Colors & Mode | Material 3 \`ColorScheme\` (Light + Dark + High Contrast / Dynamic Color toggle) | Hardcoded light-only hex values inside composables |
| Edge-to-Edge | \`enableEdgeToEdge()\` + \`WindowInsets.safeDrawing\` / \`contentPadding\` | Hardcoded status-bar or nav-bar \`dp\` offsets |
| Type & A11y | Material 3 \`Typography\` (\`sp\`), 48dp touch targets, \`Modifier.semantics\` / TalkBack | Fixed \`dp\` heights that clip scaled text or unlabeled icons |

## Maintenance

When a pattern is decided: update this file in the same commit.

## See Also

- \`android-ui-compose\` — Jetpack Compose, Material 3, Edge-to-Edge, \`@Preview\`, Compose UI tests
- \`android-app\` — Gradle Version Catalog, Hilt/Koin, FCM, signing, AAB & Play Console
- \`android-security-integrity\` — Play Integrity, Android Keystore + StrongBox, Tink AEAD
- \`kotlin-android\` — local \`node scripts/android-dev.mjs\` & \`adb\` emulator commands
`;
}

/** Mirror `.claude/skills/design-system/SKILL.md` to `.grok`, `.agents`, and `.kimi-code` (non-destructive). */
export function mirrorDesignSystemToTargets(projectDir: string): string[] {
  const src = join(projectDir, DESIGN_SYSTEM_SKILL_REL);
  if (!existsSync(src)) return [];
  const body = readFileSync(src, 'utf8');
  const mirroredTo: string[] = [];
  for (const rel of DESIGN_SYSTEM_MIRROR_RELS) {
    const dest = join(projectDir, rel);
    if (existsSync(dest)) continue;
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, body);
    mirroredTo.push(rel);
  }
  return mirroredTo;
}

/** Back-compat wrapper returning true when `.grok/skills/design-system/SKILL.md` was mirrored. */
export function mirrorDesignSystemToGrok(projectDir: string): boolean {
  const src = join(projectDir, DESIGN_SYSTEM_SKILL_REL);
  const dest = join(projectDir, GROK_DESIGN_SYSTEM_REL);
  if (!existsSync(src)) return false;
  if (existsSync(dest)) return false;
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, readFileSync(src, 'utf8'));
  return true;
}

export function ensureProjectDesignSystem(
  projectDir: string,
  opts: { frontend?: string; stack?: string; projectName?: string; prelineMoon?: boolean } = {}
): { seeded: boolean; mirrored: boolean; mirroredTargets: string[]; sources: string[] } {
  const sources = findExistingDesignSources(projectDir);
  const dest = join(projectDir, DESIGN_SYSTEM_SKILL_REL);
  let seeded = false;

  if (!existsSync(dest) && hasFrontendLayout(projectDir, opts.frontend, opts.stack)) {
    const name =
      opts.projectName ||
      (readJson(join(projectDir, 'package.json'))?.['name'] as string) ||
      'project';
    const filteredSources = sources.filter((s) => !s.endsWith('design-system/SKILL.md'));
    const native = isNativeUi(opts.frontend, opts.stack);
    const ios = !native && isIosUi(projectDir, opts.stack);
    const android = !native && !ios && isAndroidUi(projectDir, opts.stack);
    const macos = !native && !ios && !android && isMacosUi(projectDir, opts.stack);
    const angular = !native && !ios && !android && !macos && isAngularUi(projectDir, opts.frontend);
    const preline =
      native || ios || android || macos || angular
        ? false
        : wantsPrelineMoon(projectDir, opts.prelineMoon, opts.frontend, opts.stack);

    mkdirSync(dirname(dest), { recursive: true });
    const body = native
      ? seedDesignSystemBodyNative(String(name), filteredSources)
      : ios
        ? seedDesignSystemBodyIos(String(name), filteredSources)
        : android
          ? seedDesignSystemBodyAndroid(String(name), filteredSources)
          : macos
            ? seedDesignSystemBodyMacos(String(name), filteredSources)
            : angular
              ? seedDesignSystemBodyAngular(String(name), filteredSources)
              : seedDesignSystemBody(String(name), filteredSources, preline, hasGlobalPrelineCorpus());
    writeFileSync(dest, body);
    seeded = true;
  }

  const mirroredTargets = mirrorDesignSystemToTargets(projectDir);
  return { seeded, mirrored: mirroredTargets.length > 0, mirroredTargets, sources };
}

export function ensurePrelinePointer(
  projectDir: string,
  opts: { prelineMoon?: boolean; frontend?: string; stack?: string } = {}
): { written: boolean; skipped: string | null } {
  if (!wantsPrelineMoon(projectDir, opts.prelineMoon, opts.frontend, opts.stack)) {
    return { written: false, skipped: 'project is not on Preline' };
  }

  const destDir = join(projectDir, '.claude', 'skills', 'preline-moon');
  if (destHasLocalCorpus(destDir)) {
    return { written: false, skipped: 'local capture present — left untouched' };
  }

  const destMd = join(destDir, 'SKILL.md');
  const srcMd = join(PACKAGE_ROOT, 'stacks', 'frontend', 'react', 'skills', 'preline-moon', 'SKILL.md');
  if (!existsSync(srcMd)) return { written: false, skipped: 'bundled pointer missing' };

  mkdirSync(destDir, { recursive: true });
  if (!existsSync(destMd)) {
    writeFileSync(destMd, readFileSync(srcMd, 'utf8'));
    const indexSrc = join(PACKAGE_ROOT, 'stacks', 'frontend', 'react', 'skills', 'preline-moon', 'INDEX.md');
    if (existsSync(indexSrc)) {
      writeFileSync(join(destDir, 'INDEX.md'), readFileSync(indexSrc, 'utf8'));
    }
    return { written: true, skipped: null };
  }
  return { written: false, skipped: 'pointer already present' };
}

export function ensureProjectUi(
  projectDir: string,
  opts: { frontend?: string; stack?: string; projectName?: string; prelineMoon?: boolean } = {}
): {
  designSystem: { seeded: boolean; mirrored: boolean; mirroredTargets: string[]; sources: string[] };
  preline: { written: boolean; skipped: string | null };
} {
  const prelineMoon = wantsPrelineMoon(projectDir, opts.prelineMoon, opts.frontend, opts.stack);
  const designSystem = ensureProjectDesignSystem(projectDir, { ...opts, prelineMoon });
  const preline = ensurePrelinePointer(projectDir, { ...opts, prelineMoon });
  writeProjectUiFile(projectDir, {
    prelineMoon,
    designSystem: true,
    sources: designSystem.sources,
  });
  return { designSystem, preline };
}
