import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

import { RETIRED_REL_PATHS } from '../src/memories-canon.js';
import { ensureCliUseLeader, exportGrokUserConfig, grokUserCompatBlock } from '../src/targets/grok-user-config.js';
import {
  claudeUserConfigNeedsUpdate,
  exportClaudeUserConfig,
  readClaudeCrossSessionInbound,
} from '../src/targets/claude-user-config.js';
import { exportGrokHooks, GROK_HOOKS_REL } from '../src/targets/hooks-export.js';
import {
  buildPostCompactRestore,
  buildResumeBrief,
  recordPostCompactSummary,
  stampTaskBeforeCompact,
  taskFilePath,
} from '../stacks/_shared/hooks/_brain.js';
import { ensureStateDirs, getStateDir, heartbeat, readSession } from '../stacks/_shared/hooks/_state.js';

const ROOT = resolve('.');

test('retired meta-agents are removed from bundle and registered in RETIRED_REL_PATHS', () => {
  assert.equal(existsSync(join(ROOT, 'stacks/_shared/agents/knowledge-rag-eval.md')), false);
  assert.equal(existsSync(join(ROOT, 'stacks/_shared/agents/long-session-consistency.md')), false);
  assert.ok(RETIRED_REL_PATHS.includes('.claude/agents/knowledge-rag-eval.md'));
  assert.ok(RETIRED_REL_PATHS.includes('.claude/agents/long-session-consistency.md'));
  assert.ok(RETIRED_REL_PATHS.includes('.grok/agents/knowledge-rag-eval.md'));
  assert.ok(RETIRED_REL_PATHS.includes('.kimi-code/agents/long-session-consistency.md'));
});

