#!/usr/bin/env node
// @sv-version: 1.1.0
/**
 * Android / Kotlin dev automation runner (Gradle wrapper + adb + emulator + env doctor).
 *
 * Usage:
 *   node scripts/android-dev.mjs doctor               # check JDK 21, Android Studio, SDK, AVDs, adb & cloud-sync pitfalls
 *   node scripts/android-dev.mjs build                # ./gradlew assembleDebug
 *   node scripts/android-dev.mjs test                 # ./gradlew testDebugUnitTest
 *   node scripts/android-dev.mjs instrumented         # ./gradlew connectedDebugAndroidTest
 *   node scripts/android-dev.mjs lint                 # ktlintCheck / detekt / lintDebug
 *   node scripts/android-dev.mjs format               # ktlintFormat (when declared)
 *   node scripts/android-dev.mjs emulators            # list connected adb devices & available AVDs
 *   node scripts/android-dev.mjs run                  # boot AVD if needed, installDebug & launch app
 *   node scripts/android-dev.mjs screenshot [out.png] # capture live PNG from emulator/device via adb
 *   node scripts/android-dev.mjs logcat               # dump recent app-scoped logcat output
 *   node scripts/android-dev.mjs <command> [project-root]
 *
 * Optional env overrides:
 *   ANDROID_SERIAL              adb device serial to install and launch on
 *   ANDROID_AVD                 AVD name to boot when that emulator is offline
 *   ANDROID_HOME / ANDROID_SDK_ROOT   SDK root used to locate adb, emulator, and cmdline-tools
 */
import { execFileSync, spawn } from 'node:child_process';
import { accessSync, constants, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const rawArgs = process.argv.slice(2);
const cmd = (rawArgs[0] || 'build').toLowerCase();
const root =
  cmd === 'screenshot'
    ? process.cwd()
    : rawArgs[1]
      ? resolve(process.cwd(), rawArgs[1])
      : process.cwd();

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

function defaultSdkCandidates() {
  const home = process.env.HOME || process.env.USERPROFILE || homedir();
  if (process.platform === 'darwin') {
    return [join(home, 'Library', 'Android', 'sdk')];
  }
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    return [join(localApp, 'Android', 'Sdk')];
  }
  return [join(home, 'Android', 'Sdk'), join(home, 'Android', 'sdk')];
}

function sdkHome() {
  const envHome = (process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '').trim();
  if (envHome && existsSync(envHome)) return envHome;
  for (const candidate of defaultSdkCandidates()) {
    if (existsSync(candidate)) return candidate;
  }
  return envHome;
}

function findSdkTool(name) {
  const home = sdkHome();
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const subdirs =
    name === 'adb'
      ? ['platform-tools']
      : name === 'emulator'
        ? ['emulator']
        : [join('cmdline-tools', 'latest', 'bin'), join('cmdline-tools', 'bin')];
  if (home) {
    for (const subdir of subdirs) {
      const full = join(home, subdir, exe);
      if (existsSync(full)) return full;
    }
  }
  if (hasBin(exe)) return exe;
  if (hasBin(name)) return name;
  return '';
}

