---
name: react-native-performance
version: 1.1.0
description: >
  React Native & Expo SDK 58+ runtime optimization — Hermes bytecode, New
  Architecture (Fabric/TurboModules), React Compiler, FlashList recycling,
  Reanimated UI-thread worklets, offline-first expo-sqlite + sqlite-vec + MMKV
  + TanStack Query mutation queue. Use when profiling frame drops, memory,
  startup latency, large lists, or offline sync on iOS/Android.
---

# React Native Performance & Offline-First (Expo SDK 58 / RN 0.88)

Target 60–120 FPS on mid-tier devices and sub-second cold start. Measure with
Flipper / React DevTools Profiler / Xcode Instruments before micro-optimizing.

## 1. Architecture Defaults

- **Hermes + New Architecture (Fabric + TurboModules)** are always on in Expo SDK 58.
- **React Compiler**: enable in `app.config.ts` (`experiments: { reactCompiler: true }`) so memoization is automatic — remove redundant manual `useMemo`/`useCallback` noise unless profiling proves a hot closure.
- **Zero-copy native calls**: heavy crypto, image resize, vector search (`sqlite-vec`), or on-device AI (`FoundationModels` / Core ML / Metal) MUST run in native Swift/Kotlin modules or SQLite C extensions — never on the JS thread.

## 2. Lists & Rendering

- **Always use `@shopify/flash-list`** for lists > 20 items (never `ScrollView.map`, avoid `FlatList` for media-rich feeds):
  - Provide `estimatedItemSize` and `getItemType` for heterogeneous rows.
  - Keep row components pure and flat; never allocate inline style objects or closures inside `renderItem` if React Compiler is off.
  - Use `expo-image` with `cachePolicy="memory-disk"` and explicit `recyclingKey={item.id}` so recycled cells never flash stale thumbnails.

## 3. Animations & Gestures

- Run gestures and layout transitions on the **UI thread** with `react-native-reanimated` (`useSharedValue`, `useAnimatedStyle`, `'worklet'`) + `react-native-gesture-handler`.
- Never drive scroll-linked animations with React `useState` or `onScroll` JS callbacks.
- Avoid `runOnJS` inside per-frame worklets; call it only on gesture end or discrete thresholds.

## 4. Storage & Offline-First Sync

| Data class | Store | Why |
|---|---|---|
| Tokens, refresh keys, DB passphrase | `expo-secure-store` | Keychain / Android Keystore (hardware-backed) |
| Small KV settings, Query cache persister | `react-native-mmkv` | Synchronous C++ mmap; 10–30× faster than AsyncStorage |
| Structured domain data, FTS5, embeddings | `expo-sqlite` + `sqlite-vec` | Local SQL + hybrid full-text/vector search, zero JS heap bloat |
| Server-authoritative state | `@tanstack/react-query` | Deduplication, background refresh, optimistic mutations |

- **Batch writes** in `db.withExclusiveTransactionAsync(...)` instead of per-row `runAsync` loops.
- **Offline mutation queue**: persist pending mutations in `expo-sqlite` (an `outbox` table with `idempotency_key` UUID) and flush on `NetInfo` reconnect — safer than relying solely on in-memory TanStack Query retries.

## 5. Cold Start & Bundle Hygiene

- Lazy-load heavy screens and rarely used SDKs (charts, PDF viewers, camera) with `React.lazy` or Expo Router route-level splitting.
- Audit bundle with `npx expo export --platform ios --dump-sourcemap` + `source-map-explorer`.
- Never import barrel files that pull entire icon packs (`lucide-react-native` named imports only).
- Do not run network waterfalls in `_layout.tsx` before hiding the splash screen — hydrate auth state from `SecureStore` + cached query data from MMKV, hide splash immediately, revalidate in background.

## 6. Measure → Optimize → Re-Measure Profiling Loop

Never optimize blind. Profile in a **release or development build** (never Expo Go or `__DEV__` with debug logging enabled):

- **Frame drops & commits:** capture JS vs UI FPS and React commit timelines via React DevTools Profiler; trace native bottlenecks with **Xcode Instruments** (Time Profiler / Core Animation) on iOS and **Perfetto / Android System Trace** on Android.
- **TTI & memory leaks:** instrument Time-to-Interactive markers (`performance.mark` + `ReportDrawn` / first interactive render), capture Hermes heap snapshots before/after repeated screen navigation to catch retained listeners/closures, and check native Allocations/LeakCanary for unfreed media/image buffers.
- **Android release hardening:** enable R8 full shrinking + resource shrinking (`enableProguardInReleaseBuilds`) and verify **Android 16 KB page-size alignment** for all bundled `.so` native libraries (mandatory on Google Play Android 15+/16 devices).
- **Bundle audits:** eliminate barrel re-exports in internal packages, enable tree shaking, and verify native asset compression (WebP/AVIF for large bitmaps).
