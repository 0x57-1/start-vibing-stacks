/**
 * Start Vibing Stacks — Project Detector
 *
 * Auto-detects project stack by scanning for known files.
 * Also detects .cursorrules, CLAUDE.md, and git presence.
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import type { DetectionResult } from './types.js';

interface StackSignature {
  id: string;
  files: string[];
  weight: number;
  reason: string;
}

const STACK_SIGNATURES: StackSignature[] = [
  // PHP
  { id: 'php', files: ['composer.json'], weight: 90, reason: 'composer.json detected' },
  { id: 'php', files: ['index.php'], weight: 60, reason: 'index.php detected' },
  { id: 'php', files: ['artisan'], weight: 95, reason: 'Laravel artisan detected' },
  { id: 'php', files: ['public/index.php'], weight: 70, reason: 'public/index.php detected' },
  { id: 'php', files: ['.php-version'], weight: 80, reason: '.php-version detected' },

  // Node.js / TypeScript
  { id: 'nodejs', files: ['package.json'], weight: 80, reason: 'package.json detected' },
  { id: 'nodejs', files: ['tsconfig.json'], weight: 85, reason: 'tsconfig.json detected' },
  { id: 'nodejs', files: ['bun.lockb'], weight: 90, reason: 'Bun lockfile detected' },
  { id: 'nodejs', files: ['next.config.js'], weight: 95, reason: 'Next.js config detected' },
  { id: 'nodejs', files: ['next.config.ts'], weight: 95, reason: 'Next.js TS config detected' },
  { id: 'nodejs', files: ['next.config.mjs'], weight: 95, reason: 'Next.js config detected' },
  { id: 'nodejs', files: ['angular.json'], weight: 95, reason: 'Angular workspace detected' },

  // macOS / Swift
  { id: 'macos', files: ['Package.swift'], weight: 85, reason: 'Swift Package.swift detected' },

  // Python
  { id: 'python', files: ['requirements.txt'], weight: 80, reason: 'requirements.txt detected' },
  { id: 'python', files: ['pyproject.toml'], weight: 90, reason: 'pyproject.toml detected' },
  { id: 'python', files: ['Pipfile'], weight: 85, reason: 'Pipfile detected' },
  { id: 'python', files: ['setup.py'], weight: 75, reason: 'setup.py detected' },

  // Rust Native (Cargo Workspace / Tokio / Axum / Tauri v2)
  { id: 'rust', files: ['Cargo.toml'], weight: 95, reason: 'Cargo.toml detected' },
  { id: 'rust', files: ['src-tauri/Cargo.toml'], weight: 96, reason: 'Tauri v2 src-tauri/Cargo.toml detected' },
  { id: 'rust', files: ['src-tauri/tauri.conf.json'], weight: 4, reason: 'Tauri v2 config detected' },
  { id: 'rust', files: ['src-tauri/Cargo.lock'], weight: 20, reason: 'src-tauri/Cargo.lock detected' },
  { id: 'rust', files: ['Cargo.lock'], weight: 90, reason: 'Cargo.lock detected' },
  { id: 'rust', files: ['rust-toolchain.toml'], weight: 85, reason: 'rust-toolchain.toml detected' },

  // React Native / Expo — score above generic package.json so empty-ish Expo wins
  { id: 'react-native', files: ['app.json'], weight: 70, reason: 'app.json detected' },
  { id: 'react-native', files: ['app.config.ts'], weight: 90, reason: 'Expo app.config.ts detected' },
  { id: 'react-native', files: ['app.config.js'], weight: 88, reason: 'Expo app.config.js detected' },

];

export function detectProject(projectDir: string): DetectionResult {
  const result: DetectionResult = {
    files: [],
    stacks: [],
    hasCursorRules: false,
    hasClaudeMd: false,
    hasGit: false,
  };

  // Scan top-level files
  try {
    result.files = readdirSync(projectDir);
  } catch {
    return result;
  }

  // Check for Cursor IDE rules
  result.hasCursorRules =
    existsSync(join(projectDir, '.cursorrules')) ||
    existsSync(join(projectDir, '.cursor', 'rules'));

  // Check for existing CLAUDE.md
  result.hasClaudeMd = existsSync(join(projectDir, 'CLAUDE.md'));

  // Check for git
  result.hasGit = existsSync(join(projectDir, '.git'));

  let rnPkgBoost: { confidence: number; reasons: string[] } | null = null;
  const pkgPath = join(projectDir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      if (deps['expo'] || deps['react-native'] || deps['expo-router']) {
        rnPkgBoost = {
          confidence: 96,
          reasons: [
            deps['expo']
              ? 'package.json#expo'
              : deps['expo-router']
                ? 'package.json#expo-router'
                : 'package.json#react-native',
          ],
        };
      }
    } catch {
      /* ignore */
    }
  }

  // Score each stack
  const stackScores = new Map<string, { confidence: number; reasons: string[] }>();

  for (const sig of STACK_SIGNATURES) {
    const allExist = sig.files.every((f) => existsSync(join(projectDir, f)));
    if (allExist) {
      const existing = stackScores.get(sig.id) || { confidence: 0, reasons: [] };
      existing.confidence = Math.min(100, existing.confidence + sig.weight);
      existing.reasons.push(sig.reason);
      stackScores.set(sig.id, existing);
    }
  }

  const topNames = result.files;
  const xcodeProjs = topNames.filter((n) => n.endsWith('.xcodeproj'));
  const hasXcode = xcodeProjs.length > 0 || topNames.some((n) => n.endsWith('.xcworkspace'));
  if (hasXcode) {
    let sawIos = false;
    let sawMacos = false;
    for (const proj of xcodeProjs) {
      const pbx = join(projectDir, proj, 'project.pbxproj');
      if (!existsSync(pbx)) continue;
      try {
        const content = readFileSync(pbx, 'utf8');
        if (
          /\bSDKROOT\s*=\s*iphoneos\b/i.test(content) ||
          /\bIPHONEOS_DEPLOYMENT_TARGET\s*=/.test(content) ||
          /\bTARGETED_DEVICE_FAMILY\s*=/.test(content) ||
          /\bSUPPORTED_PLATFORMS\b[^\n]*iphone/i.test(content)
        ) {
          sawIos = true;
        }
        if (
          /\bSDKROOT\s*=\s*macosx\b/i.test(content) ||
          /\bMACOSX_DEPLOYMENT_TARGET\s*=/.test(content) ||
          /\bSUPPORTED_PLATFORMS\b[^\n]*macosx/i.test(content)
        ) {
          sawMacos = true;
        }
      } catch {
        /* ignore */
      }
    }
    if (sawIos && !sawMacos) {
      const existing = stackScores.get('ios') || { confidence: 0, reasons: [] };
      existing.confidence = Math.min(100, existing.confidence + 96);
      existing.reasons.push('.xcodeproj (iOS SDKROOT/target)');
      stackScores.set('ios', existing);
    } else if (sawIos && sawMacos) {
      const existingIos = stackScores.get('ios') || { confidence: 0, reasons: [] };
      existingIos.confidence = Math.min(100, existingIos.confidence + 94);
      existingIos.reasons.push('.xcodeproj (iOS + macOS multiplatform)');
      stackScores.set('ios', existingIos);
      const existingMac = stackScores.get('macos') || { confidence: 0, reasons: [] };
      existingMac.confidence = Math.min(100, existingMac.confidence + 93);
      existingMac.reasons.push('.xcodeproj (iOS + macOS multiplatform)');
      stackScores.set('macos', existingMac);
    } else {
      const existing = stackScores.get('macos') || { confidence: 0, reasons: [] };
      existing.confidence = Math.min(100, existing.confidence + 94);
      existing.reasons.push('.xcodeproj or .xcworkspace');
      stackScores.set('macos', existing);
    }
  } else if (existsSync(join(projectDir, 'project.yml'))) {
    try {
      const yml = readFileSync(join(projectDir, 'project.yml'), 'utf8');
      if (/\bplatform:\s*iOS\b/i.test(yml) || /\biOS:\s*["']?\d/i.test(yml)) {
        const existing = stackScores.get('ios') || { confidence: 0, reasons: [] };
        existing.confidence = Math.min(100, existing.confidence + 92);
        existing.reasons.push('XcodeGen project.yml (iOS)');
        stackScores.set('ios', existing);
      } else if (/\bplatform:\s*macOS\b/i.test(yml)) {
        const existing = stackScores.get('macos') || { confidence: 0, reasons: [] };
        existing.confidence = Math.min(100, existing.confidence + 92);
        existing.reasons.push('XcodeGen project.yml (macOS)');
        stackScores.set('macos', existing);
      }
    } catch {
      /* ignore */
    }
  } else if (existsSync(join(projectDir, 'Podfile')) && !rnPkgBoost) {
    const existing = stackScores.get('ios') || { confidence: 0, reasons: [] };
    existing.confidence = Math.min(100, existing.confidence + 88);
    existing.reasons.push('CocoaPods Podfile detected');
    stackScores.set('ios', existing);
  }

  // Android Native (Kotlin / Jetpack Compose) — ignore React Native projects that have an android/ subfolder
  if (!rnPkgBoost) {
    const androidManifest =
      existsSync(join(projectDir, 'app', 'src', 'main', 'AndroidManifest.xml')) ||
      existsSync(join(projectDir, 'AndroidManifest.xml'));
    const appGradle =
      existsSync(join(projectDir, 'app', 'build.gradle.kts')) ||
      existsSync(join(projectDir, 'app', 'build.gradle'));
    let rootGradleAndroid = false;
    for (const gf of ['build.gradle.kts', 'build.gradle', 'settings.gradle.kts', 'settings.gradle']) {
      const gp = join(projectDir, gf);
      if (!existsSync(gp)) continue;
      try {
        const txt = readFileSync(gp, 'utf8');
        if (/com\.android\.(application|library)|androidx\.compose|android\s*\{/i.test(txt)) {
          rootGradleAndroid = true;
          break;
        }
      } catch {
        /* ignore */
      }
    }
    if (androidManifest || appGradle || rootGradleAndroid) {
      const existing = stackScores.get('android') || { confidence: 0, reasons: [] };
      const reasons: string[] = [];
      if (androidManifest) reasons.push('AndroidManifest.xml');
      if (appGradle) reasons.push('app/build.gradle(.kts)');
      if (rootGradleAndroid) reasons.push('Gradle Android plugin');
      existing.confidence = Math.min(100, existing.confidence + (androidManifest && appGradle ? 97 : 92));
      existing.reasons.push(...reasons);
      stackScores.set('android', existing);
    }
  }

  if (rnPkgBoost) {
    const existing = stackScores.get('react-native') || { confidence: 0, reasons: [] };
    existing.confidence = Math.min(100, existing.confidence + rnPkgBoost.confidence);
    existing.reasons.push(...rnPkgBoost.reasons);
    stackScores.set('react-native', existing);
  }

  // Convert to sorted array (break 100-100 ties in favor of native/non-generic stacks over nodejs, e.g. Tauri v2 + tsconfig.json)
  const TIE_PRIORITY: Record<string, number> = {
    rust: 10,
    ios: 9,
    android: 9,
    macos: 9,
    'react-native': 8,
    php: 7,
    python: 7,
    nodejs: 5,
  };
  result.stacks = Array.from(stackScores.entries())
    .map(([id, data]) => ({
      id,
      confidence: Math.min(100, data.confidence),
      reason: data.reasons.join(', '),
    }))
    .sort(
      (a, b) =>
        b.confidence - a.confidence ||
        (TIE_PRIORITY[b.id] ?? 0) - (TIE_PRIORITY[a.id] ?? 0)
    );

  return result;
}

/**
 * Detect framework within a PHP project
 */
export function detectPhpFramework(projectDir: string): string | null {
  if (existsSync(join(projectDir, 'artisan'))) {
    if (existsSync(join(projectDir, 'rr.yaml'))) return 'laravel-octane';
    return 'laravel';
  }
  return null;
}

/**
 * Detect framework within a Node.js project
 */
export function detectNodeFramework(projectDir: string): string | null {
  if (
    existsSync(join(projectDir, 'next.config.js')) ||
    existsSync(join(projectDir, 'next.config.ts')) ||
    existsSync(join(projectDir, 'next.config.mjs'))
  )
    return 'nextjs';
  if (existsSync(join(projectDir, 'angular.json'))) return 'angular';
  if (existsSync(join(projectDir, 'nuxt.config.ts')) || existsSync(join(projectDir, 'nuxt.config.js'))) return 'nuxt';
  if (existsSync(join(projectDir, 'astro.config.mjs')) || existsSync(join(projectDir, 'astro.config.ts'))) return 'astro';
  if (existsSync(join(projectDir, 'svelte.config.js')) || existsSync(join(projectDir, 'svelte.config.ts'))) return 'sveltekit';

  const pkgPath = join(projectDir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (deps['@angular/core']) return 'angular';
      if (deps['nuxt']) return 'nuxt';
      if (deps['@sveltejs/kit']) return 'sveltekit';
      if (deps['hono']) return 'hono';
      if (deps['fastify']) return 'fastify';
      if (deps['express']) return 'express';
    } catch {
      // ignore parse errors
    }
  }

  return null;
}

