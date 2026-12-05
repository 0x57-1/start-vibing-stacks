#!/usr/bin/env node
/**
 * Fail-closed npm package disclosure gate.
 *
 * Inspects the exact `npm pack --dry-run --json --ignore-scripts` manifest and
 * scans every packed file without ever printing matched secret values.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const args = process.argv.slice(2);
const jsonOutput = args.includes('--json');
const valueAfter = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

const root = resolve(valueAfter('--root') || process.cwd());
const manifestPath = valueAfter('--manifest');
const MAX_ENTRIES = 650;
const MAX_UNPACKED_BYTES = 5_000_000;
const MAX_FILE_BYTES = 256_000;
const ALLOWED_TOP_LEVEL = new Set([
  'CHANGELOG.md',
  'LICENSE',
  'README.md',
  'SECURITY.md',
  'dist',
  'package.json',
  'stacks',
  'templates',
]);
const FORBIDDEN_PATH = /(^|\/)(?:\.env(?:\..*)?|\.git|\.npmrc|\.claude|\.cursor|\.codex|\.grok|\.kimi-code|node_modules|coverage|agent-transcripts|terminals)(?:\/|$)|\.(?:pem|key|p12|pfx|sqlite3?|db|jsonl|log|tgz)$/i;
const GENERIC_USER_NAMES = new Set([
  '<you>',
  'alice',
  'ci',
  'dev',
  'expo',
  'me',
  'name',
  'runner',
  'test',
  'username',
  'yourname',
  '…',
]);

const CONTENT_RULES = [
  {
    id: 'private-key',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
  {
    id: 'provider-token',
    pattern:
      /\b(?:sk-(?:proj-|ant-api\d+-)[A-Za-z0-9_-]{16,}|[sr]k_live_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|npm_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|xai-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{30,}|AKIA[0-9A-Z]{16})\b/,
  },
  {
    id: 'jwt-token',
    pattern: /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/,
  },
  {
    id: 'hardcoded-secret-assignment',
    pattern:
      /\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|password)\b\s*[:=]\s*["'][A-Za-z0-9+/_=-]{20,}["']/i,
  },
];

function readManifest() {
  if (manifestPath) {
    return JSON.parse(readFileSync(resolve(root, manifestPath), 'utf8'));
  }
  const stdout = execFileSync(
    'npm',
    ['pack', '--dry-run', '--json', '--ignore-scripts'],
    {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      // npm is npm.cmd on Windows; args are static so shell mode is safe.
      shell: process.platform === 'win32',
    },
  );
  return JSON.parse(stdout);
}

function normalizeManifest(raw) {
  const record = Array.isArray(raw) ? raw[0] : raw;
  if (!record || !Array.isArray(record.files)) {
    throw new Error('npm pack did not return a valid files manifest');
  }
  return record;
}

function realUserPath(text) {
  const patterns = [
    /(?<![A-Za-z0-9._-])\/Users\/([^/\s"'`]+)\//g,
    /(?<![A-Za-z0-9._-])\/home\/([^/\s"'`]+)\//g,
    /(?<![A-Za-z0-9._-])[A-Za-z]:\\Users\\([^\\\s"'`]+)\\/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const username = (match[1] || '').toLowerCase();
      if (username && !GENERIC_USER_NAMES.has(username)) return true;
    }
  }
  return false;
}

function credentialUrl(text) {
  const placeholderPasswords = new Set([
    '****',
    '<password>',
    'example',
    'pass',
    'passwd',
    'password',
    'redacted',
  ]);
  const pattern =
    /(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/([^/\s:@]+):([^/\s@]+)@/gi;
  for (const match of text.matchAll(pattern)) {
    const password = (match[2] || '').toLowerCase();
    if (!placeholderPasswords.has(password)) return true;
  }
  return false;
}

function forbiddenPath(packPath) {
  if (/(^|\/)\.env\.(?:example|sample|template)$/i.test(packPath)) return false;
  return FORBIDDEN_PATH.test(packPath);
}

function safeLocalPath(packPath) {
  if (isAbsolute(packPath) || packPath.includes('..')) return null;
  const absolute = resolve(root, packPath);
  const rel = relative(root, absolute);
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return absolute;
}

function inspect(record) {
  const findings = [];
  const files = record.files;
  const unpackedSize = Number(record.unpackedSize ?? files.reduce((sum, file) => sum + Number(file.size || 0), 0));

  if (files.length > MAX_ENTRIES) {
    findings.push({ rule: 'entry-count', path: '(package)', detail: `${files.length} > ${MAX_ENTRIES}` });
  }
  if (unpackedSize > MAX_UNPACKED_BYTES) {
    findings.push({ rule: 'unpacked-size', path: '(package)', detail: `${unpackedSize} > ${MAX_UNPACKED_BYTES}` });
  }

  for (const file of files) {
    const packPath = String(file.path || '').replaceAll('\\', '/');
    const top = packPath.split('/')[0] || '';
    if (!ALLOWED_TOP_LEVEL.has(top)) {
      findings.push({ rule: 'unexpected-top-level', path: packPath });
      continue;
    }
    if (forbiddenPath(packPath)) {
      findings.push({ rule: 'forbidden-path', path: packPath });
      continue;
    }
    if (Number(file.size || 0) > MAX_FILE_BYTES) {
      findings.push({ rule: 'oversized-file', path: packPath, detail: `${file.size} bytes` });
    }

    const localPath = safeLocalPath(packPath);
    if (!localPath || !existsSync(localPath)) {
      findings.push({ rule: 'missing-local-file', path: packPath });
      continue;
    }
    const content = readFileSync(localPath);
    if (content.includes(0)) {
      findings.push({ rule: 'binary-file', path: packPath });
      continue;
    }
    const text = content.toString('utf8');

    if (realUserPath(text)) {
      findings.push({ rule: 'absolute-user-path', path: packPath });
    }
    if (credentialUrl(text)) {
      findings.push({ rule: 'credential-url', path: packPath });
    }
    for (const rule of CONTENT_RULES) {
      if (rule.pattern.test(text)) findings.push({ rule: rule.id, path: packPath });
    }
  }

  return {
    ok: findings.length === 0,
    package: record.name,
    version: record.version,
    entries: files.length,
    unpackedSize,
    findings,
  };
}

try {
  const result = inspect(normalizeManifest(readManifest()));
  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.ok) {
    console.log(
      `check-npm-package: ok (${result.entries} files, ${result.unpackedSize} unpacked bytes)`,
    );
  } else {
    console.error('check-npm-package: FAILED');
    for (const finding of result.findings) {
      console.error(
        `  - [${finding.rule}] ${finding.path}${finding.detail ? ` (${finding.detail})` : ''}`,
      );
    }
  }
  process.exit(result.ok ? 0 : 1);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
  } else {
    console.error(`check-npm-package: FAILED (${message})`);
  }
  process.exit(1);
}
