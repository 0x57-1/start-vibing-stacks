#!/usr/bin/env node
// @sv-version: 1.0.0
/**
 * Static check: prevent secrets from leaking into EXPO_PUBLIC_* env vars,
 * app.json / app.config.*, or client source files.
 *
 * EXPO_PUBLIC_* values are inlined into the compiled JS bundle and trivially
 * extracted from any IPA/APK. Only public endpoints and publishable keys belong
 * there. Server/API secrets must live on the backend; user tokens in SecureStore.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : process.cwd();

const SECRET_NAME_RE =
  /\bEXPO_PUBLIC_[A-Z0-9_]*(SECRET|PRIVATE|SERVICE_ROLE|PASSWORD|PASSWD|MASTER_KEY|ADMIN_KEY|WEBHOOK_SECRET|SIGNING_KEY|AUTH_TOKEN|ACCESS_TOKEN)\b/;

const SECRET_VALUE_RE =
  /(sk-(?:proj-|ant-api\d+-|live_|test_)[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xai-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|whsec_[A-Za-z0-9]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

const SKIP_DIRS = new Set(['node_modules', '.git', '.expo', 'ios', 'android', 'dist', 'build', '.claude']);
const CHECK_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json)$/i;

const findings = [];

function scanFile(fullPath) {
  const rel = relative(ROOT, fullPath);
  let text = '';
  try {
    text = readFileSync(fullPath, 'utf8');
  } catch {
    return;
  }
  const lines = text.split('\n');
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) return;
    if (SECRET_NAME_RE.test(line)) {
      findings.push(`${rel}:${idx + 1} suspicious secret name in EXPO_PUBLIC_*`);
    }
    if (SECRET_VALUE_RE.test(line)) {
      findings.push(`${rel}:${idx + 1} hardcoded secret/key pattern`);
    }
  });
}

function walk(dir) {
  if (!existsSync(dir)) return;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p);
    else if (CHECK_EXT.test(ent.name)) scanFile(p);
  }
}

for (const top of ['.env', '.env.local', '.env.production', 'app.json', 'app.config.js', 'app.config.ts']) {
  const p = join(ROOT, top);
  if (existsSync(p)) scanFile(p);
}

for (const srcDir of ['app', 'src', 'components', 'lib', 'services']) {
  walk(join(ROOT, srcDir));
}

if (findings.length > 0) {
  console.error('check-expo-public-secrets: FAILED');
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}

console.log('check-expo-public-secrets: ok');