/** Detect web/native frontend track from project dependencies & markers. */
export function detectFrontend(projectDir: string, stack?: string): string | null {
  if (stack === 'react-native') return 'native';
  if (stack === 'macos' || stack === 'ios' || stack === 'android') return 'none';
  if (stack === 'rust') {
    const cargoText = readRustManifests(projectDir).toLowerCase();
    const isTauri =
      existsSync(join(projectDir, 'src-tauri', 'tauri.conf.json')) ||
      existsSync(join(projectDir, 'src-tauri', 'Cargo.toml')) ||
      existsSync(join(projectDir, 'tauri.conf.json')) ||
      /\btauri\b/.test(cargoText);
    if (isTauri) {
      return 'tauri-v2';
    }
    if (/\bratatui\b/.test(cargoText)) return 'ratatui';
    if (existsSync(join(projectDir, 'angular.json'))) return 'angular';
    const pkgPath = join(projectDir, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
        if (deps['@angular/core']) return 'angular';
        if (deps['react']) return 'react';
        if (deps['vue'] || deps['nuxt']) return 'vue';
        if (deps['svelte'] || deps['@sveltejs/kit']) return 'svelte';
      } catch {
        /* ignore */
      }
    }
    return 'none';
  }
  if (existsSync(join(projectDir, 'angular.json'))) return 'angular';
  if (existsSync(join(projectDir, 'nuxt.config.ts')) || existsSync(join(projectDir, 'nuxt.config.js'))) return 'vue';
  if (existsSync(join(projectDir, 'svelte.config.js')) || existsSync(join(projectDir, 'svelte.config.ts'))) return 'svelte';

  const pkgPath = join(projectDir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      if (deps['@angular/core']) return 'angular';
      if (deps['@inertiajs/react']) return 'react-inertia';
      if (deps['react']) return stack === 'php' ? 'react-api' : 'react-tailwind';
      if (deps['vue'] || deps['nuxt']) return 'vue';
      if (deps['svelte'] || deps['@sveltejs/kit']) return 'svelte';
    } catch {
      // ignore parse errors
    }
  }
  return null;
}