function requireTool(name) {
  const found = findSdkTool(name);
  if (found) return found;
  const pkg = name === 'adb' ? 'platform-tools' : 'the Android emulator package';
  throw new Error(
    `android-dev: ${name} not found. Install ${pkg} or set ANDROID_HOME (run \`node scripts/android-dev.mjs doctor\`).`
  );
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
  const home = sdkHome();
  const env = {
    ...process.env,
    ...(home && !process.env.ANDROID_HOME ? { ANDROID_HOME: home } : {}),
    ...(extraEnv || {}),
  };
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
    throw new Error(
      'android-dev: no AVDs found. Create one via Android Studio Device Manager or `avdmanager create avd` (see kotlin-android skill).'
    );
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

function runDoctor() {
  let missing = 0;
  const ok = (label, detail) => console.log(`  [OK]   ${label}: ${detail}`);
  const warn = (label, detail) => console.log(`  [WARN] ${label}: ${detail}`);
  const fail = (label, detail) => {
    missing += 1;
    console.log(`  [MISS] ${label}: ${detail}`);
  };

  console.log(`Android environment doctor (${process.platform} ${process.arch})`);
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    ok('Host', 'macOS Apple Silicon (use arm64-v8a emulator images only — never x86_64)');
  } else {
    ok('Host', `${process.platform} / ${process.arch}`);
  }

  // 1. JDK
  let javaLine = '';
  try {
    const out = execFileSync('java', ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    javaLine = out.trim().split(/\r?\n/)[0] || '';
  } catch (err) {
    const stderr = err && typeof err === 'object' && 'stderr' in err ? String(err.stderr || '') : '';
    javaLine = stderr.trim().split(/\r?\n/)[0] || '';
  }
  if (javaLine && !/Unable to locate a Java Runtime/i.test(javaLine)) {
    ok('JDK', `${javaLine}${process.env.JAVA_HOME ? ` (JAVA_HOME=${process.env.JAVA_HOME})` : ''}`);
  } else {
    fail(
      'JDK 21',
      process.platform === 'darwin'
        ? 'not found — install Temurin 21: brew install --cask temurin@21'
        : 'not found — install Eclipse Temurin JDK 21'
    );
  }

  // 2. Android Studio (macOS)
  if (process.platform === 'darwin') {
    if (existsSync('/Applications/Android Studio.app')) {
      ok('Android Studio', '/Applications/Android Studio.app');
    } else {
      warn(
        'Android Studio',
        'not in /Applications — recommended on macOS: brew install --cask android-studio'
      );
    }
  }

  // 3. SDK Root & Tools
  const sdk = sdkHome();
  if (sdk && existsSync(sdk)) {
    ok(
      'Android SDK',
      `${sdk}${process.env.ANDROID_HOME ? '' : ' (auto-detected — export ANDROID_HOME in ~/.zshrc)'}`
    );
  } else {
    fail(
      'Android SDK',
      process.platform === 'darwin'
        ? 'not found at ~/Library/Android/sdk — open Android Studio Setup Wizard (avoid brew android-commandlinetools cask)'
        : 'not found — install Android SDK and export ANDROID_HOME'
    );
  }

  const adb = findSdkTool('adb');
  const emulator = findSdkTool('emulator');
  const sdkmanager = findSdkTool('sdkmanager');
  if (adb) ok('adb', adb);
  else fail('adb', 'platform-tools not found');
  if (emulator) ok('emulator', emulator);
  else fail('emulator', 'Android Emulator package not found');
  if (sdkmanager) ok('sdkmanager', sdkmanager);
  else warn('sdkmanager', 'tick "Android SDK Command-line Tools (latest)" in Android Studio SDK Tools');

  // 4. Devices & AVDs
  if (adb) {
    try {
      const devs = listAdbDevices(adb);
      ok('adb devices', devs.length ? devs.join(', ') : '(none online right now)');
    } catch {
      warn('adb devices', 'could not query adb');
    }
  }
  if (emulator) {
    try {
      const avds = listAvds(emulator);
      if (avds.length) ok('AVDs', avds.join(', '));
      else warn('AVDs', 'none created yet — create an arm64-v8a _ps16k AVD (API 37.2) via Device Manager or avdmanager');
    } catch {
      warn('AVDs', 'could not query emulator -list-avds');
    }
  }

  // 5. Cloud-synced folder warning (Google Drive / iCloud / Dropbox / OneDrive)
  if (/\/(GDrive|Google Drive|CloudStorage|Mobile Documents|Dropbox|OneDrive)(\/|$)/i.test(root)) {
    warn(
      'Cloud-synced path',
      `${root} looks cloud-synced — .gradle/, build/, and .kotlin/ thrash sync daemons. Prefer moving the clone to ~/Developer/ or setting org.gradle.projectcachedir outside sync.`
    );
  } else {
    ok('Workspace path', root);
  }

  if (missing > 0 && process.platform === 'darwin') {
    console.log('\nQuick macOS (Apple Silicon) bootstrap:');
    console.log('  1. brew install --cask android-studio temurin@21 && brew install scrcpy');
    console.log('  2. Open Android Studio -> Standard Setup Wizard (SDK -> ~/Library/Android/sdk) -> tick "Android SDK Command-line Tools (latest)"');
    console.log('  3. Add to ~/.zshrc:');
    console.log('       export JAVA_HOME="$(/usr/libexec/java_home -v 21)"');
    console.log('       export ANDROID_HOME="$HOME/Library/Android/sdk"');
    console.log('       export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"');
    console.log('  4. sdkmanager --licenses && sdkmanager --install "cmdline-tools;latest" "platform-tools" "emulator" "platforms;android-37.2" "build-tools;36.0.0" "system-images;android-37.2;google_apis_playstore_ps16k;arm64-v8a"');
  }

  process.exit(missing === 0 ? 0 : 1);
}

try {
  if (cmd === 'doctor') {
    runDoctor();
  }

  if (cmd === 'emulators') {
    const adb = findSdkTool('adb');
    const emulator = findSdkTool('emulator');
    if (!adb && !emulator) {
      console.error(
        'android-dev: adb and emulator not found. Run `node scripts/android-dev.mjs doctor` for setup steps.'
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

  if (cmd === 'screenshot') {
    const { adb, serial } = ensureDevice();
    const outPath = resolve(process.cwd(), rawArgs[1] || '/tmp/android-screen.png');
    const png = execFileSync(adb, ['-s', serial, 'exec-out', 'screencap', '-p'], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    writeFileSync(outPath, png);
    console.log(`Saved screenshot from ${serial} -> ${outPath}`);
    process.exit(0);
  }

  if (cmd === 'logcat') {
    const { adb, serial } = ensureDevice();
    const appId = detectApplicationId();
    let pid = '';
    try {
      pid = runCapture(adb, ['-s', serial, 'shell', 'pidof', '-s', appId]).trim();
    } catch {
      pid = '';
    }
    const args = pid ? ['-s', serial, 'logcat', '-d', '-t', '200', `--pid=${pid}`] : ['-s', serial, 'logcat', '-d', '-t', '200'];
    run(adb, args);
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
    `android-dev: unknown command "${cmd}". Use doctor, build, test, instrumented, lint, format, emulators, run, screenshot, or logcat.`
  );
  process.exit(1);
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  if (err && typeof err === 'object' && 'status' in err) throw err;
  console.error(message);
  process.exit(1);
}
