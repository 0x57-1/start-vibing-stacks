import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EDIT_TOOL_RE,
  acquireFileLease,
  appendHandoff,
  ensureStateDirs,
  extractTargetFiles,
  getFileLease,
  listActiveLeases,
  nowIso,
  readRecentHandoffs,
  releaseFileLease,
  releaseSessionLeases,
  type FileLease,
  type SessionRecord,
} from '../stacks/_shared/hooks/_state.ts';
import { evaluateCollision } from '../stacks/_shared/hooks/pre-tool-use.ts';

let failed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL ${name}\n     ${(err as Error).message}`);
  }
}

test('EDIT_TOOL_RE matches Claude, Grok Build 1.0, and Kimi edit tools', () => {
  for (const name of [
    'Edit',
    'Write',
    'MultiEdit',
    'NotebookEdit',
    'WriteFile',
    'StrReplaceFile',
    'StrReplace',
    'search_replace',
    'write_file',
    'write',
  ]) {
    assert.ok(EDIT_TOOL_RE.test(name), `expected match for ${name}`);
  }
  assert.ok(!EDIT_TOOL_RE.test('Read'));
  assert.ok(!EDIT_TOOL_RE.test('Bash'));
});

test('extractTargetFiles normalizes Grok search_replace and Kimi WriteFile paths', () => {
  const proj = '/tmp/svs-proj';
  assert.deepEqual(
    extractTargetFiles('search_replace', { target_file: `${proj}/app/Services/Order.php` }, proj),
    ['app/Services/Order.php']
  );
  assert.deepEqual(
    extractTargetFiles('WriteFile', { path: 'src/index.ts' }, proj),
    ['src/index.ts']
  );
  assert.deepEqual(
    extractTargetFiles('Write', { file_path: '/etc/hosts' }, proj),
    []
  );
});

test('file leases acquire, list, and release cleanly per session', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-lease-'));
  try {
    ensureStateDirs(dir);
    acquireFileLease(dir, 'app/Foo.php', { sessionId: 'grok-1', target: 'grok', title: 'fix foo' });
    acquireFileLease(dir, 'app/Bar.php', { sessionId: 'claude-1', target: 'claude', title: 'fix bar' });

    const foo = getFileLease(dir, 'app/Foo.php');
    assert.ok(foo);
    assert.equal(foo!.sessionId, 'grok-1');
    assert.equal(foo!.target, 'grok');
    assert.equal(listActiveLeases(dir).length, 2);

    // Wrong owner cannot release via onlySessionId guard
    assert.equal(releaseFileLease(dir, 'app/Foo.php', 'claude-1'), false);
    assert.ok(getFileLease(dir, 'app/Foo.php'));

    // Session release clears only that session's leases
    assert.equal(releaseSessionLeases(dir, 'grok-1'), 1);
    assert.equal(getFileLease(dir, 'app/Foo.php'), null);
    assert.ok(getFileLease(dir, 'app/Bar.php'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('evaluateCollision blocks active Grok lease on dirty file, auto-releases when committed', () => {
  const now = nowIso();
  const grokPeer: SessionRecord = {
    sessionId: 'grok-abc123',
    target: 'grok',
    title: 'refactor auth',
    cwd: '/tmp/proj',
    ppid: 1,
    gitBranch: 'main',
    startedAt: now,
    lastSeenAt: now,
    lastActivity: 'PostToolUse:search_replace',
    filesTouched: ['app/Auth.php'],
  };
  const lease: FileLease = {
    file: 'app/Auth.php',
    sessionId: 'grok-abc123',
    target: 'grok',
    title: 'refactor auth',
    acquiredAt: now,
    refreshedAt: now,
  };

  // Dirty → BLOCK
  const blocked = evaluateCollision({
    targetFiles: ['app/Auth.php'],
    peers: [grokPeer],
    touches: [],
    selfSessionId: 'claude-xyz',
    leases: new Map([['app/Auth.php', lease]]),
    isDirty: () => true,
  });
  assert.equal(blocked.block, true);
  assert.ok(blocked.reason?.includes('[grok]'), blocked.reason);

  // Clean in git (peer committed) → AUTO-RELEASE & ALLOW
  let autoReleased = '';
  const allowed = evaluateCollision({
    targetFiles: ['app/Auth.php'],
    peers: [grokPeer],
    touches: [],
    selfSessionId: 'claude-xyz',
    leases: new Map([['app/Auth.php', lease]]),
    isDirty: () => false,
    onAutoRelease: (f) => {
      autoReleased = f;
    },
  });
  assert.equal(allowed.block, false);
  assert.equal(autoReleased, 'app/Auth.php');
});

test('evaluateCollision blocks when active peer edited MORE RECENTLY even if we touched file earlier', () => {
  const tOld = new Date(Date.now() - 60_000).toISOString();
  const tNew = new Date(Date.now() - 5_000).toISOString();
  const kimiPeer: SessionRecord = {
    sessionId: 'kimi-999',
    target: 'kimi',
    title: 'update api',
    cwd: '/tmp/proj',
    ppid: 2,
    startedAt: tOld,
    lastSeenAt: tNew,
    lastActivity: 'PostToolUse:WriteFile',
    filesTouched: ['src/api.ts'],
  };

  const verdict = evaluateCollision({
    targetFiles: ['src/api.ts'],
    peers: [kimiPeer],
    touches: [
      { ts: tOld, sessionId: 'claude-1', tool: 'Edit', file: 'src/api.ts' },
      { ts: tNew, sessionId: 'kimi-999', tool: 'WriteFile', file: 'src/api.ts' },
    ],
    selfSessionId: 'claude-1',
    isDirty: () => true,
  });
  assert.equal(verdict.block, true);
  assert.ok(verdict.reason?.includes('[kimi]'), verdict.reason);
});

test('handoffs log stores and returns newest-first cross-model entries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-handoff-'));
  try {
    ensureStateDirs(dir);
    appendHandoff(dir, {
      ts: '2026-12-04T09:00:00.000Z',
      sessionId: 'claude-1',
      target: 'claude',
      kind: 'commit',
      sha: 'aaa1111',
      summary: 'feat: add api',
      files: ['app/Api.php'],
    });
    appendHandoff(dir, {
      ts: '2026-12-04T09:05:00.000Z',
      sessionId: 'grok-2',
      target: 'grok',
      kind: 'commit',
      sha: 'bbb2222',
      summary: 'fix: auth guard',
      files: ['app/Auth.php'],
    });
    const list = readRecentHandoffs(dir, 5);
    assert.equal(list.length, 2);
    assert.equal(list[0]!.target, 'grok');
    assert.equal(list[0]!.sha, 'bbb2222');
    assert.equal(list[1]!.target, 'claude');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nmulti-instance: all passed');
