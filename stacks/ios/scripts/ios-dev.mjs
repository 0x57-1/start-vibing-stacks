#!/usr/bin/env node
// @sv-version: 1.2.0
/**
 * iOS / SwiftUI dev automation runner (iPhone Simulator, Connected Physical iPhone & SwiftPM).
 * Auto-detects .xcworkspace, .xcodeproj, or Package.swift, selects a booted/newest iPhone
 * Simulator via `xcrun simctl`, and drives connected physical iPhones/iPads via `xcrun devicectl`.
 *
 * Simulator usage:
 *   node scripts/ios-dev.mjs simulators                  # list available iPhone simulators
 *   node scripts/ios-dev.mjs build                       # Debug build for iPhone Simulator
 *   node scripts/ios-dev.mjs test                        # Run unit + XCUITest on iPhone Simulator
 *   node scripts/ios-dev.mjs run                         # Boot Simulator, build, install & launch
 *
 * Physical iPhone/iPad usage (USB or paired Wi-Fi, Developer Mode ON, device unlocked):
 *   node scripts/ios-dev.mjs devices                     # list paired/connected physical iOS devices
 *   node scripts/ios-dev.mjs device-build                # Signed Debug build for physical iPhone
 *   node scripts/ios-dev.mjs device-run [--console]      # Build, install & launch on iPhone (live logs with --console)
 *   node scripts/ios-dev.mjs device-test                 # Run unit + XCUITest directly on connected iPhone
 *   node scripts/ios-dev.mjs device-screenshot [out.png] # Capture live screenshot from connected iPhone
 *
 * Utilities:
 *   node scripts/ios-dev.mjs lint
 *   node scripts/ios-dev.mjs format
 *
 * Optional env overrides:
 *   XCODE_SCHEME     Override detected Xcode scheme
 *   IOS_SIMULATOR    Preferred simulator name or UDID (e.g. "iPhone 17 Pro")
 *   IOS_DEVICE       Preferred physical device name, UDID, or CoreDevice UUID
 *   IOS_DESTINATION  Full xcodebuild -destination string
 *   IOS_CONSOLE      Set to "1" to stream live stdout on device-run
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const rawArgs = process.argv.slice(2);
const cmd = (rawArgs[0] || 'build').toLowerCase();
const flags = new Set(rawArgs.slice(1).filter((a) => a.startsWith('--')));
const positionals = rawArgs.slice(1).filter((a) => !a.startsWith('--'));
const root =
  cmd === 'device-screenshot'
    ? process.cwd()
    : positionals[0]
      ? resolve(process.cwd(), positionals[0])
      : process.cwd();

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

function listPhysicalIosDevices() {
  const tmpJson = join(tmpdir(), `svs-devicectl-${process.pid}-${Date.now()}.json`);
  try {
    execFileSync('xcrun', ['devicectl', 'list', 'devices', '--json-output', tmpJson], {
      cwd: root,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const parsed = JSON.parse(readFileSync(tmpJson, 'utf8'));
    const rawDevices = parsed?.result?.devices || [];
    const list = [];
    const readOsVersion = (v, fallback) => {
      if (typeof v === 'string' && v) return v;
      if (v && typeof v === 'object' && typeof v.stringValue === 'string') return v.stringValue;
      return typeof fallback === 'string' ? fallback : '';
    };
    const readDevMode = (v, fallback) => {
      if (typeof v === 'string' && v) return v;
      if (v && typeof v === 'object') {
        const keys = Object.keys(v);
        if (keys.length === 1) return keys[0];
      }
      return typeof fallback === 'string' && fallback ? fallback : 'unknown';
    };
    for (const d of rawDevices) {
      const hw = d.properties?.hardware || d.hardwareProperties || {};
      const conn = d.properties?.connection || d.connectionProperties || {};
      const sw = d.properties?.software || d.deviceProperties || {};
      const st = d.properties?.state || d.deviceProperties || {};
      const reality = String(hw.reality || '').toLowerCase();
      const platform = String(hw.platform || '').toLowerCase();
      const deviceType = String(hw.deviceType || '');
      if (reality !== 'physical') continue;
      if (platform && platform !== 'ios' && !/iPhone|iPad/i.test(deviceType)) continue;
      const state = String(conn.state || conn.tunnelState || 'unknown').toLowerCase();
      const udid = String(hw.udid || d.identifier || '');
      if (!udid) continue;
      list.push({
        name: String(st.name || d.deviceProperties?.name || deviceType || 'iOS Device'),
        model: String(hw.marketingName || hw.productType || deviceType || 'iOS'),
        deviceType,
        udid,
        identifier: String(d.identifier || udid),
        osVersion: readOsVersion(sw.osVersionNumber, d.deviceProperties?.osVersionNumber),
        state,
        connected: state === 'connected' || state === 'available',
        transport: String(conn.transportType || ''),
        developerMode: readDevMode(st.developerModeStatus, d.deviceProperties?.developerModeStatus),
      });
    }
    // Prefer connected wired iPhones first, then connected iPads, then paired offline devices.
    list.sort((a, b) => {
      const connDiff = (b.connected ? 1 : 0) - (a.connected ? 1 : 0);
      if (connDiff !== 0) return connDiff;
      const wiredDiff = (b.transport === 'wired' ? 1 : 0) - (a.transport === 'wired' ? 1 : 0);
      if (wiredDiff !== 0) return wiredDiff;
      const phoneDiff = (/iPhone/i.test(b.deviceType) ? 1 : 0) - (/iPhone/i.test(a.deviceType) ? 1 : 0);
      if (phoneDiff !== 0) return phoneDiff;
      return a.name.localeCompare(b.name);
    });
    return list;
  } finally {
    rmSync(tmpJson, { force: true });
  }
}

function pickPhysicalDevice() {
  const devices = listPhysicalIosDevices();
  const wanted = (process.env.IOS_DEVICE || '').trim();
  if (wanted) {
    const q = wanted.toLowerCase();
    const match =
      devices.find(
        (d) =>
          d.udid.toLowerCase() === q ||
          d.identifier.toLowerCase() === q ||
          d.name.toLowerCase() === q
      ) || devices.find((d) => d.name.toLowerCase().includes(q) || d.model.toLowerCase().includes(q));
    if (!match) {
      throw new Error(`Requested IOS_DEVICE "${wanted}" not found. Run: node scripts/ios-dev.mjs devices`);
    }
    if (!match.connected) {
      throw new Error(
        `Device "${match.name}" (${match.udid}) is currently ${match.state}. Connect via USB (or same Wi-Fi) and unlock it.`
      );
    }
    return match;
  }
  const connected = devices.find((d) => d.connected);
  if (!connected) {
    throw new Error(
      'No connected physical iPhone/iPad found. Connect via USB, unlock the device, trust this Mac, and enable Settings → Privacy & Security → Developer Mode.'
    );
  }
  return connected;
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

if (cmd === 'devices') {
  const devices = listPhysicalIosDevices();
  if (!devices.length) {
    console.log(
      'No physical iOS devices paired/connected. Connect an iPhone via USB, unlock it, and trust this Mac.'
    );
    process.exit(1);
  }
  for (const d of devices) {
    const ver = d.osVersion ? `iOS ${d.osVersion}` : 'iOS';
    const transport = d.transport ? `, ${d.transport}` : '';
    console.log(
      `${d.connected ? '*' : ' '} ${d.name} — ${d.model} (${ver}, ${d.state}${transport}, DevMode: ${d.developerMode}) [${d.udid}]`
    );
  }
  process.exit(0);
}

if (cmd === 'device-screenshot') {
  const dev = pickPhysicalDevice();
  const outPath = resolve(process.cwd(), positionals[0] || '/tmp/ios-device-screen.png');
  run('xcrun', [
    'devicectl',
    'device',
    'capture',
    'screenshot',
    '--device',
    dev.udid,
    '--destination',
    outPath,
  ]);
  console.log(`Saved screenshot from ${dev.name} (${dev.model}) -> ${outPath}`);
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

// Physical iPhone / iPad commands (signed Debug build + devicectl install/launch/test)
if (cmd === 'device-build' || cmd === 'device-run' || cmd === 'device-test') {
  const dev = pickPhysicalDevice();
  if (dev.developerMode && dev.developerMode !== 'enabled' && dev.developerMode !== 'unknown') {
    console.warn(
      `ios-dev: Developer Mode on "${dev.name}" is "${dev.developerMode}" — enable it in Settings → Privacy & Security → Developer Mode.`
    );
  }
  const deviceDest = process.env.IOS_DESTINATION || `platform=iOS,id=${dev.udid}`;
  const derivedDevice = join(root, '.build-xcode-ios-device');
  const deviceArgs = [
    xcodeEntry.flag,
    xcodeEntry.path,
    '-scheme',
    scheme,
    '-destination',
    deviceDest,
    '-derivedDataPath',
    derivedDevice,
    '-allowProvisioningUpdates',
  ];

  console.log(`ios-dev: targeting physical device ${dev.name} (${dev.model}, ${dev.udid})`);

  if (cmd === 'device-test') {
    run('xcodebuild', [...deviceArgs, 'test']);
    process.exit(0);
  }

  run('xcodebuild', [...deviceArgs, '-configuration', 'Debug', 'build']);
  if (cmd === 'device-build') {
    process.exit(0);
  }

  const debugDeviceDir = join(derivedDevice, 'Build', 'Products', 'Debug-iphoneos');
  const appName = existsSync(debugDeviceDir)
    ? readdirSync(debugDeviceDir).find((e) => e.endsWith('.app'))
    : null;
  if (!appName) {
    throw new Error(`Built physical .app not found under ${debugDeviceDir}`);
  }
  const appPath = join(debugDeviceDir, appName);
  const bundleId = readBundleId(appPath);
  run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', dev.udid, appPath]);

  const streamConsole =
    flags.has('--console') ||
    (process.env.IOS_CONSOLE || '').trim() === '1' ||
    (process.env.IOS_CONSOLE || '').trim().toLowerCase() === 'true';
  const launchArgs = [
    'devicectl',
    'device',
    'process',
    'launch',
    '--terminate-existing',
    '--device',
    dev.udid,
  ];
  if (streamConsole) launchArgs.push('--console');
  launchArgs.push(bundleId);
  run('xcrun', launchArgs);
  process.exit(0);
}

// iPhone Simulator commands (default)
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
