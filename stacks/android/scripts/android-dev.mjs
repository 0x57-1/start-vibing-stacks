#!/usr/bin/env node
// @sv-version: 1.0.0
/**
 * Android / Kotlin dev automation runner (Gradle wrapper + adb + emulator).
 *
 * Usage:
 *   node scripts/android-dev.mjs build
 *   node scripts/android-dev.mjs test
 *   node scripts/android-dev.mjs instrumented
 *   node scripts/android-dev.mjs lint
 *   node scripts/android-dev.mjs format
 *   node scripts/android-dev.mjs emulators
 *   node scripts/android-dev.mjs run
 *   node scripts/android-dev.mjs <command> [project-root]
 *
 * Optional env overrides:
 *   ANDROID_SERIAL              adb device serial to install and launch on
 *   ANDROID_AVD                 AVD name to boot when that emulator is offline
 *   ANDROID_HOME / ANDROID_SDK_ROOT   SDK root used to locate adb and emulator
 */
import { execFileSync, spawn } from 'node:child_process';
import { accessSync, constants, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const cmd = (process.argv[2] || 'build').toLowerCase();
const root = process.argv[3] ? resolve(process.cwd(), process.argv[3]) : process.cwd();

const SKIP_DIRS = new Set(['.git', '.gradle', 'build', '.idea', 'node_modules', '.claude']);
const BOOT_TIMEOUT_MS = 180000;

function hasBin(bin) {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  try {
    execFileSync(checker, [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function run(bin, args, env) {
  execFileSync(bin, args, { cwd: root, stdio: 'inherit', env: env || process.env });
}

function runCapture(bin, args) {
  return execFileSync(bin, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function sdkHome() {
  return process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';
}

function findSdkTool(name) {
  const home = sdkHome();
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const subdir = name === 'adb' ? 'platform-tools' : 'emulator';
  if (home) {
    const full = join(home, subdir, exe);
    if (existsSync(full)) return full;
  }
  if (hasBin(exe)) return exe;
  if (hasBin(name)) return name;
  return '';
}

function requireTool(name) {
  const found = findSdkTool(name);
  if (found) return found;
  const pkg = name === 'adb' ? 'platform-tools' : 'the Android emulator package';
  throw new Error(`android-dev: ${name} not found. Install ${pkg} or set ANDROID_HOME.`);
}

function canExecute(file) {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function runGradle(tasks, extraEnv) {
  const env = extraEnv ? { ...process.env, ...extraEnv } : process.env;
  const isWin = process.platform === 'win32';
  const wrapperName = isWin ? 'gradlew.bat' : 'gradlew';
  const wrapper = join(root, wrapperName);
  if (existsSync(wrapper)) {
    if (isWin) {
      execFileSync(wrapper, tasks, { cwd: root, stdio: 'inherit', env, shell: true });
      return;
    }
    if (canExecute(wrapper)) {
      execFileSync(wrapper, tasks, { cwd: root, stdio: 'inherit', env });
    } else {
      execFileSync('sh', [wrapper, ...tasks], { cwd: root, stdio: 'inherit', env });
    }
    return;
  }
  if (!hasBin('gradle')) {
    throw new Error('android-dev: no Gradle wrapper (gradlew / gradlew.bat) and gradle is not on PATH');
  }
  execFileSync('gradle', tasks, { cwd: root, stdio: 'inherit', env });
}

function walkFiles(dir, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const ent of entries) {
    if (SKIP_DIRS.has(ent.name) || ent.isSymbolicLink()) continue;
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(p, acc);
    else acc.push(p);
  }
  return acc;
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

let gradleTextCache;
function gradleText() {
  if (gradleTextCache !== undefined) return gradleTextCache;
  const parts = [];
  for (const file of walkFiles(root)) {
    if (file.endsWith('.gradle') || file.endsWith('.gradle.kts')) parts.push(readText(file));
  }
  gradleTextCache = parts.join('\n');
  return gradleTextCache;
}

function declaresKtlint(text) {
  // Plugin ids are dotted (org.jlleitschuh.gradle.ktlint), so a leading dot still counts.
  return /(?:^|[^\w])ktlint(?:Check|Format)?\b/.test(text);
}

function declaresDetekt(text) {
  return /(?:^|[^\w])detekt\b/.test(text);
}

function lintTask(text) {
  if (declaresKtlint(text)) return 'ktlintCheck';
  if (declaresDetekt(text)) return 'detekt';
  return 'lintDebug';
}

function listAdbDevices(adb) {
  const raw = runCapture(adb, ['devices']);
  const serials = [];
  for (const line of raw.split(/\r?\n/)) {
    const match = /^(\S+)\s+device$/.exec(line.trim());
    if (match) serials.push(match[1]);
  }
  return serials;
}

function listAvds(emulator) {
  const raw = runCapture(emulator, ['-list-avds']);
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function avdNameForSerial(adb, serial) {
  if (!serial.startsWith('emulator-')) return '';
  try {
    const out = runCapture(adb, ['-s', serial, 'emu', 'avd', 'name']);
    return out.split(/\r?\n/)[0].trim();
  } catch {
    return '';
  }
}

function bootCompleted(adb, serial) {
  try {
    const out = runCapture(adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed']);
    return out.trim() === '1';
  } catch {
    return false;
  }
}

function waitUntilBooted(adb, serial) {
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (bootCompleted(adb, serial)) return;
    sleepMs(1500);
  }
  throw new Error(`android-dev: device ${serial} did not finish booting`);
}

function bootAvd(emulator, name) {
  const args = ['-avd', name];
  if (process.env.CI) args.push('-no-window', '-no-audio', '-no-snapshot-save');
  const child = spawn(emulator, args, { cwd: root, stdio: 'ignore', detached: true });
  child.unref();
}

function waitForBootedAvd(adb, before, avd, wantedSerial) {
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    for (const serial of listAdbDevices(adb)) {
      const wanted = Boolean(wantedSerial) && serial === wantedSerial;
      const named = avdNameForSerial(adb, serial) === avd;
      const fresh = !before.has(serial);
      if (!wanted && !named && !fresh) continue;
      if (bootCompleted(adb, serial)) return serial;
    }
    sleepMs(1500);
  }
  return '';
}

function ensureDevice() {
  const adb = requireTool('adb');
  const wantedSerial = (process.env.ANDROID_SERIAL || '').trim();
  const wantedAvd = (process.env.ANDROID_AVD || '').trim();
  const online = listAdbDevices(adb);

  if (wantedSerial && online.includes(wantedSerial)) {
    waitUntilBooted(adb, wantedSerial);
    return { adb, serial: wantedSerial };
  }

  if (wantedAvd) {
    const running = online.find((serial) => avdNameForSerial(adb, serial) === wantedAvd);
    if (running) {
      waitUntilBooted(adb, running);
      return { adb, serial: running };
    }
  } else if (!wantedSerial && online.length > 0) {
    const serial = online[0];
    waitUntilBooted(adb, serial);
    return { adb, serial };
  }

  if (wantedSerial && !wantedAvd) {
    throw new Error(
      `android-dev: ANDROID_SERIAL "${wantedSerial}" is not online. Connect it or set ANDROID_AVD.`
    );
  }

  const emulator = requireTool('emulator');
  const avds = listAvds(emulator);
  const avd = wantedAvd || avds[0] || '';
  if (!avd) {
    throw new Error('android-dev: no AVDs found. Create one in Android Studio Device Manager.');
  }
  if (!avds.includes(avd)) {
    throw new Error(
      `android-dev: ANDROID_AVD "${avd}" not found. Available: ${avds.join(', ') || '(none)'}`
    );
  }

  console.log(`android-dev: booting AVD ${avd}`);
  bootAvd(emulator, avd);
  const serial = waitForBootedAvd(adb, new Set(online), avd, wantedSerial);
  if (!serial) throw new Error(`android-dev: timed out waiting for AVD "${avd}" to boot`);
  return { adb, serial };
}

function extractBlock(text, name) {
  const re = new RegExp(`(?:^|[^\\w.])${name}\\s*\\{`);
  const found = re.exec(text);
  if (!found) return '';
  const open = text.indexOf('{', found.index);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return '';
}

function literalId(value) {
  if (!value || value.includes('$') || value.includes('{')) return '';
  return value;
}

function applicationIdFromGradle(text) {
  const scope = extractBlock(text, 'defaultConfig');
  if (!scope) return '';
  const match = scope.match(/(?:^|[^\w.])applicationId\s*(?:=)?\s*\(?\s*["']([^"']+)["']/);
  const id = literalId(match ? match[1] : '');
  if (!id) return '';
  const debug = extractBlock(extractBlock(text, 'buildTypes'), 'debug');
  const suffixMatch = debug.match(
    /(?:^|[^\w.])applicationIdSuffix\s*(?:=)?\s*\(?\s*["']([^"']+)["']/
  );
  const suffix = literalId(suffixMatch ? suffixMatch[1] : '');
  return suffix ? `${id}${suffix}` : id;
}

function applicationIdFromManifest(text) {
  const match = text.match(/\bpackage\s*=\s*["']([^"']+)["']/);
  return literalId(match ? match[1] : '');
}

function detectApplicationId() {
  for (const rel of ['app/build.gradle.kts', 'app/build.gradle']) {
    const id = applicationIdFromGradle(readText(join(root, rel)));
    if (id) return id;
  }
  const gradleFiles = walkFiles(root)
    .filter((file) => file.endsWith('.gradle') || file.endsWith('.gradle.kts'))
    .sort((a, b) => relative(root, a).localeCompare(relative(root, b)));
  for (const file of gradleFiles) {
    const id = applicationIdFromGradle(readText(file));
    if (id) return id;
  }
  const manifestOrder = (file) => {
    const rel = relative(root, file).replace(/\\/g, '/');
    if (rel === 'app/src/main/AndroidManifest.xml') return 0;
    if (rel === 'AndroidManifest.xml') return 1;
    if (rel.endsWith('/src/main/AndroidManifest.xml')) return 2;
    if (/\/src\/[^/]*debug[^/]*\//i.test(rel)) return 4;
    return 3;
  };
  const manifests = walkFiles(root)
    .filter((file) => file.endsWith('AndroidManifest.xml'))
    .sort((a, b) => manifestOrder(a) - manifestOrder(b) || a.localeCompare(b));
  for (const file of manifests) {
    const id = applicationIdFromManifest(readText(file));
    if (id) return id;
  }
  throw new Error(
    'android-dev: could not detect applicationId from app/build.gradle.kts, app/build.gradle, or AndroidManifest.xml'
  );
}

try {
  if (cmd === 'emulators') {
    const adb = findSdkTool('adb');
    const emulator = findSdkTool('emulator');
    if (!adb && !emulator) {
      console.error(
        'android-dev: adb and emulator not found. Set ANDROID_HOME (or ANDROID_SDK_ROOT) to the Android SDK.'
      );
      process.exit(1);
    }
    if (adb) {
      console.log('Connected devices (adb devices):');
      run(adb, ['devices']);
    } else {
      console.log('android-dev: adb not found — skipping connected devices');
    }
    if (emulator) {
      console.log('Available AVDs (emulator -list-avds):');
      run(emulator, ['-list-avds']);
    } else {
      console.log('android-dev: emulator not found — skipping AVD list');
    }
    process.exit(0);
  }

  if (cmd === 'lint') {
    const task = lintTask(gradleText());
    console.log(`android-dev: lint via ${task}`);
    runGradle([task]);
    process.exit(0);
  }

  if (cmd === 'format') {
    if (declaresKtlint(gradleText())) {
      runGradle(['ktlintFormat']);
    } else {
      console.log('android-dev: ktlintFormat is not declared in Gradle build files — skipping format');
    }
    process.exit(0);
  }

  if (cmd === 'test') {
    runGradle(['testDebugUnitTest']);
    process.exit(0);
  }

  if (cmd === 'instrumented') {
    runGradle(['connectedDebugAndroidTest']);
    process.exit(0);
  }

  if (cmd === 'run') {
    const { adb, serial } = ensureDevice();
    console.log(`android-dev: using device ${serial}`);
    runGradle(['installDebug'], { ANDROID_SERIAL: serial });
    const appId = detectApplicationId();
    run(adb, [
      '-s',
      serial,
      'shell',
      'monkey',
      '-p',
      appId,
      '-c',
      'android.intent.category.LAUNCHER',
      '1',
    ]);
    process.exit(0);
  }

  if (cmd === 'build') {
    runGradle(['assembleDebug']);
    process.exit(0);
  }

  console.error(
    `android-dev: unknown command "${cmd}". Use build, test, instrumented, lint, format, emulators, or run.`
  );
  process.exit(1);
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  if (err && typeof err === 'object' && 'status' in err) throw err;
  console.error(message);
  process.exit(1);
}