export function detectPythonFramework(projectDir: string): string | null {
  if (existsSync(join(projectDir, 'manage.py'))) return 'django';

  for (const reqFile of ['requirements.txt', 'pyproject.toml', 'Pipfile']) {
    const filePath = join(projectDir, reqFile);
    if (existsSync(filePath)) {
      const content = readFileSync(filePath, 'utf8').toLowerCase();
      if (content.includes('fastapi')) return 'fastapi';
      if (content.includes('flask')) return 'flask';
    }
  }

  // If Python project detected but no web framework, suggest scripts
  if (
    existsSync(join(projectDir, 'main.py')) &&
    !existsSync(join(projectDir, 'app', 'main.py'))
  ) {
    return 'scripts';
  }

  return null;
}

/** App kind inside a React Native / Expo project. */
export function detectReactNativeFramework(projectDir: string): string | null {
  if (existsSync(join(projectDir, 'app', '(auth)', 'login.tsx'))) return 'expo-auth-panel';
  if (existsSync(join(projectDir, 'app', '(tabs)', '_layout.tsx'))) return 'expo-tabs';
  if (
    existsSync(join(projectDir, 'android', 'app', 'build.gradle')) &&
    !existsSync(join(projectDir, 'app.json')) &&
    !existsSync(join(projectDir, 'app.config.ts'))
  ) {
    return 'bare';
  }
  if (
    existsSync(join(projectDir, 'app', '_layout.tsx')) ||
    existsSync(join(projectDir, 'app.json')) ||
    existsSync(join(projectDir, 'app.config.ts'))
  ) {
    return 'expo-blank';
  }
  return null;
}

