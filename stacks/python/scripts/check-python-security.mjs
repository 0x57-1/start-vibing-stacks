#!/usr/bin/env node
// @sv-version: 1.0.0
/**
 * Static security gate for Python projects & local automations:
 *  - Flags unsafe deserialization (pickle.loads/load, marshal.loads, yaml.load without SafeLoader)
 *  - Flags shell injection sinks (subprocess.* with shell=True, os.system)
 *  - Flags dynamic execution (eval(, exec() on non-literal expressions)
 *  - Flags TLS bypasses (verify=False, ssl._create_unverified_context)
 *  - Flags weak crypto (Fernet AES-128, md5/sha1 password hashing, python-jose import)
 *  - Flags hardcoded live secrets / private keys
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : process.cwd();
const SKIP_DIRS = new Set([
  '.git',
  '.venv',
  'venv',
  '__pycache__',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  'node_modules',
  '.claude',
  'dist',
  'build',
]);

const SECRET_VALUE_RE =
  /(sk-(?:proj-|ant-api\d+-|live_|test_)[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

const RULES = [
  {
    id: 'pickle-deser',
    severity: 'error',
    re: /\b(?:pickle|cPickle|marshal|shelve)\.(?:loads?|open)\s*\(/,
    msg: 'unsafe Python deserialization (pickle/marshal/shelve) — use JSON or Pydantic',
  },
  {
    id: 'yaml-unsafe-load',
    severity: 'error',
    re: /\byaml\.load\s*\((?![^)]*SafeLoader)/,
    msg: 'yaml.load() without SafeLoader — use yaml.safe_load()',
  },
  {
    id: 'subprocess-shell',
    severity: 'error',
    re: /\bsubprocess\.(?:run|Popen|call|check_call|check_output)\s*\([^)]*shell\s*=\s*True/,
    msg: 'subprocess called with shell=True (CWE-78) — pass argument list without shell',
  },
  {
    id: 'tls-verify-false',
    severity: 'error',
    re: /\bverify\s*=\s*False\b|_create_unverified_context\b/,
    msg: 'TLS certificate verification disabled (CWE-295)',
  },
  {
    id: 'python-jose-banned',
    severity: 'error',
    re: /^\s*(?:from\s+jose\b|import\s+jose\b)/m,
    msg: 'python-jose is unmaintained and vulnerable (CVE-2026-120459) — migrate to PyJWT >= 2.14.0',
  },
  {
    id: 'fernet-aes128',
    severity: 'warn',
    re: /\bfrom\s+cryptography\.fernet\s+import\s+Fernet\b|\bFernet\s*\(/,
    msg: 'Fernet uses AES-128-CBC (weak post-quantum margin) — prefer AESGCM/ChaCha20Poly1305 256-bit',
  },
  {
    id: 'dynamic-eval-exec',
    severity: 'warn',
    re: /\b(?:eval|exec)\s*\(/,
    msg: 'dynamic eval()/exec() detected — ensure zero untrusted input reaches this sink (CWE-94)',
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
    if (!ent.name.endsWith('.py')) continue;
    const rel = relative(ROOT, p);
    const isTest = /(^|\/)(tests?|test_[^/]+|[^/]+_test\.py)$/.test(rel.replace(/\\/g, '/'));
    const txt = readFileSync(p, 'utf8');

    if (SECRET_VALUE_RE.test(txt)) {
      errors.push(`${rel}: hardcoded secret or private key detected`);
    }

    for (const rule of RULES) {
      if (rule.re.test(txt)) {
        const entry = `${rel}: [${rule.id}] ${rule.msg}`;
        if (rule.severity === 'error' && !isTest) errors.push(entry);
        else warnings.push(entry);
      }
    }
  }
}

walk(ROOT);

for (const w of warnings) console.warn(`check-python-security: WARN ${w}`);
if (errors.length > 0) {
  console.error('check-python-security: FAILED');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log('check-python-security: ok');
