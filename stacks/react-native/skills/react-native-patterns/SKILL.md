---
name: react-native-patterns
version: 1.2.0
description: >-
  React Native / Expo SDK 58 UI, performance, on-device vector DB (expo-sqlite
  + sqlite-vec + FTS5), and native Swift/Metal/UIKit/Apple AI module patterns.
  Use when building screens, optimizing lists/renders, or adding local AI /
  vector search. Not web Tailwind/Preline. Not Next.js.
---

# React Native UI, Performance & On-Device AI Patterns

This stack is **native views**, not a website.

| Use | Not |
|---|---|
| `View`, `Text`, `Pressable`, `TextInput` | `div`, `span`, `className` HTML |
| `@shopify/flash-list` / `FlatList` / `SectionList` | Card grids in a `ScrollView` of 1k rows |
| `SafeAreaView` / `react-native-safe-area-context` | Home-indicator overlap |
| `KeyboardAvoidingView` | Inputs hidden by the keyboard |

## Density & Code Optimization

- Mobile (375): **lists with dividers**, one primary CTA, bottom tabs or a stack. Do not port web card dashboards.
- Keep **Hermes** and **React Compiler** enabled (Expo SDK 58 / RN 0.88); prefer `@shopify/flash-list` (or tuned `FlatList` with stable `keyExtractor` and `getItemLayout`) for long feeds; avoid inline object/closure churn in list rows.
- Profile JS/UI frame drops and native memory in a **development build** (never benchmark in Expo Go or `__DEV__` with debug logging enabled).

### High-Impact Runtime & React Compiler Guardrails

- **No falsy `&&` crashes:** NEVER write `{count && <Text>{count}</Text>}` or `{title && <Text>{title}</Text>}` — `0` or `""` outside `<Text>` crashes native renderers. Always coerce explicitly (`{count > 0 ? <Text>{count}</Text> : null}`).
- **React Compiler + Reanimated:** never destructure shared values or mutate `.value` during render; pass shared values into `useAnimatedStyle` / `useDerivedValue` worklets and animate **GPU-composited properties** (`transform`, `opacity`) instead of layout (`width`, `height`, `top`, `margin`).
- **Scroll & Safe Area:** inside `ScrollView`/`FlashList`, prefer `contentInsetAdjustmentBehavior="automatic"` on iOS over wrapping every scrollable screen in nested `SafeAreaView` containers that cause jump/flicker on transition.
- **Hoist `Intl` formatters:** instantiate `Intl.DateTimeFormat` / `Intl.NumberFormat` at module scope (not inside list row renderers).
- **Monorepo hygiene:** install packages with native code directly in the mobile app's `package.json` so autolinking resolves them, and pin single React/RN versions across workspace packages.

## On-Device Vector DB (`expo-sqlite` + `sqlite-vec` + FTS5)

For offline semantic + keyword search inside an Expo app:

1. Enable the bundled extension in `app.json` (requires a **development build**, not Expo Go):
   ```json
   "plugins": [["expo-sqlite", { "withSQLiteVecExtension": true, "enableFTS": true }]]
   ```
2. Load safely at DB init and guard `libPath` (on iOS, `vec.xcframework` requires building `expo-sqlite` from source — prebuilt xcframeworks omit `vendored_frameworks`):
   ```ts
   import * as SQLite from 'expo-sqlite';

   const db = await SQLite.openDatabaseAsync('app.db');
   const ext = SQLite.bundledExtensions['sqlite-vec'];
   if (!ext?.libPath) throw new Error('sqlite-vec not bundled — check dev build');
   await db.loadExtensionAsync(ext.libPath, ext.entryPoint);
   ```
3. Store embeddings in `vec0` (`float[N]` or `int8[N]`) paired with `fts5` for hybrid search; bind every query parameter (`?`) — never interpolate strings into SQL.

## Local AI, Metal & UIKit/SwiftUI Bridge (iOS)

When an Expo app needs **Apple Foundation Models** (`SystemLanguageModel`), **MLX Swift** / **Core ML**, **Metal 4/3** shaders, or native **UIKit / SwiftUI** controls:

- Write a local **Expo Module** (`expo-modules` skill) in Swift rather than running heavy inference in JS.
- For SwiftUI controls inside Expo, use `@expo/ui` (`expo-official` → `upstream/expo-ui`) or an Expo Module `ExpoView` wrapping `UIView` / `UIHostingController`.
- Keep cloud AI keys on your backend API (never `EXPO_PUBLIC_*`) and follow `ai-llm-security` for prompt delimiters and tool validation.

## Theme

Project `.claude/skills/design-system` is still the SoT for **decisions**
(color, type, spacing). Implement with RN `StyleSheet` or NativeWind — do
**not** paste Preline HTML.

## Forms

`react-hook-form` + Zod is fine. Submit once; disable the button while
in-flight.

## See Also

- `expo-router` — screens & SDK 58 data loaders / native tabs
- `expo-modules` — Swift/Kotlin native modules (Apple AI, Metal, UIKit)
- `react-native-theme` — tokens / StyleSheet
- `react-native-a11y` — labels + 44pt
- `project-ui-standard` — seed/protect design-system
