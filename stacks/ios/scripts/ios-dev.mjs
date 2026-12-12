#!/usr/bin/env node
// @sv-version: 1.1.0
/**
 * iOS / SwiftUI dev automation runner (iPhone Simulator + SwiftPM).
 * Auto-detects .xcworkspace, .xcodeproj, or Package.swift and selects a booted
 * or newest available iPhone Simulator via `xcrun simctl`.
 *
 * Usage:
 *   node scripts/ios-dev.mjs build
 *   node scripts/ios-dev.mjs test
 *   node scripts/ios-dev.mjs run
 *   node scripts/ios-dev.mjs lint
 *   node scripts/ios-dev.mjs format
 *   node scripts/ios-dev.mjs simulators
 *
 * Optional env overrides:
 *   XCODE_SCHEME     Override detected Xcode scheme
 *   IOS_SIMULATOR    Preferred simulator name or UDID (e.g. "iPhone 16 Pro")
 *   IOS_DESTINATION  Full xcodebuild -destination string
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const cmd = (process.argv[2] || 'build').toLowerCase();
const root = process.argv[3] ? resolve(process.cwd(), process.argv[3]) : process.cwd();

function hasBin(bin) {
  try {
    execFileSync('which', [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function run(bin, args) {
  execFileSync(bin, args, { cwd: root, stdio: 'inherit' });
}

function detectXcodeEntry() {
  const entries = readdirSync(root);
  const ws = entries.find((e) => e.endsWith('.xcworkspace'));
  if (ws) return { flag: '-workspace', path: ws };
  const proj = entries.find((e) => e.endsWith('.xcodeproj'));
  if (proj) return { flag: '-project', path: proj };
  return null;
}

function detectScheme(entry) {
  if (process.env.XCODE_SCHEME) return process.env.XCODE_SCHEME;
  const raw = execFileSync('xcodebuild', ['-list', '-json', entry.flag, entry.path], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(raw);
  const schemes = parsed.workspace?.schemes || parsed.project?.schemes || [];
  if (!schemes.length) {
    throw new Error(`No Xcode schemes found in ${entry.path}`);
  }
  return schemes[0];
}

function listAvailableIphoneSimulators() {
  const raw = execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(raw);
  const devices = parsed.devices || {};
  const list = [];
  for (const [runtime, entries] of Object.entries(devices)) {
    if (!/iOS/i.test(runtime) || !Array.isArray(entries)) continue;
    for (const dev of entries) {
      if (dev.isAvailable && /iPhone/i.test(String(dev.name || ''))) {
        list.push({
          runtime,
          name: String(dev.name),
          udid: String(dev.udid),
          state: String(dev.state || ''),
        });
      }
    }
  }
  const parseRuntimeVersion = (rt) => {
    const m = /SimRuntime\.iOS-(\d+)-(\d+)(?:-(.+))?$/i.exec(rt);
    if (!m) return { standard: 0, major: 0, minor: 0 };
    return {
      standard: m[3] ? 0 : 1,
      major: Number(m[1]),
      minor: Number(m[2]),
    };
  };
  const modelRank = (name) => {
    if (/iPhone\s+\d+\s+Pro$/i.test(name)) return 4;
    if (/iPhone\s+\d+\s+Pro\s+Max$/i.test(name)) return 3;
    if (/iPhone\s+\d+$/i.test(name)) return 2;
    return 1;
  };
  // Prefer booted standard iPhones, then standard iOS runtimes (newest first), then Pro/standard models.
  list.sort((a, b) => {
    const ra = parseRuntimeVersion(a.runtime);
    const rb = parseRuntimeVersion(b.runtime);
    const bootedDiff = (b.state === 'Booted' ? 1 : 0) - (a.state === 'Booted' ? 1 : 0);
    if (bootedDiff !== 0) return bootedDiff;
    if (rb.standard !== ra.standard) return rb.standard - ra.standard;
    if (rb.major !== ra.major) return rb.major - ra.major;
    if (rb.minor !== ra.minor) return rb.minor - ra.minor;
    const rankDiff = modelRank(b.name) - modelRank(a.name);
    if (rankDiff !== 0) return rankDiff;
    return b.name.localeCompare(a.name, undefined, { numeric: true });
  });
  return list;
}

function pickSimulator() {
  const sims = listAvailableIphoneSimulators();
  if (!sims.length) {
    throw new Error(
      'No available iPhone Simulator found. Install one with: xcodebuild -downloadPlatform iOS'
    );
  }
  const wanted = (process.env.IOS_SIMULATOR || '').trim();
  if (wanted) {
    const exact = sims.find(
      (s) => s.udid.toLowerCase() === wanted.toLowerCase() || s.name.toLowerCase() === wanted.toLowerCase()
    );
    if (exact) return exact;
    const partial = sims.find((s) => s.name.toLowerCase().includes(wanted.toLowerCase()));
    if (partial) return partial;
    throw new Error(`Requested IOS_SIMULATOR "${wanted}" not found among available iPhone simulators.`);
  }
  return sims[0];
}

function readBundleId(appPath) {
  const plist = join(appPath, 'Info.plist');
  const out = execFileSync(
    '/usr/libexec/PlistBuddy',
    ['-c', 'Print :CFBundleIdentifier', plist],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  return out.trim();
}

if (cmd === 'simulators') {
  const sims = listAvailableIphoneSimulators();
  if (!sims.length) {
    console.log('No available iPhone Simulators found. Run: xcodebuild -downloadPlatform iOS');
    process.exit(1);
  }
  for (const s of sims) {
    console.log(`${s.state === 'Booted' ? '*' : ' '} ${s.name} (${s.udid}) — ${s.runtime}`);
  }
  process.exit(0);
}

if (cmd === 'lint') {
  if (hasBin('swiftlint')) {
    run('swiftlint', ['lint', '--quiet']);
  } else if (hasBin('swift-format')) {
    run('swift-format', ['lint', '--recursive', '.']);
  } else {
    console.log('ios-dev: neither swiftlint nor swift-format installed — skipping lint');
  }
  process.exit(0);
}

if (cmd === 'format') {
  if (hasBin('swift-format')) {
    run('swift-format', ['format', '--in-place', '--recursive', '.']);
  } else if (hasBin('swiftformat')) {
    run('swiftformat', ['.']);
  } else {
    console.log('ios-dev: neither swift-format nor swiftformat installed — skipping format');
  }
  process.exit(0);
}

const xcodeEntry = detectXcodeEntry();
const isSwiftPkg = existsSync(join(root, 'Package.swift'));

if (!xcodeEntry && isSwiftPkg) {
  if (cmd === 'test') {
    run('swift', ['test']);
  } else if (cmd === 'run') {
    run('swift', ['run']);
  } else {
    run('swift', ['build']);
  }
  process.exit(0);
}

if (!xcodeEntry) {
  console.error('ios-dev: no .xcworkspace, .xcodeproj, or Package.swift found in project root');
  process.exit(1);
}

const scheme = detectScheme(xcodeEntry);
const sim = process.env.IOS_DESTINATION ? null : pickSimulator();
const destination = process.env.IOS_DESTINATION || `platform=iOS Simulator,id=${sim.udid}`;
const derived = join(root, '.build-xcode-ios');
const baseArgs = [
  xcodeEntry.flag,
  xcodeEntry.path,
  '-scheme',
  scheme,
  '-destination',
  destination,
  '-derivedDataPath',
  derived,
];

if (cmd === 'test') {
  run('xcodebuild', [...baseArgs, 'CODE_SIGNING_ALLOWED=NO', 'test']);
} else if (cmd === 'run') {
  if (!sim) {
    throw new Error('ios-dev run requires a simulator UDID (unset IOS_DESTINATION or set IOS_SIMULATOR)');
  }
  if (sim.state !== 'Booted') {
    try {
      run('xcrun', ['simctl', 'boot', sim.udid]);
    } catch {
      // Simulator may already be booting/booted.
    }
  }
  run('open', ['-a', 'Simulator']);
  run('xcodebuild', [...baseArgs, '-configuration', 'Debug', 'CODE_SIGNING_ALLOWED=NO', 'build']);
  const debugDir = join(derived, 'Build', 'Products', 'Debug-iphonesimulator');
  const appName = existsSync(debugDir)
    ? readdirSync(debugDir).find((e) => e.endsWith('.app'))
    : null;
  if (!appName) {
    throw new Error(`Built .app not found under ${debugDir}`);
  }
  const appPath = join(debugDir, appName);
  const bundleId = readBundleId(appPath);
  run('xcrun', ['simctl', 'install', sim.udid, appPath]);
  run('xcrun', ['simctl', 'launch', sim.udid, bundleId]);
} else {
  run('xcodebuild', [...baseArgs, '-configuration', 'Debug', 'CODE_SIGNING_ALLOWED=NO', 'build']);
}
