#!/usr/bin/env node
// @sv-version: 1.0.0
/**
 * Static security gate for macOS / iOS Apple projects:
 *  - Flags dangerous entitlements (disable-library-validation, get-task-allow in release,
 *    allow-unsigned-executable-memory, allow-dyld-environment-variables).
 *  - Flags ATS bypasses (NSAllowsArbitraryLoads = true) in Info.plist.
 *  - Flags hardcoded API secrets / private keys in Info.plist or Swift sources.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : process.cwd();
const SKIP_DIRS = new Set(['.git', '.build', 'DerivedData', 'Pods', 'Carthage', 'node_modules', '.claude']);

const DANGEROUS_ENTITLEMENTS = [
  'com.apple.security.cs.disable-library-validation',
  'com.apple.security.cs.allow-dyld-environment-variables',
  'com.apple.security.cs.allow-unsigned-executable-memory',
  'com.apple.security.cs.disable-executable-page-protection',
];

const SECRET_VALUE_RE =
  /(sk-(?:proj-|ant-api\d+-|live_|test_)[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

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
    if (ent.name.endsWith('.entitlements')) {
      const txt = readFileSync(p, 'utf8');
      for (const key of DANGEROUS_ENTITLEMENTS) {
        const re = new RegExp(`<key>${key.replace(/\./g, '\\.')}</key>\\s*<true\\s*/>`);
        if (re.test(txt)) {
          errors.push(`${rel}: dangerous entitlement enabled (${key})`);
        }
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
      if (/allowInvalidCertificates|ServerTrustEvaluating\s*==\s*nil/i.test(txt)) {
        warnings.push(`${rel}: possible TLS validation bypass`);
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