function readRustManifests(projectDir: string): string {
  const tomls: string[] = [];
  for (const rel of ['Cargo.toml', join('src-tauri', 'Cargo.toml')]) {
    const p = join(projectDir, rel);
    if (!existsSync(p)) continue;
    try {
      tomls.push(readFileSync(p, 'utf8'));
    } catch {
      /* ignore */
    }
  }
  for (const sub of ['crates', 'apps', 'packages']) {
    const dir = join(projectDir, sub);
    if (!existsSync(dir)) continue;
    try {
      for (const entry of readdirSync(dir)) {
        const memberCargo = join(dir, entry, 'Cargo.toml');
        if (existsSync(memberCargo)) {
          try {
            tomls.push(readFileSync(memberCargo, 'utf8'));
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* ignore */
    }
  }
  return tomls.join('\n');
}

/** Detect which web UI framework skills directory backs a Tauri v2 frontend (defaults to react). */
export function detectTauriWebSkillsDir(projectDir: string): string {
  if (existsSync(join(projectDir, 'angular.json'))) return 'angular';
  if (existsSync(join(projectDir, 'nuxt.config.ts')) || existsSync(join(projectDir, 'nuxt.config.js'))) return 'vue';
  if (existsSync(join(projectDir, 'svelte.config.js')) || existsSync(join(projectDir, 'svelte.config.ts'))) return 'svelte';
  const pkgPath = join(projectDir, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      if (deps['@angular/core']) return 'angular';
      if (deps['vue'] || deps['nuxt']) return 'vue';
      if (deps['svelte'] || deps['@sveltejs/kit']) return 'svelte';
      if (deps['react']) return 'react';
    } catch {
      /* ignore */
    }
  }
  return 'react';
}

/** Detect framework / workspace architecture within a Rust project. */
export function detectRustFramework(projectDir: string): string | null {
  const rootCargo = join(projectDir, 'Cargo.toml');
  let rootContent = '';
  if (existsSync(rootCargo)) {
    try {
      rootContent = readFileSync(rootCargo, 'utf8');
    } catch {
      /* ignore */
    }
  }
  const combined = readRustManifests(projectDir).toLowerCase();
  if (
    existsSync(join(projectDir, 'src-tauri', 'tauri.conf.json')) ||
    existsSync(join(projectDir, 'src-tauri', 'Cargo.toml')) ||
    existsSync(join(projectDir, 'tauri.conf.json')) ||
    /\btauri\b/.test(combined)
  ) {
    return 'tauri-v2';
  }
  if (/\baxum\b/.test(combined)) return 'axum';
  if (/\bactix-web\b/.test(combined)) return 'actix';
  if (/\btonic\b/.test(combined)) return 'tonic';
  if (/\bratatui\b/.test(combined)) return 'cli-tui';
  if (/\[workspace\]/.test(rootContent) || existsSync(join(projectDir, 'xtask', 'Cargo.toml'))) {
    return 'workspace-daemon';
  }
  if (/\bclap\b/.test(combined)) return 'cli-tui';
  return null;
}
