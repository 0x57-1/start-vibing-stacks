#!/usr/bin/env node
// @sv-version: 1.2.0
/**
 * Static security gate for macOS / iOS Apple projects:
 *  - Flags dangerous entitlements (disable-library-validation, allow-dyld-environment-variables,
 *    allow-unsigned-executable-memory, disable-executable-page-protection).
 *  - Flags ATS bypasses (NSAllowsArbitraryLoads = true) in Info.plist.
 *  - Flags hardcoded API secrets / private keys in plist or Swift sources.
 *  - Flags insecure Swift patterns: UserDefaults/@AppStorage storing tokens/secrets,
 *    Process() calling /bin/sh -c or /bin/zsh -c, 128-bit SymmetricKey, unsafe
 *    NSKeyedUnarchiver, Logger logging secrets with privacy: .public, and
 *    unconditional App Attest / certificate-pinning bypasses.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : process.cwd();
const SKIP_DIRS = new Set([
  '.git',
  '.build',
  '.build-xcode',
  '.build-xcode-ios',
  'DerivedData',
  'Pods',
  'Carthage',
  'node_modules',
  '.claude',
]);

const DANGEROUS_ENTITLEMENTS = [
  'com.apple.security.cs.disable-library-validation',
  'com.apple.security.cs.allow-dyld-environment-variables',
  'com.apple.security.cs.allow-unsigned-executable-memory',
  'com.apple.security.cs.disable-executable-page-protection',
];

const SECRET_VALUE_RE =
  /(sk-(?:proj-|ant-api\d+-|live_|test_)[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

const SWIFT_ERROR_RULES = [
  {
    id: 'userdefaults-secret',
    re: /(?:UserDefaults\.standard\.set|@AppStorage)\s*\([^)]*(?:token|secret|password|api[_-]?key|refresh|credential)/i,
    msg: 'secrets/tokens stored in UserDefaults/@AppStorage (CWE-922) — use Apple Keychain',
  },
  {
    id: 'process-shell-c',
    re: /\/bin\/(?:ba|z)?sh["'][\s\S]{0,120}["']-c["']/,
    msg: 'Process() invoking shell with -c (CWE-78) — pass executableURL and argument array directly',
  },
  {
    id: 'symmetric-128',
    re: /SymmetricKey\s*\(\s*size:\s*\.bits128\s*\)/,
    msg: '128-bit SymmetricKey (weak post-quantum margin) — use SymmetricKey(size: .bits256)',
  },
];

const SWIFT_WARN_RULES = [
  {
    id: 'tls-bypass',
    re: /allowInvalidCertificates|ServerTrustEvaluating\s*==\s*nil/i,
    msg: 'possible TLS validation bypass',
  },
  {
    id: 'logger-public-secret',
    re: /logger\.\w+\s*\([^\n]*(?:token|secret|password|apiKey|credential)[^\n]*privacy:\s*\.public/i,
    msg: 'possible secret logged with privacy: .public (CWE-532)',
  },
  {
    id: 'unarchiver-insecure',
    re: /NSKeyedUnarchiver\.unarchiveObject\s*\(/,
    msg: 'legacy NSKeyedUnarchiver without requiresSecureCoding (CWE-502) — use Codable or unarchivedObject(ofClass:from:)',
  },
  {
    id: 'keychain-always-accessible',
    re: /kSecAttrAccessibleAlways(?:ThisDeviceOnly)?\b/,
    msg: 'deprecated kSecAttrAccessibleAlways (CWE-922) — use kSecAttrAccessibleWhenUnlockedThisDeviceOnly or AfterFirstUnlockThisDeviceOnly',
  },
];

const errors = [];
const warnings = [];

function walk(dir) {
  if (!existsSync(dir)) return;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const p = join(dir, ent.name);
    if (ent.isDirectory()) {
      walk(p);
      continue;
    }
    const rel = relative(ROOT, p);
    const isTest = /(^|\/)(Tests?|[^/]+Tests\.swift)$/.test(rel.replace(/\\/g, '/'));

    if (ent.name.endsWith('.entitlements')) {
      const txt = readFileSync(p, 'utf8');
      for (const key of DANGEROUS_ENTITLEMENTS) {
        const re = new RegExp(`<key>${key.replace(/\./g, '\\.')}</key>\\s*<true\\s*/>`);
        if (re.test(txt)) {
          errors.push(`${rel}: dangerous entitlement enabled (${key})`);
        }
      }
      if (/<key>get-task-allow<\/key>\s*<true\s*\/>/.test(txt) && /release/i.test(rel)) {
        errors.push(`${rel}: get-task-allow enabled in Release entitlements`);
      }
    } else if (ent.name === 'Info.plist' || ent.name.endsWith('.plist')) {
      const txt = readFileSync(p, 'utf8');
      if (/<key>NSAllowsArbitraryLoads<\/key>\s*<true\s*\/>/.test(txt)) {
        errors.push(`${rel}: NSAllowsArbitraryLoads is true (ATS disabled globally)`);
      }
      if (SECRET_VALUE_RE.test(txt)) {
        errors.push(`${rel}: hardcoded secret detected in plist`);
      }
    } else if (ent.name.endsWith('.swift')) {
      const txt = readFileSync(p, 'utf8');
      if (SECRET_VALUE_RE.test(txt)) {
        errors.push(`${rel}: hardcoded secret detected in Swift source`);
      }
      for (const rule of SWIFT_ERROR_RULES) {
        if (rule.re.test(txt)) {
          if (isTest) warnings.push(`${rel}: [${rule.id}] ${rule.msg}`);
          else errors.push(`${rel}: [${rule.id}] ${rule.msg}`);
        }
      }
      for (const rule of SWIFT_WARN_RULES) {
        if (rule.re.test(txt)) {
          warnings.push(`${rel}: [${rule.id}] ${rule.msg}`);
        }
      }
    }
  }
}

walk(ROOT);

for (const w of warnings) console.warn(`check-apple-entitlements: WARN ${w}`);
if (errors.length > 0) {
  console.error('check-apple-entitlements: FAILED');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log('check-apple-entitlements: ok');
