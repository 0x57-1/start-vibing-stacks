#!/usr/bin/env node
// @sv-version: 1.0.0
/**
 * Static security gate for native Android projects.
 * Flags committed keystores, cleartext traffic, debuggable manifests, user CAs
 * in release network security config, hardcoded API keys, plaintext token
 * storage, TLS bypasses, and world-readable files.
 *
 * Usage:
 *   node scripts/check-android-security.mjs [project-root]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : process.cwd();
const SKIP_DIRS = new Set(['.git', '.gradle', 'build', '.idea', 'node_modules', '.claude']);

const SECRET_VALUE_RE =
  /(sk-(?:proj-|ant-api\d+-|live_|test_)[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

const PREF_PUT_RE =
  /put(?:String|StringSet)\s*\(\s*["'][^"']*(?:token|secret|password|api[_-]?key|refresh|credential)[^"']*["']/i;

const SOURCE_EXT_RE = /\.(?:kt|java|xml|gradle|gradle\.kts|properties)$/i;
const CODE_EXT_RE = /\.(?:kt|java)$/i;

const errors = [];
const warnings = [];

function isKeystoreFixture(rel) {
  return /(^|\/)(src\/(?:test|androidTest|testFixtures)|fixtures?|testdata|__fixtures__)(\/|$)/i.test(rel);
}

function isDebugSource(rel) {
  return /(^|\/)src\/[^/]*debug[^/]*(\/|$)/i.test(rel);
}

function isTestSource(rel) {
  return (
    /(^|\/)src\/(?:test|androidTest|testFixtures)(\/|$)/.test(rel) ||
    /(?:^|\/)[^/]*(?:Test|Tests)\.(?:kt|java)$/.test(rel)
  );
}

function stripDebugOverrides(xml) {
  return xml.replace(/<debug-overrides\b[\s\S]*?<\/debug-overrides>/gi, '');
}

function elementBlocks(xml, tag) {
  const blocks = [];
  const re = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  let match;
  while ((match = re.exec(xml))) {
    if (/\/\s*>$/.test(match[0])) {
      blocks.push(match[0]);
      continue;
    }
    const close = `</${tag}>`;
    const end = xml.toLowerCase().indexOf(close, match.index);
    if (end < 0) {
      blocks.push(match[0]);
      continue;
    }
    blocks.push(xml.slice(match.index, end + close.length));
    re.lastIndex = end + close.length;
  }
  return blocks;
}

function hasCleartext(xml) {
  return (
    /android:usesCleartextTraffic\s*=\s*["']true["']/.test(xml) ||
    /cleartextTrafficPermitted\s*=\s*["']true["']/.test(xml)
  );
}

function hasUserCaInBaseConfig(xml) {
  const visible = stripDebugOverrides(xml);
  return elementBlocks(visible, 'base-config').some((block) =>
    /<certificates\b[^>]*\bsrc\s*=\s*["']user["']/i.test(block)
  );
}

function hasPlaintextPrefSecret(txt) {
  if (!/(?:getSharedPreferences|getDefaultSharedPreferences)\s*\(/.test(txt)) return false;
  return PREF_PUT_RE.test(txt);
}

function hasEmptyCheckServerTrusted(txt) {
  return /checkServerTrusted\s*\([\s\S]{0,500}?\)\s*(?::\s*[\w.?]+)?\s*\{(?:\s|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/)*\}/.test(
    txt
  );
}

function readText(file) {
  try {
    const buf = readFileSync(file);
    if (buf.includes(0)) return '';
    return buf.toString('utf8');
  } catch {
    return '';
  }
}

function walk(dir) {
  if (!existsSync(dir)) return;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (SKIP_DIRS.has(ent.name) || ent.isSymbolicLink()) continue;
    const p = join(dir, ent.name);
    if (ent.isDirectory()) {
      walk(p);
      continue;
    }
    const rel = relative(ROOT, p).replace(/\\/g, '/');
    const lower = ent.name.toLowerCase();
    if ((lower.endsWith('.jks') || lower.endsWith('.keystore')) && !isKeystoreFixture(rel)) {
      errors.push(`${rel}: committed keystore (${ent.name}) — keep upload keys out of git`);
    }

    const isManifest = ent.name === 'AndroidManifest.xml';
    const isNetConfig = lower === 'network_security_config.xml';
    const isCode = CODE_EXT_RE.test(ent.name);
    const isScanned = SOURCE_EXT_RE.test(ent.name);
    if (!isManifest && !isNetConfig && !isCode && !isScanned) continue;

    const txt = readText(p);
    if (!txt) continue;

    if ((isManifest || isNetConfig) && !isDebugSource(rel)) {
      const visible = isNetConfig ? stripDebugOverrides(txt) : txt;
      if (hasCleartext(visible)) {
        errors.push(
          `${rel}: cleartext traffic permitted outside debug (usesCleartextTraffic / cleartextTrafficPermitted)`
        );
      }
    }

    if (isManifest && /android:debuggable\s*=\s*["']true["']/.test(txt)) {
      errors.push(`${rel}: android:debuggable="true" hardcoded in AndroidManifest.xml`);
    }

    if (isManifest && /android:allowBackup\s*=\s*["']true["']/.test(txt)) {
      warnings.push(`${rel}: [allow-backup] android:allowBackup="true" may export app data`);
    }

    if (isNetConfig && hasUserCaInBaseConfig(txt)) {
      errors.push(
        `${rel}: <certificates src="user"> inside <base-config> — user CAs belong in <debug-overrides> only`
      );
    }

    if (isScanned && SECRET_VALUE_RE.test(txt)) {
      errors.push(`${rel}: hardcoded API key or private key`);
    }

    if (!isCode) continue;

    if (!isTestSource(rel) && hasPlaintextPrefSecret(txt)) {
      errors.push(
        `${rel}: [shared-prefs-secret] plaintext SharedPreferences stores a token/secret (CWE-922) — use encrypted storage`
      );
    }

    if (/ALLOW_ALL_HOSTNAME_VERIFIER/.test(txt)) {
      errors.push(`${rel}: [tls-bypass] ALLOW_ALL_HOSTNAME_VERIFIER disables hostname checks (CWE-295)`);
    }
    if (hasEmptyCheckServerTrusted(txt)) {
      errors.push(`${rel}: [tls-bypass] empty checkServerTrusted bypasses TLS validation (CWE-295)`);
    }
    if (/MODE_WORLD_READABLE|MODE_WORLD_WRITEABLE/.test(txt)) {
      errors.push(`${rel}: [world-mode] MODE_WORLD_READABLE / MODE_WORLD_WRITEABLE (CWE-732)`);
    }

    if (/setJavaScriptEnabled\s*\(\s*true\s*\)/.test(txt) && /addJavascriptInterface\s*\(/.test(txt)) {
      warnings.push(
        `${rel}: [js-interface] setJavaScriptEnabled(true) combined with addJavascriptInterface`
      );
    }
    if (/Log\.(?:d|i|v)\s*\([^\n]*(?:token|secret|password|credential|authorization)/i.test(txt)) {
      warnings.push(`${rel}: [log-secret] Log.d/i/v may log a secret (CWE-532)`);
    }
  }
}

walk(ROOT);

for (const warning of warnings) console.warn(`check-android-security: WARN ${warning}`);
if (errors.length > 0) {
  console.error('check-android-security: FAILED');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log('check-android-security: ok');