test('brain compaction helpers persist Active Files, Last Compact Summary, and build one-shot restore', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-compact-brain-'));
  try {
    stampTaskBeforeCompact(dir, {
      branch: 'main',
      target: 'grok',
      sessionId: 'abc12345-test',
      filesTouched: ['src/auth.ts', 'src/api.ts'],
      note: 'Finish token rotation test',
    });

    const taskFile = taskFilePath(dir, 'main');
    const stamped = readFileSync(taskFile, 'utf8');
    assert.ok(stamped.includes('## Active Files'));
    assert.ok(stamped.includes('src/auth.ts'));

    recordPostCompactSummary(dir, {
      branch: 'main',
      target: 'claude',
      sessionId: 'abc12345-test',
      trigger: 'auto',
      summary: 'Implemented JWT rotation; pending integration test on /refresh.',
      tokensAfter: 18400,
    });

    const restore = buildPostCompactRestore(dir, {
      branch: 'main',
      target: 'grok',
      sessionShort: 'abc12345',
      filesTouched: ['src/auth.ts', 'src/api.ts'],
      compactCount: 2,
    });
    assert.ok(restore.includes('POST-COMPACT CONTEXT RESTORE (#2)'));
    assert.ok(restore.includes('src/auth.ts, src/api.ts'));
    assert.ok(restore.includes('Finish token rotation test'));
    assert.ok(restore.includes('Implemented JWT rotation'));

    const brief = buildResumeBrief(dir, {
      source: 'compact',
      branch: 'main',
      target: 'claude',
      sessionShort: 'abc12345',
      filesTouched: ['src/auth.ts'],
    });
    assert.ok(brief.includes('PROJECT BRAIN (post-compact)'));
    assert.ok(brief.includes('session filesTouched: src/auth.ts'));
    assert.ok(brief.includes('Implemented JWT rotation'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pre-compact emits plain-text summary guidance for Claude and arms one-shot restore', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-precompact-hook-'));
  try {
    const stateDir = getStateDir(dir);
    ensureStateDirs(stateDir);
    heartbeat(stateDir, 'sess-claude-1', 'PostToolUse', {
      target: 'claude',
      filesTouched: ['app/Http/Controllers/OrderController.php'],
      gitBranch: 'main',
    });

    const res = spawnSync('npx', ['tsx', join(ROOT, 'stacks/_shared/hooks/pre-compact.ts')], {
      cwd: dir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, SVS_TARGET: 'claude' },
      input: JSON.stringify({ session_id: 'sess-claude-1', trigger: 'auto' }),
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });

    assert.equal(res.status, 0);
    assert.ok(res.stdout.includes('SVS COMPACTION PRESERVATION CHECKLIST:'));
    assert.ok(res.stdout.includes('OrderController.php'));

    const saved = readSession(stateDir, 'sess-claude-1');
    assert.equal(saved?.needsPostCompactReinject, true);
    assert.ok(saved?.lastCompactedAt);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('post-compact records summary and increments compactCount silently for Grok/Kimi', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-postcompact-hook-'));
  try {
    const stateDir = getStateDir(dir);
    ensureStateDirs(stateDir);
    heartbeat(stateDir, 'sess-grok-1', 'PostToolUse', {
      target: 'grok',
      filesTouched: ['src/worker.ts'],
      gitBranch: 'main',
    });

    const res = spawnSync('npx', ['tsx', join(ROOT, 'stacks/_shared/hooks/post-compact.ts')], {
      cwd: dir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, SVS_TARGET: 'grok' },
      input: JSON.stringify({
        session_id: 'sess-grok-1',
        trigger: 'auto',
        compact_summary: 'Refactored worker queue backoff.',
      }),
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });

    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim(), '');

    const saved = readSession(stateDir, 'sess-grok-1');
    assert.equal(saved?.needsPostCompactReinject, true);
    assert.equal(saved?.compactCount, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Grok user config and hooks export include compaction threshold, memory, leader mode, and PostCompact', () => {
  const fullBlock = grokUserCompatBlock('php');
  assert.ok(fullBlock.includes('[cli]'));
  assert.ok(fullBlock.includes('use_leader = true'));
  assert.ok(fullBlock.includes('[session]'));
  assert.ok(fullBlock.includes('auto_compact_threshold_percent = 75'));
  assert.ok(fullBlock.includes('[memory]'));
  assert.ok(fullBlock.includes('enabled = true'));

  const noSession = grokUserCompatBlock('php', {
    includeCli: false,
    includeSession: false,
    includeMemory: false,
  });
  assert.ok(!noSession.includes('[cli]'));
  assert.ok(!noSession.includes('[session]'));
  assert.ok(!noSession.includes('[memory]'));

  // ensureCliUseLeader inserts use_leader = true inside existing [cli] without duplicating tables
  const patchedCli = ensureCliUseLeader('[cli]\ninstaller = "npm"\n\n[models]\ndefault = "grok-4.7"\n');
  assert.equal((patchedCli.match(/^\[cli\]/gm) || []).length, 1);
  assert.ok(patchedCli.includes('installer = "npm"'));
  assert.ok(patchedCli.includes('use_leader = true'));

  // Explicit user opt-out (use_leader = false) MUST be respected
  const optOut = ensureCliUseLeader('[cli]\ninstaller = "npm"\nuse_leader = false\n');
  assert.ok(optOut.includes('use_leader = false'));
  assert.ok(!optOut.includes('use_leader = true'));

  // Full exportGrokUserConfig merge against existing ~/.grok/config.toml with [cli]
  const fakeHome = mkdtempSync(join(tmpdir(), 'svs-grok-home-'));
  const prevHome = process.env['HOME'];
  try {
    process.env['HOME'] = fakeHome;
    mkdirSync(join(fakeHome, '.grok'), { recursive: true });
    writeFileSync(
      join(fakeHome, '.grok', 'config.toml'),
      '[cli]\ninstaller = "npm"\n\n[models]\ndefault = "grok-4.7"\n'
    );
    const res = exportGrokUserConfig({ force: true });
    assert.equal(res.written, true);
    const merged = readFileSync(join(fakeHome, '.grok', 'config.toml'), 'utf8');
    assert.equal((merged.match(/^\[cli\]/gm) || []).length, 1, 'must never emit duplicate [cli] table');
    assert.ok(merged.includes('use_leader = true'));
    assert.ok(merged.includes('installer = "npm"'));
  } finally {
    if (prevHome === undefined) delete process.env['HOME'];
    else process.env['HOME'] = prevHome;
    rmSync(fakeHome, { recursive: true, force: true });
  }

  const dir = mkdtempSync(join(tmpdir(), 'svs-grok-hooks-'));
  try {
    mkdirSync(join(dir, '.grok'), { recursive: true });
    writeFileSync(join(dir, '.grok', 'config.toml'), '');
    exportGrokHooks(dir, { force: true });
    const parsed = JSON.parse(readFileSync(join(dir, GROK_HOOKS_REL), 'utf8'));
    assert.ok(Array.isArray(parsed.hooks.PreCompact));
    assert.ok(Array.isArray(parsed.hooks.PostCompact));
    assert.ok(
      parsed.hooks.PostCompact[0].hooks[0].command.includes('svs-bridge.mjs grok post-compact')
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('exportClaudeUserConfig enables crossSessionInbound="accept" non-destructively and respects opt-outs', () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'svs-claude-home-'));
  const settingsPath = join(fakeHome, '.claude', 'settings.json');
  const prevEnv = process.env['SVS_CLAUDE_CROSS_SESSION_INBOUND'];
  try {
    delete process.env['SVS_CLAUDE_CROSS_SESSION_INBOUND'];

    // 1. Missing file -> needs update -> creates with crossSessionInbound: "accept"
    assert.equal(claudeUserConfigNeedsUpdate(fakeHome), true);
    const created = exportClaudeUserConfig({ homeDir: fakeHome });
    assert.equal(created.written, true);
    assert.equal(created.value, 'accept');
    assert.equal(readClaudeCrossSessionInbound(settingsPath).value, 'accept');
    assert.equal(claudeUserConfigNeedsUpdate(fakeHome), false);

    // 2. Idempotent second call -> no-op
    const second = exportClaudeUserConfig({ homeDir: fakeHome });
    assert.equal(second.written, false);

    // 3. Preserves existing user keys when merging into an existing settings.json
    writeFileSync(
      settingsPath,
      JSON.stringify({ model: 'opus', skipDangerousModePermissionPrompt: true }, null, 2) + '\n'
    );
    assert.equal(claudeUserConfigNeedsUpdate(fakeHome), true);
    const merged = exportClaudeUserConfig({ homeDir: fakeHome });
    assert.equal(merged.written, true);
    const afterMerge = JSON.parse(readFileSync(settingsPath, 'utf8'));
    assert.equal(afterMerge.model, 'opus');
    assert.equal(afterMerge.skipDangerousModePermissionPrompt, true);
    assert.equal(afterMerge.crossSessionInbound, 'accept');

    // 4. Respects explicit user "hold" and "refuse" opt-outs (never overwrites)
    for (const optOutVal of ['hold', 'refuse'] as const) {
      writeFileSync(settingsPath, JSON.stringify({ crossSessionInbound: optOutVal }, null, 2) + '\n');
      assert.equal(claudeUserConfigNeedsUpdate(fakeHome), false);
      const skipped = exportClaudeUserConfig({ homeDir: fakeHome, force: true });
      assert.equal(skipped.written, false);
      assert.equal(readClaudeCrossSessionInbound(settingsPath).value, optOutVal);
    }

    // 5. Fails open without corrupting malformed JSON
    writeFileSync(settingsPath, '{ malformed json');
    assert.equal(claudeUserConfigNeedsUpdate(fakeHome), false);
    const bad = exportClaudeUserConfig({ homeDir: fakeHome, force: true });
    assert.equal(bad.written, false);
    assert.equal(readFileSync(settingsPath, 'utf8'), '{ malformed json');

    // 6. Respects SVS_CLAUDE_CROSS_SESSION_INBOUND=0 env opt-out
    writeFileSync(settingsPath, JSON.stringify({ model: 'opus' }) + '\n');
    process.env['SVS_CLAUDE_CROSS_SESSION_INBOUND'] = '0';
    assert.equal(claudeUserConfigNeedsUpdate(fakeHome), false);
    const envSkipped = exportClaudeUserConfig({ homeDir: fakeHome, force: true });
    assert.equal(envSkipped.written, false);
  } finally {
    if (prevEnv === undefined) delete process.env['SVS_CLAUDE_CROSS_SESSION_INBOUND'];
    else process.env['SVS_CLAUDE_CROSS_SESSION_INBOUND'] = prevEnv;
    rmSync(fakeHome, { recursive: true, force: true });
  }
});
