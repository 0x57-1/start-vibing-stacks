#!/usr/bin/env node
// @sv-version: 1.0.0
/**
 * macOS / Swift dev automation runner.
 * Auto-detects .xcworkspace, .xcodeproj, or Package.swift and executes
 * build / test / lint / format / run without hardcoding scheme names.
 *
 * Usage:
 *   node scripts/macos-dev.mjs build
 *   node scripts/macos-dev.mjs test
 *   node scripts/macos-dev.mjs lint
 *   node scripts/macos-dev.mjs format
 *   node scripts/macos-dev.mjs run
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

if (cmd === 'lint') {
  if (hasBin('swiftlint')) {
    run('swiftlint', ['lint', '--quiet']);
  } else if (hasBin('swift-format')) {
    run('swift-format', ['lint', '--recursive', '.']);
  } else {
    console.log('macos-dev: neither swiftlint nor swift-format installed — skipping lint');
  }
  process.exit(0);
}

if (cmd === 'format') {
  if (hasBin('swift-format')) {
    run('swift-format', ['format', '--in-place', '--recursive', '.']);
  } else if (hasBin('swiftformat')) {
    run('swiftformat', ['.']);
  } else {
    console.log('macos-dev: neither swift-format nor swiftformat installed — skipping format');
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
  console.error('macos-dev: no .xcworkspace, .xcodeproj, or Package.swift found in project root');
  process.exit(1);
}

const scheme = detectScheme(xcodeEntry);
const derived = join(root, '.build-xcode');
const baseArgs = [
  xcodeEntry.flag,
  xcodeEntry.path,
  '-scheme',
  scheme,
  '-destination',
  'platform=macOS',
  '-derivedDataPath',
  derived,
];

if (cmd === 'test') {
  run('xcodebuild', [...baseArgs, 'test']);
} else if (cmd === 'run') {
  run('xcodebuild', [...baseArgs, '-configuration', 'Debug', 'build']);
  const debugDir = join(derived, 'Build', 'Products', 'Debug');
  const appName = existsSync(debugDir)
    ? readdirSync(debugDir).find((e) => e.endsWith('.app'))
    : null;
  if (!appName) {
    throw new Error(`Built .app not found under ${debugDir}`);
  }
  run('open', [join(debugDir, appName)]);
} else {
  run('xcodebuild', [...baseArgs, '-configuration', 'Debug', 'build']);
}
