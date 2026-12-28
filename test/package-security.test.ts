import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as semver from 'semver';

const ROOT = resolve(import.meta.dirname, '..');
const SCRIPT = join(ROOT, 'scripts', 'check-npm-package.mjs');

function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'svs-pack-gate-'));
  const manifestFiles: Array<{ path: string; size: number }> = [];
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(dir, path);
    mkdirSync(resolve(absolute, '..'), { recursive: true });
    writeFileSync(absolute, content);
    manifestFiles.push({ path, size: Buffer.byteLength(content) });
  }
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({
      name: 'fixture',
      version: '1.0.0',
      unpackedSize: manifestFiles.reduce((sum, file) => sum + file.size, 0),
      files: manifestFiles,
    }),
  );
  return dir;
}

function run(dir: string) {
  return spawnSync(
    process.execPath,
    [SCRIPT, '--root', dir, '--manifest', 'manifest.json', '--json'],
    { encoding: 'utf8' },
  );
}

const clean = fixture({
  'package.json': '{"name":"fixture","version":"1.0.0"}\n',
  'README.md': 'Example path: /Users/me/project and token: YOUR_API_TOKEN\n',
  'dist/index.js': 'console.log("safe");\n',
  'stacks/example/SKILL.md': '# Safe\n',
});
try {
  const result = run(clean);
  assert.equal(result.status, 0, result.stdout || result.stderr);
  assert.equal(JSON.parse(result.stdout).ok, true);
} finally {
  rmSync(clean, { recursive: true, force: true });
}

const leaked = fixture({
  'package.json': '{"name":"fixture","version":"1.0.0"}\n',
  'dist/index.js': [
    'const home = "/Users/real-person/private/project";',
    'const key = "sk-proj-ABCDEFGHIJKLMNOPQRSTUV";',
    'const stripe = "sk_live_ABCDEFGHIJKLMNOPQRSTUV";',
  ].join('\n'),
  'stacks/private/.env.production': 'DATABASE_URL=postgres://admin:secret@example.invalid/db\n',
});
try {
  const result = run(leaked);
  assert.notEqual(result.status, 0);
  const report = JSON.parse(result.stdout) as {
    ok: boolean;
    findings: Array<{ rule: string; path: string }>;
  };
  assert.equal(report.ok, false);
  assert.ok(report.findings.some((finding) => finding.rule === 'absolute-user-path'));
  assert.ok(report.findings.some((finding) => finding.rule === 'provider-token'));
  assert.ok(report.findings.some((finding) => finding.rule === 'forbidden-path'));
  assert.ok(!result.stdout.includes('ABCDEFGHIJKLMNOPQRSTUV'), 'secret value leaked in report');
  assert.ok(!result.stderr.includes('ABCDEFGHIJKLMNOPQRSTUV'), 'secret value leaked in stderr');
} finally {
  rmSync(leaked, { recursive: true, force: true });
}

const live = spawnSync(process.execPath, [SCRIPT, '--json'], {
  cwd: ROOT,
  encoding: 'utf8',
});
assert.equal(live.status, 0, live.stdout || live.stderr);
const liveReport = JSON.parse(live.stdout) as { ok: boolean; entries: number };
assert.equal(liveReport.ok, true);
assert.ok(liveReport.entries > 400);

// v3.19.1: Runtime dependency CVE hardening (CVE-2026-137201 / transitive legacy cleanup)
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};
const semverFloor = semver.coerce(pkg.dependencies.semver);
assert.ok(
  semverFloor && semver.gte(semverFloor, '7.8.6'),
  `semver manifest floor must be >= 7.8.6 (CVE-2026-137201), got ${pkg.dependencies.semver}`,
);
const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')) as {
  packages: Record<string, { version?: string; dev?: boolean }>;
};
const bannedRuntime = new Set(['color-convert', 'color-name', 'bl']);
for (const [pkgPath, meta] of Object.entries(lock.packages || {})) {
  if (!pkgPath || meta.dev) continue;
  const name = pkgPath.split('node_modules/').pop() ?? '';
  assert.ok(!bannedRuntime.has(name), `legacy transitive runtime package must not be present: ${pkgPath}`);
  if (name === 'ansi-regex' && meta.version) {
    assert.ok(semver.gte(meta.version, '6.0.1'), `ansi-regex must be >= 6.0.1, got ${meta.version}`);
  }
}

console.log('package-security: all passed');
