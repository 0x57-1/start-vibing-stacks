import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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

console.log('package-security: all passed');
