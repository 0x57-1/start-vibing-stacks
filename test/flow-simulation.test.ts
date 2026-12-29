/**
 * Multi-Model Execution Flow Simulation & BypassMode Test Suite
 *
 * Exercises real hook scripts + `svs-bridge.mjs` + `scope.ts` + `peers.ts`
 * across all 5 targets (Claude, Codex CLI, Cursor, Grok, Kimi) in live
 * temporary git repos, plus unified BypassMode / folder-trust / CLI config tests.
 *
 * Run: npx tsx test/flow-simulation.test.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  buildLaunchArgs,
  ensureCodexFolderTrust,
  ensureGrokFolderTrust,
  isBypassEnabled,
} from '../src/targets/launch.js';
import { exportCursorCliConfig, CURSOR_CLI_CONFIG_REL } from '../src/targets/cursor-rules.js';
import { exportKimiLocal, KIMI_LOCAL_REL } from '../src/targets/kimi-local.js';
import { mcpExportNeedsUpdate } from '../src/targets/manifest.js';
import { countPendingTargetUpdates } from '../src/targets/status.js';
import { syncTargets } from '../src/targets/sync.js';
import {
  archiveSession,
  ensureStateDirs,
  getInboxPath,
  getStateDir,
  listActiveLeases,
  readArchivedSession,
  readRecentHandoffs,
  readSession,
} from '../stacks/_shared/hooks/_state.js';
import {
  describeWakeCapability,
  encodeGrokLeaderFrame,
  wakeCodexSession,
  wakeCursorSession,
  wakeGrokSession,
  wakeKimiSession,
} from '../stacks/_shared/hooks/_wake.js';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

function makeProject(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `svs-flow-${prefix}-`));
  const hooksDst = path.join(dir, '.claude', 'hooks');
  fs.mkdirSync(hooksDst, { recursive: true });
  const hooksSrc = path.join(process.cwd(), 'stacks', '_shared', 'hooks');
  for (const f of fs.readdirSync(hooksSrc)) {
    if (f.endsWith('.ts') || f.endsWith('.mjs')) {
      fs.copyFileSync(path.join(hooksSrc, f), path.join(hooksDst, f));
    }
  }
  fs.mkdirSync(path.join(dir, '.claude', 'config'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, '.claude', 'config', 'active-project.json'),
    JSON.stringify({ name: 'flow-demo', stack: 'nodejs', framework: 'fastify', database: 'none' }),
    'utf8',
  );
  fs.writeFileSync(
    path.join(dir, 'CLAUDE.md'),
    [
      '# flow-demo',
      '',
      '## Recent Changes',
      '',
      '### 2026-12-04 · main · v0.1.0',
      'Initial commit.',
      '',
      '## 30 Seconds Overview',
      'Demo project.',
      '',
      '## Stack',
      'Node.js',
      '',
      '## Critical Rules',
      'Keep tests green.',
      '',
      '## FORBIDDEN',
      'Never commit secrets.',
      '',
    ].join('\n'),
    'utf8',
  );
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'shared.ts'), 'export const x = 1;\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 1;\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'src', 'b.ts'), 'export const b = 1;\n', 'utf8');

  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  spawnSync('git', ['config', 'user.name', 'Test Bot'], { cwd: dir });
  spawnSync('git', ['add', 'CLAUDE.md', 'src'], { cwd: dir });
  spawnSync('git', ['commit', '-q', '-m', 'chore: init'], { cwd: dir });
  return dir;
}

function runBridge(
  dir: string,
  target: 'kimi' | 'grok' | 'codex' | 'cursor',
  hookBase: string,
  payload: unknown,
  extraEnv: Record<string, string> = {},
): SpawnSyncReturns<string> {
  const bridge = path.join(dir, '.claude', 'hooks', 'svs-bridge.mjs');
  return spawnSync(process.execPath, [bridge, target, hookBase], {
    cwd: dir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...extraEnv },
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 30000,
  });
}

function runClaudeHook(
  dir: string,
  hookBase: string,
  payload: unknown,
  extraEnv: Record<string, string> = {},
): SpawnSyncReturns<string> {
  const hook = path.join(dir, '.claude', 'hooks', `${hookBase}.ts`);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, SVS_TARGET: 'claude', ...extraEnv };
  const input = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return process.platform === 'win32'
    ? spawnSync(`npx tsx "${hook}"`, { cwd: dir, env, input, encoding: 'utf8', timeout: 30000, shell: true })
    : spawnSync('npx', ['tsx', hook], { cwd: dir, env, input, encoding: 'utf8', timeout: 30000 });
}

function runCliHook(dir: string, script: 'scope.ts' | 'peers.ts', args: string[], extraEnv: Record<string, string> = {}): SpawnSyncReturns<string> {
  const hook = path.join(dir, '.claude', 'hooks', script);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, ...extraEnv };
  return process.platform === 'win32'
    ? spawnSync(`npx tsx "${hook}" ${args.map((a) => JSON.stringify(a)).join(' ')}`, {
        cwd: dir,
        env,
        encoding: 'utf8',
        timeout: 30000,
        shell: true,
      })
    : spawnSync('npx', ['tsx', hook, ...args], { cwd: dir, env, encoding: 'utf8', timeout: 30000 });
}

console.log('flow-simulation.test.ts');

// ---------------------------------------------------------------------------
// 1. Full lifecycle simulation across ALL 5 models
// ---------------------------------------------------------------------------
test('full lifecycle (SessionStart → UPS → PreToolUse → PostToolUse → PreCompact → SessionEnd) works cleanly for all 5 models', () => {
  const dir = makeProject('lifecycle');
  try {
    // Claude direct
    const cStart = runClaudeHook(dir, 'session-start', { session_id: 'claude-1', cwd: dir, source: 'startup' });
    assert.equal(cStart.status, 0);
    assert.ok(JSON.parse(cStart.stdout).systemMessage.includes('target=claude'));

    const cUps = runClaudeHook(dir, 'user-prompt-submit', {
      session_id: 'claude-1',
      cwd: dir,
      prompt: 'Fix the login bug in src/a.ts',
    });
    assert.equal(cUps.status, 0);
    assert.ok(JSON.parse(cUps.stdout).systemMessage.includes('TASK WORKFLOW'));

    // Codex via svs-bridge
    const xStart = runBridge(dir, 'codex', 'session-start', {
      session_id: 'codex-thr-1',
      cwd: dir,
      hook_event_name: 'SessionStart',
    });
    assert.equal(xStart.status, 0);
    const xStartJson = JSON.parse(xStart.stdout);
    assert.equal(xStartJson.hookSpecificOutput?.hookEventName, 'SessionStart');
    assert.ok(xStartJson.hookSpecificOutput?.additionalContext.includes('target=codex'));

    const xUps = runBridge(dir, 'codex', 'user-prompt-submit', {
      session_id: 'codex-thr-1',
      cwd: dir,
      prompt: 'Refactor src/b.ts',
    });
    assert.equal(xUps.status, 0);
    const xUpsJson = JSON.parse(xUps.stdout);
    assert.ok(xUpsJson.hookSpecificOutput?.additionalContext.includes('CODEX WORKFLOW'));

    // Cursor via svs-bridge (camelCase events + conversation_id + workspace_roots)
    const uStart = runBridge(dir, 'cursor', 'session-start', {
      conversation_id: 'cursor:conv-1',
      workspace_roots: [dir],
      hook_event_name: 'sessionStart',
    });
    assert.equal(uStart.status, 0);
    const uStartJson = JSON.parse(uStart.stdout);
    assert.ok(uStartJson.additional_context.includes('target=cursor'));

    const uUps = runBridge(dir, 'cursor', 'user-prompt-submit', {
      conversation_id: 'cursor:conv-1',
      workspace_roots: [dir],
      hook_event_name: 'beforeSubmitPrompt',
      prompt: 'Add tests for src/shared.ts',
    });
    assert.equal(uUps.status, 0);
    assert.equal(JSON.parse(uUps.stdout).continue, true);

    // Grok via svs-bridge
    const gStart = runBridge(dir, 'grok', 'session-start', {
      session_id: 'grok-1',
      cwd: dir,
      hook_event_name: 'SessionStart',
    });
    assert.equal(gStart.status, 0);
    assert.ok(JSON.parse(gStart.stdout).hookSpecificOutput?.additionalContext.includes('target=grok'));

    const gUps = runBridge(dir, 'grok', 'user-prompt-submit', {
      session_id: 'grok-1',
      cwd: dir,
      prompt: 'Update src/a.ts',
    });
    assert.equal(gUps.status, 0);
    assert.ok(JSON.parse(gUps.stdout).hookSpecificOutput?.additionalContext.includes('GROK WORK'));

    // Kimi via svs-bridge
    const kStart = runBridge(dir, 'kimi', 'session-start', {
      session_id: 'session_kimi-1',
      cwd: dir,
      hook_event_name: 'SessionStart',
    });
    assert.equal(kStart.status, 0);
    assert.ok(kStart.stdout.includes('target=kimi'));

    // PreCompact across Cursor + Codex (must exit 0, arm restore)
    const xCompact = runBridge(dir, 'codex', 'pre-compact', { session_id: 'codex-thr-1', cwd: dir });
    assert.equal(xCompact.status, 0);
    assert.equal(readSession(getStateDir(dir), 'codex-thr-1')?.needsPostCompactReinject, true);

    // SessionEnd archives sessions cleanly
    for (const [tgt, sid] of [
      ['codex', 'codex-thr-1'],
      ['cursor', 'cursor:conv-1'],
      ['grok', 'grok-1'],
      ['kimi', 'session_kimi-1'],
    ] as const) {
      const end = runBridge(dir, tgt, 'stop-validator', {
        ...(tgt === 'cursor'
          ? { conversation_id: sid, workspace_roots: [dir], hook_event_name: 'sessionEnd' }
          : { session_id: sid, cwd: dir, hook_event_name: 'SessionEnd' }),
      });
      assert.equal(end.status, 0, `${tgt} SessionEnd must exit 0`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 2. Cross-model 5-way lease collision & auto-release after scoped commit
// ---------------------------------------------------------------------------
test('cross-model collision: Codex apply_patch edit blocks Cursor, Grok, Kimi, and Claude until Codex commits', () => {
  const dir = makeProject('collision');
  try {
    // Codex starts session and edits src/shared.ts via apply_patch
    runBridge(dir, 'codex', 'session-start', { session_id: 'codex-owner', cwd: dir });
    fs.writeFileSync(path.join(dir, 'src', 'shared.ts'), 'export const x = 2;\n', 'utf8');
    const post = runBridge(dir, 'codex', 'post-tool-use', {
      session_id: 'codex-owner',
      cwd: dir,
      tool_name: 'apply_patch',
      tool_input: { input: '*** Begin Patch\n*** Update File: src/shared.ts\n*** End Patch' },
    });
    assert.equal(post.status, 0);
    assert.equal(listActiveLeases(getStateDir(dir)).length, 1);

    // Cursor preToolUse -> DENY (exit 2 + permission: deny)
    const cursorDeny = runBridge(dir, 'cursor', 'pre-tool-use', {
      conversation_id: 'cursor:peer',
      workspace_roots: [dir],
      hook_event_name: 'preToolUse',
      tool_name: 'StrReplace',
      tool_input: { file_path: path.join(dir, 'src/shared.ts') },
    });
    assert.equal(cursorDeny.status, 2);
    assert.equal(JSON.parse(cursorDeny.stdout).permission, 'deny');

    // Grok PreToolUse (search_replace) -> DENY (exit 2 + decision: deny)
    const grokDeny = runBridge(dir, 'grok', 'pre-tool-use', {
      session_id: 'grok-peer',
      cwd: dir,
      tool_name: 'search_replace',
      tool_input: { path: 'src/shared.ts' },
    });
    assert.equal(grokDeny.status, 2);
    assert.equal(JSON.parse(grokDeny.stdout).decision, 'deny');

    // Kimi PreToolUse (WriteFile) -> DENY (exit 2)
    const kimiDeny = runBridge(dir, 'kimi', 'pre-tool-use', {
      session_id: 'session_kimi-peer',
      cwd: dir,
      tool_name: 'WriteFile',
      tool_input: { file_path: path.join(dir, 'src/shared.ts') },
    });
    assert.equal(kimiDeny.status, 2);
    assert.equal(JSON.parse(kimiDeny.stdout).hookSpecificOutput?.permissionDecision, 'deny');

    // Claude PreToolUse (Edit) -> BLOCK
    const claudeDeny = runClaudeHook(dir, 'pre-tool-use', {
      session_id: 'claude-peer',
      cwd: dir,
      tool_name: 'Edit',
      tool_input: { file_path: path.join(dir, 'src/shared.ts') },
    });
    assert.equal(claudeDeny.status, 0);
    assert.equal(JSON.parse(claudeDeny.stdout).decision, 'block');

    // Codex commits via scope.ts -> lease clears immediately & handoff is logged
    const commitRes = runCliHook(dir, 'scope.ts', ['commit', '--session', 'codex-owner', 'feat: update shared']);
    assert.equal(commitRes.status, 0, `scope commit failed: ${commitRes.stdout} ${commitRes.stderr}`);
    assert.equal(listActiveLeases(getStateDir(dir)).length, 0);

    // Cursor can now edit freely
    const cursorAllow = runBridge(dir, 'cursor', 'pre-tool-use', {
      conversation_id: 'cursor:peer',
      workspace_roots: [dir],
      hook_event_name: 'preToolUse',
      tool_name: 'Edit',
      tool_input: { file_path: path.join(dir, 'src/shared.ts') },
    });
    assert.equal(cursorAllow.status, 0);
    assert.equal(JSON.parse(cursorAllow.stdout).permission, 'allow');

    // New Grok session sees Codex's commit in RECENT CROSS-MODEL HANDOFFS
    const grokStart = runBridge(dir, 'grok', 'session-start', { session_id: 'grok-observer', cwd: dir });
    assert.equal(grokStart.status, 0);
    assert.ok(
      JSON.parse(grokStart.stdout).hookSpecificOutput?.additionalContext.includes('update shared'),
      'handoff from Codex commit must surface in Grok SessionStart',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 3. Peer inbox & post-compact restore are lossless on Cursor (colon session IDs)
// ---------------------------------------------------------------------------
test('Cursor beforeSubmitPrompt & afterFileEdit never drop queued peer inbox; postToolUse delivers on any tool', () => {
  const dir = makeProject('inbox-colon');
  try {
    const sid = 'cursor:workspace:42';
    const stateDir = getStateDir(dir);
    const inboxFile = getInboxPath(stateDir, sid);

    runBridge(dir, 'cursor', 'session-start', {
      conversation_id: sid,
      workspace_roots: [dir],
      hook_event_name: 'sessionStart',
    });

    // Arm post-compact restore AND queue a peer inbox message
    const compact = runBridge(dir, 'cursor', 'pre-compact', {
      conversation_id: sid,
      workspace_roots: [dir],
      hook_event_name: 'preCompact',
    });
    assert.equal(compact.status, 0);
    assert.equal(readSession(stateDir, sid)?.needsPostCompactReinject, true);

    const notify = runCliHook(dir, 'peers.ts', ['notify', sid, 'Please leave src/a.ts for me']);
    assert.equal(notify.status, 0, `peers notify failed: ${notify.stdout} ${notify.stderr}`);
    assert.equal(fs.existsSync(inboxFile), true, 'inbox file should exist after peers notify');

    // 1) Cursor beforeSubmitPrompt returns {continue:true} only — MUST NOT drain inbox or clear compact restore!
    const before = runBridge(dir, 'cursor', 'user-prompt-submit', {
      conversation_id: sid,
      workspace_roots: [dir],
      hook_event_name: 'beforeSubmitPrompt',
      prompt: 'Inspect src/b.ts and explain what it does',
    });
    assert.equal(before.status, 0);
    assert.deepEqual(JSON.parse(before.stdout), { continue: true });
    assert.equal(fs.existsSync(inboxFile), true, 'beforeSubmitPrompt must NOT drain Cursor inbox');
    assert.equal(
      readSession(stateDir, sid)?.needsPostCompactReinject,
      true,
      'beforeSubmitPrompt must NOT clear Cursor needsPostCompactReinject',
    );

    // 2) Cursor afterFileEdit is observe-only ({}) — records touch/lease, MUST NOT drain inbox or clear restore!
    const afterEdit = runBridge(dir, 'cursor', 'post-tool-use', {
      conversation_id: sid,
      workspace_roots: [dir],
      hook_event_name: 'afterFileEdit',
      file_path: path.join(dir, 'src/b.ts'),
    });
    assert.equal(afterEdit.status, 0);
    assert.deepEqual(JSON.parse(afterEdit.stdout), {});
    assert.equal(fs.existsSync(inboxFile), true, 'afterFileEdit must NOT drain Cursor inbox');
    assert.equal(
      readSession(stateDir, sid)?.needsPostCompactReinject,
      true,
      'afterFileEdit must NOT clear Cursor needsPostCompactReinject',
    );
    assert.ok(
      readSession(stateDir, sid)?.filesTouched.includes('src/b.ts'),
      'afterFileEdit should still record the touched file',
    );

    // 3) Cursor postToolUse on a NON-EDIT tool (Read) delivers BOTH inbox + post-compact restore via additional_context,
    //    drains inbox once, and does NOT record src/a.ts as a touched/leased file.
    const readPost = runBridge(dir, 'cursor', 'post-tool-use', {
      conversation_id: sid,
      workspace_roots: [dir],
      hook_event_name: 'postToolUse',
      tool_name: 'Read',
      tool_input: { file_path: path.join(dir, 'src/a.ts') },
    });
    assert.equal(readPost.status, 0);
    const readOut = JSON.parse(readPost.stdout);
    assert.ok(
      readOut.additional_context?.includes('Please leave src/a.ts for me'),
      `expected inbox message in postToolUse additional_context, got: ${readPost.stdout}`,
    );
    assert.ok(
      readOut.additional_context?.includes('POST-COMPACT CONTEXT RESTORE'),
      `expected post-compact restore in postToolUse additional_context, got: ${readPost.stdout}`,
    );
    assert.equal(fs.existsSync(inboxFile), false, 'postToolUse should drain inbox after delivery');
    assert.equal(
      readSession(stateDir, sid)?.needsPostCompactReinject,
      false,
      'postToolUse should clear needsPostCompactReinject after delivery',
    );
    assert.ok(
      !readSession(stateDir, sid)?.filesTouched.includes('src/a.ts'),
      'non-edit Read postToolUse must NOT record a file touch',
    );
    assert.ok(
      !listActiveLeases(stateDir).some((l) => l.file === 'src/a.ts'),
      'non-edit Read postToolUse must NOT acquire a file lease',
    );

    // 4) Subsequent non-edit postToolUse hits fast-path and emits {} (no duplicate delivery)
    const secondRead = runBridge(dir, 'cursor', 'post-tool-use', {
      conversation_id: sid,
      workspace_roots: [dir],
      hook_event_name: 'postToolUse',
      tool_name: 'Read',
      tool_input: { file_path: path.join(dir, 'src/a.ts') },
    });
    assert.equal(secondRead.status, 0);
    assert.deepEqual(JSON.parse(secondRead.stdout), {});

    // 5) postToolUseFailure also delivers queued inbox without recording a failed edit touch
    const notify2 = runCliHook(dir, 'peers.ts', ['notify', sid, 'Heads up: CI is red']);
    assert.equal(notify2.status, 0);
    const failedPost = runBridge(dir, 'cursor', 'post-tool-use', {
      conversation_id: sid,
      workspace_roots: [dir],
      hook_event_name: 'postToolUseFailure',
      tool_name: 'Write',
      tool_input: { file_path: path.join(dir, 'src/failed.ts') },
    });
    assert.equal(failedPost.status, 0);
    const failedOut = JSON.parse(failedPost.stdout);
    assert.ok(failedOut.additional_context?.includes('Heads up: CI is red'));
    assert.ok(
      !readSession(stateDir, sid)?.filesTouched.includes('src/failed.ts'),
      'postToolUseFailure must NOT record a failed edit touch',
    );

    // 6) Non-Cursor targets (e.g. Grok / Codex) still drain & deliver directly on UserPromptSubmit
    runBridge(dir, 'codex', 'session-start', { session_id: 'codex-inbox-1', cwd: dir });
    const notifyCodex = runCliHook(dir, 'peers.ts', ['notify', 'codex-inbox-1', 'Codex peer ping']);
    assert.equal(notifyCodex.status, 0);
    const codexUps = runBridge(dir, 'codex', 'user-prompt-submit', {
      session_id: 'codex-inbox-1',
      cwd: dir,
      prompt: 'Check status of src/a.ts',
    });
    assert.equal(codexUps.status, 0);
    assert.ok(
      JSON.parse(codexUps.stdout).hookSpecificOutput?.additionalContext?.includes('Codex peer ping'),
      'Codex UserPromptSubmit must still drain & deliver peer inbox immediately',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 4. plan-gate respects BypassMode and skips non-Claude targets
// ---------------------------------------------------------------------------
test('plan-gate emits one-shot non-blocking systemMessage in Claude (never ask) and skips non-Claude models', () => {
  const dir = makeProject('plan-gate');
  try {
    const stateDir = getStateDir(dir);
    ensureStateDirs(stateDir);
    const fiveFiles = ['src/f1.ts', 'src/f2.ts', 'src/f3.ts', 'src/f4.ts', 'src/f5.ts'];

    // Seed Claude bypass session with 4 touched files
    runClaudeHook(dir, 'session-start', { session_id: 'c-bypass', cwd: dir });
    for (const f of fiveFiles.slice(0, 4)) {
      runClaudeHook(dir, 'post-tool-use', {
        session_id: 'c-bypass',
        cwd: dir,
        tool_name: 'Edit',
        tool_input: { file_path: path.join(dir, f) },
      });
    }
    const bypassGate = runClaudeHook(
      dir,
      'plan-gate',
      {
        session_id: 'c-bypass',
        cwd: dir,
        permission_mode: 'bypassPermissions',
        tool_name: 'Edit',
        tool_input: { file_path: path.join(dir, fiveFiles[4]!) },
      },
      { SVS_BYPASS: '1' },
    );
    assert.equal(bypassGate.status, 0);
    const bypassOut = JSON.parse(bypassGate.stdout);
    assert.equal(bypassOut.hookSpecificOutput, undefined, 'plan-gate must NEVER return permissionDecision: ask');
    assert.ok(bypassOut.systemMessage?.includes('plan-gate'));

    // Even in default/plan mode (or background subagent without permission_mode),
    // plan-gate emits a ONE-SHOT non-blocking systemMessage — NEVER `ask` (which hangs subagents)
    runClaudeHook(dir, 'session-start', { session_id: 'c-plan', cwd: dir });
    for (const f of fiveFiles.slice(0, 4)) {
      runClaudeHook(dir, 'post-tool-use', {
        session_id: 'c-plan',
        cwd: dir,
        tool_name: 'Edit',
        tool_input: { file_path: path.join(dir, f) },
      });
    }
    const planGate1 = runClaudeHook(
      dir,
      'plan-gate',
      {
        session_id: 'c-plan',
        cwd: dir,
        permission_mode: 'plan',
        tool_name: 'Edit',
        tool_input: { file_path: path.join(dir, fiveFiles[4]!) },
      },
      { SVS_BYPASS: '0' },
    );
    const pg1 = JSON.parse(planGate1.stdout);
    assert.equal(pg1.hookSpecificOutput, undefined, 'plan-gate v1.5.0 must never emit permissionDecision: ask');
    assert.ok(pg1.systemMessage?.includes('plan-gate'));
    assert.ok(pg1.systemMessage?.includes('claude-sonnet-5-5'));
    assert.ok(pg1.systemMessage?.includes('advisor'));

    const planGate2 = runClaudeHook(
      dir,
      'plan-gate',
      {
        session_id: 'c-plan',
        cwd: dir,
        permission_mode: 'plan',
        tool_name: 'Edit',
        tool_input: { file_path: path.join(dir, 'src/f6.ts') },
      },
      { SVS_BYPASS: '0' },
    );
    const pg2 = JSON.parse(planGate2.stdout);
    assert.equal(pg2.hookSpecificOutput, undefined, 'plan-gate must be one-shot');
    assert.equal(pg2.systemMessage, undefined, 'plan-gate must not repeat on 6th file');

    // Non-Claude (Codex) -> completely skipped, zero claude-sonnet-5-5 text
    runBridge(dir, 'codex', 'session-start', { session_id: 'x-many', cwd: dir });
    for (const f of fiveFiles.slice(0, 4)) {
      runBridge(dir, 'codex', 'post-tool-use', {
        session_id: 'x-many',
        cwd: dir,
        tool_name: 'apply_patch',
        tool_input: { input: `*** Begin Patch\n*** Update File: ${f}\n*** End Patch` },
      });
    }
    const codexGate = runBridge(dir, 'codex', 'plan-gate', {
      session_id: 'x-many',
      cwd: dir,
      tool_name: 'Edit',
      tool_input: { file_path: path.join(dir, fiveFiles[4]!) },
    });
    assert.equal(codexGate.status, 0);
    assert.ok(!codexGate.stdout.includes('claude-sonnet'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 5. Stop validator protocol compliance across all 5 harnesses
// ---------------------------------------------------------------------------
test('stop-validator obeys each harness Stop protocol (dirty block, clean approve, anti-loop, channel_closed)', () => {
  const dir = makeProject('stop');
  try {
    // Clean Codex Stop -> MUST emit empty stdout + exit 0 (never decision: "approve")
    runBridge(dir, 'codex', 'session-start', { session_id: 'x-clean', cwd: dir });
    const codexClean = runBridge(dir, 'codex', 'stop-validator', {
      session_id: 'x-clean',
      cwd: dir,
      hook_event_name: 'Stop',
    });
    assert.equal(codexClean.status, 0);
    assert.equal(codexClean.stdout.trim(), '', 'Codex Stop allow must NOT emit decision: approve');

    // Dirty Codex Stop -> decision: block + Codex-native finalize hint (not Claude Task)
    fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 99;\n', 'utf8');
    runBridge(dir, 'codex', 'post-tool-use', {
      session_id: 'x-clean',
      cwd: dir,
      tool_name: 'apply_patch',
      tool_input: { input: '*** Begin Patch\n*** Update File: src/a.ts\n*** End Patch' },
    });
    const codexDirty = runBridge(dir, 'codex', 'stop-validator', {
      session_id: 'x-clean',
      cwd: dir,
      hook_event_name: 'Stop',
    });
    assert.equal(codexDirty.status, 0);
    const codexDirtyJson = JSON.parse(codexDirty.stdout);
    assert.equal(codexDirtyJson.decision, 'block');
    assert.ok(!codexDirtyJson.reason.includes('Task / spawn'));

    // Anti-loop: stop_hook_active=true approves immediately
    const codexLoop = runBridge(dir, 'codex', 'stop-validator', {
      session_id: 'x-clean',
      cwd: dir,
      hook_event_name: 'Stop',
      stop_hook_active: true,
    });
    assert.equal(codexLoop.status, 0);
    assert.equal(codexLoop.stdout.trim(), '');

    // Grok observe-only channel_closed -> silent allow (empty stdout, exit 0)
    const grokClose = runBridge(dir, 'grok', 'stop-validator', {
      session_id: 'x-clean',
      cwd: dir,
      hook_event_name: 'Stop',
      reason: 'channel_closed',
    });
    assert.equal(grokClose.status, 0);
    assert.equal(grokClose.stdout.trim(), '');

    // Cursor Stop -> observe-only {} + exit 0
    const cursorStop = runBridge(dir, 'cursor', 'stop-validator', {
      conversation_id: 'x-clean',
      workspace_roots: [dir],
      hook_event_name: 'stop',
    });
    assert.equal(cursorStop.status, 0);
    assert.equal(cursorStop.stdout.trim(), '{}');

    // Kimi dirty Stop -> exit 2 + deny JSON
    const kimiDirty = runBridge(dir, 'kimi', 'stop-validator', {
      session_id: 'x-clean',
      cwd: dir,
      hook_event_name: 'Stop',
    });
    assert.equal(kimiDirty.status, 2);

    // Direct CLI invocation with --session <id> / --session=<id> / CLAUDE_SESSION_ID (empty stdin)
    // must honor the session instead of silently false-passing with sessionId=undefined.
    const hookPath = path.join(dir, '.claude', 'hooks', 'stop-validator.ts');
    const runnerPath = path.join(dir, '.claude', 'hooks', 'svs-run.mjs');
    const cliFlag = spawnSync(process.execPath, [runnerPath, 'stop-validator', '--session', 'x-clean'], {
      cwd: dir,
      input: '',
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_SESSION_ID: '' },
    });
    assert.equal(cliFlag.status, 0, `stop-validator --session failed: ${cliFlag.stderr}`);
    const cliFlagJson = JSON.parse(cliFlag.stdout);
    assert.equal(cliFlagJson.decision, 'block', 'stop-validator --session <id> must block on dirty session files');

    const cliEq = spawnSync(process.execPath, [runnerPath, 'stop-validator', '--session=x-clean'], {
      cwd: dir,
      input: '',
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_SESSION_ID: '' },
    });
    assert.equal(cliEq.status, 0, `stop-validator --session= failed: ${cliEq.stderr}`);
    assert.equal(JSON.parse(cliEq.stdout).decision, 'block', 'stop-validator --session=<id> must block');

    const envRes = spawnSync(process.execPath, [runnerPath, 'stop-validator'], {
      cwd: dir,
      input: '',
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_SESSION_ID: 'x-clean' },
    });
    assert.equal(envRes.status, 0, `stop-validator env CLAUDE_SESSION_ID failed: ${envRes.stderr}`);
    assert.equal(JSON.parse(envRes.stdout).decision, 'block', 'stop-validator with CLAUDE_SESSION_ID must block');
    assert.ok(fs.existsSync(hookPath));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('stop-validator secret scan ignores historical fixtures and blocks only the current diff', () => {
  const dir = makeProject('secrets');
  const fixture = `const stripe = "sk_live_${'ABCDEFGHIJKLMNOPQRSTUV'}";\n`;
  try {
    fs.writeFileSync(path.join(dir, 'fixture.ts'), fixture, 'utf8');
    spawnSync('git', ['add', 'fixture.ts'], { cwd: dir });
    spawnSync('git', ['commit', '-q', '-m', 'test: historical fixture'], { cwd: dir });
    fs.writeFileSync(path.join(dir, 'ok.ts'), 'export const ok = 1;\n', 'utf8');
    spawnSync('git', ['add', 'ok.ts'], { cwd: dir });
    spawnSync('git', ['commit', '-q', '-m', 'test: later clean commit'], { cwd: dir });

    runBridge(dir, 'codex', 'session-start', { session_id: 'secrets-clean', cwd: dir });
    const historical = runBridge(dir, 'codex', 'stop-validator', {
      session_id: 'secrets-clean',
      cwd: dir,
      hook_event_name: 'Stop',
    });
    assert.equal(historical.status, 0);
    assert.equal(historical.stdout.trim(), '', 'historical fixture commits must not trip the current-diff secret scan');

    fs.writeFileSync(path.join(dir, 'leak.ts'), fixture, 'utf8');
    spawnSync('git', ['add', 'leak.ts'], { cwd: dir });
    spawnSync('git', ['commit', '-q', '-m', 'test: leaked fixture'], { cwd: dir });
    const leaked = runBridge(dir, 'codex', 'stop-validator', {
      session_id: 'secrets-clean',
      cwd: dir,
      hook_event_name: 'Stop',
    });
    assert.equal(leaked.status, 0);
    assert.ok(
      leaked.stdout.trim(),
      `stop-validator must emit JSON when HEAD contains a live secret fixture; stderr=${leaked.stderr}`,
    );
    const leakedJson = JSON.parse(leaked.stdout);
    assert.equal(leakedJson.decision, 'block');
    assert.match(String(leakedJson.reason), /Potential secrets detected/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 6. Multi-instance scoped commit isolation (Claude + Codex editing simultaneously)
// ---------------------------------------------------------------------------
test('scope.ts commit isolates Claude edits from concurrent Codex dirty edits in the same worktree', () => {
  const dir = makeProject('scoped-commit');
  try {
    runClaudeHook(dir, 'session-start', { session_id: 'claude-iso', cwd: dir });
    runBridge(dir, 'codex', 'session-start', { session_id: 'codex-iso', cwd: dir });

    fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 42;\n', 'utf8');
    runClaudeHook(dir, 'post-tool-use', {
      session_id: 'claude-iso',
      cwd: dir,
      tool_name: 'Edit',
      tool_input: { file_path: path.join(dir, 'src/a.ts') },
    });

    fs.writeFileSync(path.join(dir, 'src', 'b.ts'), 'export const b = 99;\n', 'utf8');
    runBridge(dir, 'codex', 'post-tool-use', {
      session_id: 'codex-iso',
      cwd: dir,
      tool_name: 'apply_patch',
      tool_input: { input: '*** Begin Patch\n*** Update File: src/b.ts\n*** End Patch' },
    });

    const res = runCliHook(dir, 'scope.ts', ['commit', '--session', 'claude-iso', 'feat: isolated claude commit']);
    assert.equal(res.status, 0, `scope commit failed: ${res.stdout} ${res.stderr}`);

    // Verify HEAD commit only contains src/a.ts, and src/b.ts is still dirty for Codex
    const committed = spawnSync('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD'], {
      cwd: dir,
      encoding: 'utf8',
    }).stdout.trim();
    assert.equal(committed, 'src/a.ts');

    const remainingDirty = spawnSync('git', ['status', '--porcelain'], {
      cwd: dir,
      encoding: 'utf8',
    }).stdout.trim();
    assert.ok(remainingDirty.includes('src/b.ts'), 'Codex dirty file must remain untouched');
    assert.ok(!remainingDirty.includes('src/a.ts'), 'Claude file must be committed');
    assert.ok(readRecentHandoffs(getStateDir(dir), 5).some((h) => h.summary.includes('isolated claude commit')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 7. Fail-open resilience on corrupt stdin / corrupt state / missing hook
// ---------------------------------------------------------------------------
test('svs-bridge.mjs fails open cleanly on corrupt stdin, corrupt state JSON, and missing hook', () => {
  const dir = makeProject('resilience');
  try {
    const stateDir = getStateDir(dir);
    ensureStateDirs(stateDir);
    fs.writeFileSync(path.join(stateDir, 'sessions', 'corrupt.json'), '{broken json', 'utf8');

    const cursorBad = runBridge(dir, 'cursor', 'pre-tool-use', '{not valid json');
    assert.equal(cursorBad.status, 0);
    assert.equal(JSON.parse(cursorBad.stdout).permission, 'allow');

    const grokMissing = runBridge(dir, 'grok', 'nonexistent-hook', '{}');
    assert.equal(grokMissing.status, 0);

    const codexEmpty = runBridge(dir, 'codex', 'pre-tool-use', '{}');
    assert.equal(codexEmpty.status, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 8. Unified BypassMode, Folder Trust (Codex + Grok), Kimi auto, Cursor CLI config
// ---------------------------------------------------------------------------
test('buildLaunchArgs produces true BypassMode and Safe flags for Claude, Codex, Kimi, and Grok (fresh & resume)', () => {
  // Fresh BypassMode (default)
  assert.deepEqual(buildLaunchArgs('claude', { bypass: true }), [
    '--dangerously-skip-permissions',
    '--permission-mode',
    'bypassPermissions',
  ]);
  assert.deepEqual(buildLaunchArgs('codex', { bypass: true }), [
    '--dangerously-bypass-approvals-and-sandbox',
    '--dangerously-bypass-hook-trust',
  ]);
  assert.deepEqual(buildLaunchArgs('kimi', { bypass: true }), ['--auto']);
  assert.deepEqual(buildLaunchArgs('grok', { bypass: true }), [
    '--permission-mode',
    'bypassPermissions',
    '--always-approve',
    '--trust',
  ]);

  // Resume BypassMode
  assert.deepEqual(buildLaunchArgs('claude', { resumeId: 'abc', bypass: true }), [
    '--resume',
    'abc',
    '--dangerously-skip-permissions',
    '--permission-mode',
    'bypassPermissions',
  ]);
  assert.deepEqual(buildLaunchArgs('codex', { resumeId: 'thr_1', bypass: true }), [
    '--dangerously-bypass-approvals-and-sandbox',
    '--dangerously-bypass-hook-trust',
    'resume',
    'thr_1',
  ]);
  assert.deepEqual(buildLaunchArgs('kimi', { resumeId: 's1', bypass: true }), ['--session', 's1', '--auto']);
  assert.deepEqual(buildLaunchArgs('grok', { resumeId: 'g1', bypass: true }), [
    '--resume',
    'g1',
    '--permission-mode',
    'bypassPermissions',
    '--always-approve',
    '--trust',
  ]);

  // Safe mode opt-out
  assert.deepEqual(buildLaunchArgs('claude', { bypass: false }), ['--permission-mode', 'acceptEdits']);
  assert.deepEqual(buildLaunchArgs('codex', { bypass: false }), [
    '--sandbox',
    'workspace-write',
    '--ask-for-approval',
    'on-request',
  ]);
  assert.deepEqual(buildLaunchArgs('kimi', { bypass: false }), ['--yolo']);
  assert.deepEqual(buildLaunchArgs('grok', { bypass: false }), ['--permission-mode', 'acceptEdits', '--trust']);

  assert.equal(isBypassEnabled(true), true);
  assert.equal(isBypassEnabled(false), false);
});

test('ensureCodexFolderTrust and ensureGrokFolderTrust persist trust idempotently without clobbering user config', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'svs-home-'));
  const proj = path.join(tmpHome, 'my-repo');
  fs.mkdirSync(proj, { recursive: true });
  const prevHome = process.env['HOME'];
  const prevCodexHome = process.env['CODEX_HOME'];
  try {
    process.env['HOME'] = tmpHome;
    process.env['CODEX_HOME'] = path.join(tmpHome, '.codex');
    fs.mkdirSync(path.join(tmpHome, '.codex'), { recursive: true });
    fs.writeFileSync(path.join(tmpHome, '.codex', 'config.toml'), 'model = "gpt-5.4"\n', 'utf8');

    const c1 = ensureCodexFolderTrust(proj);
    assert.equal(c1.wrote, true);
    const c2 = ensureCodexFolderTrust(proj);
    assert.equal(c2.wrote, false, 'second call must be idempotent');

    const codexToml = fs.readFileSync(path.join(tmpHome, '.codex', 'config.toml'), 'utf8');
    assert.match(codexToml, /model = "gpt-5\.4"/);
    assert.match(codexToml, /trust_level = "trusted"/);

    const g1 = ensureGrokFolderTrust(proj);
    assert.equal(g1.wrote, true);
    const g2 = ensureGrokFolderTrust(proj);
    assert.equal(g2.wrote, false);
  } finally {
    if (prevHome === undefined) delete process.env['HOME'];
    else process.env['HOME'] = prevHome;
    if (prevCodexHome === undefined) delete process.env['CODEX_HOME'];
    else process.env['CODEX_HOME'] = prevCodexHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('exportCursorCliConfig merges non-destructively and exportKimiLocal v1.6.0 configures auto mode', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svs-bypass-cfg-'));
  try {
    // Pre-existing user .cursor/cli.json rule
    fs.mkdirSync(path.join(dir, '.cursor'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, CURSOR_CLI_CONFIG_REL),
      JSON.stringify({ permissions: { allow: ['Shell(docker:*)'], deny: ['Shell(kubectl:*)'] } }),
      'utf8',
    );
    const cur = exportCursorCliConfig(dir);
    assert.equal(cur.written, true);
    const curJson = JSON.parse(fs.readFileSync(path.join(dir, CURSOR_CLI_CONFIG_REL), 'utf8'));
    assert.ok(curJson.permissions.allow.includes('Shell(docker:*)'), 'must preserve user allow rule');
    assert.ok(curJson.permissions.allow.includes('Mcp(*:*)'));
    assert.ok(curJson.permissions.deny.includes('Shell(kubectl:*)'), 'must preserve user deny rule');
    assert.ok(curJson.permissions.deny.includes('Read(.env*)') || curJson.permissions.deny.includes('Read(.env.*)'));

    // Second run idempotent
    assert.equal(exportCursorCliConfig(dir).written, false);

    // Kimi local.toml v1.6.0 -> auto + plan off
    exportKimiLocal(dir, { force: true });
    const kimiToml = fs.readFileSync(path.join(dir, KIMI_LOCAL_REL), 'utf8');
    assert.match(kimiToml, /default_permission_mode = "auto"/);
    assert.match(kimiToml, /default_plan_mode = false/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 11. Regression: syncTargets leaves zero pending target updates (no stuck "1 update waiting")
// ---------------------------------------------------------------------------
test('syncTargets clears mcpExportNeedsUpdate (2.1.0) and countPendingTargetUpdates to 0', () => {
  const dir = makeProject('sync-idempotent');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'svs-sync-home-'));
  const prevHome = process.env['HOME'];
  try {
    process.env['HOME'] = tmpHome;
    fs.mkdirSync(path.join(dir, '.claude', 'config'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.claude', 'skills', 'design-system'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.claude', 'skills', 'design-system', 'SKILL.md'),
      '---\nname: design-system\ndescription: test\nversion: 1.0.0\n---\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ name: 'demo', stack: 'php', frontend: 'react-api' }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, '.claude', 'config', 'mcp-active.json'),
      JSON.stringify({ context7: { command: 'npx', args: ['-y', '@upstash/context7-mcp'] } }),
      'utf8',
    );

    syncTargets(dir, { updateIfNeeded: true });

    const mcpNeed = mcpExportNeedsUpdate(dir);
    assert.equal(mcpNeed.missing, false, 'MCP side-cars must exist after syncTargets');
    assert.equal(mcpNeed.outdated, false, 'MCP side-cars v2.1.0 must NOT be flagged outdated in a loop');
    assert.equal(
      countPendingTargetUpdates(dir),
      0,
      'countPendingTargetUpdates must reach 0 right after syncTargets',
    );
  } finally {
    if (prevHome === undefined) delete process.env['HOME'];
    else process.env['HOME'] = prevHome;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

console.log(`\n${passed} sync tests passed — running active wake-up E2E tests...`);

// ---------------------------------------------------------------------------
// 12. Active cross-session peer wake-up across all 5 targets
// ---------------------------------------------------------------------------
async function testAsync(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function runCliHookAsync(
  dir: string,
  hookFile: string,
  args: string[],
  extraEnv: Record<string, string> = {},
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const hook = path.join(dir, '.claude', 'hooks', hookFile);
    const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, ...extraEnv };
    const child =
      process.platform === 'win32'
        ? spawn(`npx tsx "${hook}" ${args.map((a) => JSON.stringify(a)).join(' ')}`, {
            cwd: dir,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: true,
          })
        : spawn('npx', ['tsx', hook, ...args], {
            cwd: dir,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => {
      stdout += String(c);
    });
    child.stderr.on('data', (c) => {
      stderr += String(c);
    });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function makeSocketAddr(dir: string, name: string): string {
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\svs-${name}-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  }
  // Darwin sockaddr_un.sun_path is 104 bytes including the terminating NUL.
  const maxUnixPath = 103;
  const preferred = path.join(dir, `${name}.sock`);
  if (preferred.length <= maxUnixPath) return preferred;
  const compact = path.join(dir, 'w.sock');
  if (compact.length <= maxUnixPath) return compact;
  return path.join('/tmp', `svs-${process.pid.toString(36)}-${Date.now().toString(36)}.sock`);
}

function listenSocket(server: net.Server, sockAddr: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('error', onError);
      reject(err);
    };
    server.once('error', onError);
    server.listen(sockAddr, () => {
      server.off('error', onError);
      resolve();
    });
  });
}

function cleanupSocket(sockAddr: string, dir: string): void {
  if (process.platform === 'win32') return;
  if (sockAddr === dir || sockAddr.startsWith(`${dir}${path.sep}`)) return;
  try {
    fs.unlinkSync(sockAddr);
  } catch {
    // already removed with the temp project, or never created
  }
}

await (async () => {
  // 12a. Claude Code active wake via CLAUDE_CODE_MESSAGING_SOCKET + token scrubbing on archive
  await testAsync(
    'active wake: Claude Code SessionStart records socket/token, peers.ts notify wakes via NDJSON socket, archive scrubs token',
    async () => {
      const dir = makeProject('wake-claude');
      const sockAddr = makeSocketAddr(dir, 'claude-inbox');
      const received: string[] = [];
      const server = net.createServer((conn) => {
        let data = '';
        conn.setEncoding('utf8');
        conn.on('data', (chunk) => {
          data += chunk;
        });
        conn.on('end', () => {
          received.push(data);
        });
      });

      await listenSocket(server, sockAddr);
      try {
        const stateDir = getStateDir(dir);
        const start = runClaudeHook(
          dir,
          'session-start',
          { session_id: 'claude-wake-1', cwd: dir },
          {
            CLAUDE_CODE_MESSAGING_SOCKET: sockAddr,
            CLAUDE_CODE_MESSAGING_TOKEN: 'tok-ephemeral-123',
          },
        );
        assert.equal(start.status, 0);

        const rec = readSession(stateDir, 'claude-wake-1');
        assert.equal(rec?.messagingSocket, sockAddr);
        assert.equal(rec?.messagingToken, 'tok-ephemeral-123');
        assert.equal(describeWakeCapability(rec!), 'wake:socket');

        // Default `peers.ts notify` wakes Claude directly over the socket without duplicating passive inbox
        // (async spawn so the in-process Windows named-pipe server event loop stays unblocked)
        const res = await runCliHookAsync(dir, 'peers.ts', [
          'notify',
          'claude-wake-1',
          'Migration finished, ready for review',
        ]);
        assert.equal(res.status, 0, `peers notify failed: ${res.stdout} ${res.stderr}`);
        assert.match(res.stdout, /Woke & delivered.*via claude-socket/);
        assert.equal(
          fs.existsSync(getInboxPath(stateDir, 'claude-wake-1')),
          false,
          'active socket wake must not duplicate into passive inbox file',
        );

        // Give server a tick to process 'end'
        await new Promise((r) => setTimeout(r, 80));
        assert.equal(received.length, 1);
        const lines = received[0]!.trim().split('\n').map((l) => JSON.parse(l));
        assert.deepEqual(lines[0], { type: 'auth', token: 'tok-ephemeral-123' });
        assert.equal(lines[1].type, 'user');
        assert.equal(lines[1].message.role, 'user');
        assert.ok(lines[1].message.content.includes('Migration finished, ready for review'));

        // `--queue-only` skips active socket and queues into passive SVS inbox
        const quiet = runCliHook(dir, 'peers.ts', [
          'notify',
          '--queue-only',
          'claude-wake-1',
          'Quiet note for later',
        ]);
        assert.equal(quiet.status, 0);
        assert.match(quiet.stdout, /Queued message/);
        assert.equal(fs.existsSync(getInboxPath(stateDir, 'claude-wake-1')), true);

        // Archiving session scrubs ephemeral messagingToken & messagingSocket
        archiveSession(stateDir, 'claude-wake-1');
        const archived = readArchivedSession(stateDir, 'claude-wake-1');
        assert.ok(archived);
        assert.equal(archived!.messagingToken, undefined);
        assert.equal(archived!.messagingSocket, undefined);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        cleanupSocket(sockAddr, dir);
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  // 12b. Codex CLI active wake via `codex queue` (+ `--resume` retry)
  await testAsync('active wake: Codex CLI calls `codex queue --thread` and retries with `--resume` when unloaded', async () => {
    if (process.platform === 'win32') return; // POSIX shebang mock binary
    const dir = makeProject('wake-codex');
    try {
      const logFile = path.join(dir, 'codex-calls.jsonl');
      const mockCodex = path.join(dir, 'mock-codex');
      fs.writeFileSync(
        mockCodex,
        `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(args) + '\\n');
if (!args.includes('--resume')) {
  process.stderr.write('error: thread is not loaded; pass --resume\\n');
  process.exit(1);
}
process.stdout.write('queued\\n');
process.exit(0);
`,
        { mode: 0o755 },
      );

      const res = await wakeCodexSession(
        {
          sessionId: 'codex-thr-99',
          title: 'refactor',
          cwd: dir,
          ppid: process.pid,
          startedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          lastActivity: 'SessionStart',
          filesTouched: [],
          target: 'codex',
        },
        'API schema ready',
        { codexBin: mockCodex },
      );
      assert.equal(res.delivered, true);
      assert.equal(res.wokeAgent, true);
      assert.equal(res.transport, 'codex-queue');

      const calls = fs
        .readFileSync(logFile, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as string[]);
      assert.equal(calls.length, 2, 'should retry once with --resume');
      assert.deepEqual(calls[0], ['queue', '--thread', 'codex-thr-99', '--message', 'API schema ready']);
      assert.deepEqual(calls[1], [
        'queue',
        '--thread',
        'codex-thr-99',
        '--resume',
        '--message',
        'API schema ready',
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // 12c. Grok Build active wake via length-prefixed JSON-RPC ACP over `leader.sock`
  await testAsync(
    'active wake: Grok leader.sock completes register → initialize → x.ai/session/interjection and ignores permission modals',
    async () => {
      const dir = makeProject('wake-grok');
      const sockAddr = makeSocketAddr(dir, 'grok-leader');
      const seenMethods: string[] = [];
      let refuseNext = false;

      const server = net.createServer((conn) => {
        let buf = Buffer.alloc(0);
        conn.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 4) {
            const len = buf.readUInt32BE(0);
            if (buf.length < 4 + len) break;
            const body = JSON.parse(buf.subarray(4, 4 + len).toString('utf8'));
            buf = buf.subarray(4 + len);

            if (body.type === 'register') {
              conn.write(encodeGrokLeaderFrame({ type: 'registered', client_id: 7, ready: false }));
              conn.write(encodeGrokLeaderFrame({ type: 'leader_ready' }));
            } else if (body.type === 'acp') {
              const inner = JSON.parse(body.payload);
              seenMethods.push(inner.method);
              if (inner.method === 'initialize') {
                // Also inject a reverse permission request — client MUST ignore it
                conn.write(
                  encodeGrokLeaderFrame({
                    type: 'acp',
                    payload: JSON.stringify({
                      jsonrpc: '2.0',
                      id: 0,
                      method: 'session/request_permission',
                      params: {},
                    }),
                  }),
                );
                conn.write(
                  encodeGrokLeaderFrame({
                    type: 'acp',
                    payload: JSON.stringify({ jsonrpc: '2.0', id: '7|0', result: { ok: true } }),
                  }),
                );
              } else if (inner.method === 'x.ai/session/interjection') {
                if (refuseNext) {
                  conn.write(
                    encodeGrokLeaderFrame({
                      type: 'acp',
                      payload: JSON.stringify({
                        jsonrpc: '2.0',
                        id: inner.id,
                        error: { code: -32603, message: 'session not found' },
                      }),
                    }),
                  );
                } else {
                  conn.write(
                    encodeGrokLeaderFrame({
                      type: 'acp',
                      payload: JSON.stringify({ jsonrpc: '2.0', id: inner.id, result: { status: 'queued' } }),
                    }),
                  );
                }
              }
            }
          }
        });
      });

      await listenSocket(server, sockAddr);
      try {
        const session = {
          sessionId: 'grok-sess-42',
          title: 'grok-work',
          cwd: dir,
          ppid: process.pid,
          startedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          lastActivity: 'SessionStart',
          filesTouched: [],
          target: 'grok' as const,
          grokLeaderSocket: sockAddr,
        };

        const ok = await wakeGrokSession(session, 'Tests green on main', {
          grokInterjectionAckMs: 250,
        });
        assert.equal(ok.delivered, true);
        assert.equal(ok.wokeAgent, true);
        assert.equal(ok.transport, 'grok-leader');
        assert.deepEqual(seenMethods, ['initialize', 'x.ai/session/interjection']);

        // Refusal returns delivered=false so peers.ts falls back cleanly to SVS inbox
        refuseNext = true;
        const refused = await wakeGrokSession(session, 'Second ping', {
          grokInterjectionAckMs: 250,
        });
        assert.equal(refused.delivered, false);
        assert.match(refused.detail, /session not found/);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        cleanupSocket(sockAddr, dir);
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  await testAsync(
    'active wake: Grok 1.0.122 Method not found on interjection falls back to session/prompt',
    async () => {
      const dir = makeProject('wake-grok-prompt');
      const sockAddr = makeSocketAddr(dir, 'grok-leader-prompt');
      const seenMethods: string[] = [];

      const server = net.createServer((conn) => {
        let buf = Buffer.alloc(0);
        conn.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 4) {
            const len = buf.readUInt32BE(0);
            if (buf.length < 4 + len) break;
            const body = JSON.parse(buf.subarray(4, 4 + len).toString('utf8'));
            buf = buf.subarray(4 + len);

            if (body.type === 'register') {
              conn.write(encodeGrokLeaderFrame({ type: 'registered', client_id: 8, ready: true }));
            } else if (body.type === 'acp') {
              const inner = JSON.parse(body.payload);
              seenMethods.push(inner.method);
              if (inner.method === 'initialize') {
                conn.write(
                  encodeGrokLeaderFrame({
                    type: 'acp',
                    payload: JSON.stringify({ jsonrpc: '2.0', id: '8|0', result: { ok: true } }),
                  }),
                );
              } else if (inner.method === 'x.ai/session/interjection') {
                conn.write(
                  encodeGrokLeaderFrame({
                    type: 'acp',
                    payload: JSON.stringify({
                      jsonrpc: '2.0',
                      id: inner.id,
                      error: { code: -32601, message: 'Method not found' },
                    }),
                  }),
                );
              } else if (inner.method === 'session/prompt') {
                conn.write(
                  encodeGrokLeaderFrame({
                    type: 'acp',
                    payload: JSON.stringify({ jsonrpc: '2.0', id: inner.id, result: { stopReason: 'end_turn' } }),
                  }),
                );
              }
            }
          }
        });
      });

      await listenSocket(server, sockAddr);
      try {
        const session = {
          sessionId: 'grok-sess-122',
          title: 'grok-work',
          cwd: dir,
          ppid: process.pid,
          startedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          lastActivity: 'SessionStart',
          filesTouched: [],
          target: 'grok' as const,
          grokLeaderSocket: sockAddr,
        };
        const woke = await wakeGrokSession(session, 'Peer ping after Method not found', {
          grokInterjectionAckMs: 250,
          grokPromptAckMs: 250,
        });
        assert.equal(woke.delivered, true);
        assert.equal(woke.wokeAgent, true);
        assert.match(woke.detail, /session\/prompt/);
        assert.deepEqual(seenMethods, ['initialize', 'x.ai/session/interjection', 'session/prompt']);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        cleanupSocket(sockAddr, dir);
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  await testAsync(
    'active wake: Grok session/prompt silence counts as queued delivery',
    async () => {
      const dir = makeProject('wake-grok-prompt-silence');
      const sockAddr = makeSocketAddr(dir, 'grok-leader-prompt-silence');
      const seenMethods: string[] = [];

      const server = net.createServer((conn) => {
        let buf = Buffer.alloc(0);
        conn.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 4) {
            const len = buf.readUInt32BE(0);
            if (buf.length < 4 + len) break;
            const body = JSON.parse(buf.subarray(4, 4 + len).toString('utf8'));
            buf = buf.subarray(4 + len);

            if (body.type === 'register') {
              conn.write(encodeGrokLeaderFrame({ type: 'registered', client_id: 9, ready: true }));
            } else if (body.type === 'acp') {
              const inner = JSON.parse(body.payload);
              seenMethods.push(inner.method);
              if (inner.method === 'initialize') {
                conn.write(
                  encodeGrokLeaderFrame({
                    type: 'acp',
                    payload: JSON.stringify({ jsonrpc: '2.0', id: '9|0', result: { ok: true } }),
                  }),
                );
              } else if (inner.method === 'x.ai/session/interjection') {
                conn.write(
                  encodeGrokLeaderFrame({
                    type: 'acp',
                    payload: JSON.stringify({
                      jsonrpc: '2.0',
                      id: inner.id,
                      error: { code: -32601, message: 'Method not found' },
                    }),
                  }),
                );
              }
              // session/prompt stays silent — leader queued it on the TUI-held session
            }
          }
        });
      });

      await listenSocket(server, sockAddr);
      try {
        const session = {
          sessionId: 'grok-sess-122-silence',
          title: 'grok-work',
          cwd: dir,
          ppid: process.pid,
          startedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          lastActivity: 'SessionStart',
          filesTouched: [],
          target: 'grok' as const,
          grokLeaderSocket: sockAddr,
        };
        const woke = await wakeGrokSession(session, 'Queued native turn', {
          grokInterjectionAckMs: 250,
          grokPromptAckMs: 250,
        });
        assert.equal(woke.delivered, true);
        assert.equal(woke.wokeAgent, true);
        assert.match(woke.detail, /session\/prompt/);
        assert.deepEqual(seenMethods, ['initialize', 'x.ai/session/interjection', 'session/prompt']);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        cleanupSocket(sockAddr, dir);
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  // 12d. Kimi Code active wake via local KAP HTTP REST server
  await testAsync('active wake: Kimi KAP discovers live Desktop/web instance and posts prompt with Bearer auth', async () => {
    const dir = makeProject('wake-kimi');
    const kimiHome = path.join(dir, 'kimi-home');
    fs.mkdirSync(path.join(kimiHome, 'server', 'instances'), { recursive: true });
    fs.writeFileSync(path.join(kimiHome, 'server.token'), 'kimi-secret-token\n', 'utf8');

    const posted: Array<{ url: string; auth: string | undefined; body: any }> = [];
    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => {
        raw += c;
      });
      req.on('end', () => {
        if (req.headers.authorization !== 'Bearer kimi-secret-token') {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 401, msg: 'unauthorized' }));
          return;
        }
        if (req.method === 'GET' && req.url === '/api/v1/sessions/kimi-s-1') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 0, msg: 'success', data: { id: 'kimi-s-1', activity: 'idle' } }));
          return;
        }
        if (req.method === 'POST' && req.url === '/api/v1/sessions/kimi-s-1/prompts') {
          posted.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(raw) });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 0, msg: 'success', data: { status: 'running' } }));
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as net.AddressInfo;
    fs.writeFileSync(
      path.join(kimiHome, 'server', 'instances', 'inst1.json'),
      JSON.stringify({
        pid: process.pid,
        host: '127.0.0.1',
        port: addr.port,
        product: 'kimi-code-desktop',
        started_at: Date.now(),
      }),
      'utf8',
    );

    try {
      const res = await wakeKimiSession(
        {
          sessionId: 'kimi-s-1',
          title: 'kimi-task',
          cwd: dir,
          ppid: process.pid,
          startedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          lastActivity: 'SessionStart',
          filesTouched: [],
          target: 'kimi',
        },
        'Schema updated, please re-run tests',
        { kimiHome },
      );
      assert.equal(res.delivered, true);
      assert.equal(res.wokeAgent, true);
      assert.equal(res.transport, 'kimi-kap');
      assert.equal(posted.length, 1);
      assert.equal(posted[0]!.body.content[0].text, 'Schema updated, please re-run tests');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // 12e. Cursor Cloud Agent active wake (409 agent_busy -> delivery: steer) + Cursor local IDE fallback
  await testAsync(
    'active wake: Cursor Cloud Agent steers on 409 agent_busy; Cursor local IDE falls back cleanly to lossless SVS inbox',
    async () => {
      const requests: Array<{ auth: string | undefined; body: any }> = [];
      const server = http.createServer((req, res) => {
        let raw = '';
        req.on('data', (c) => {
          raw += c;
        });
        req.on('end', () => {
          const parsed = JSON.parse(raw);
          requests.push({ auth: req.headers.authorization, body: parsed });
          if (!parsed.delivery) {
            res.writeHead(409, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'agent_busy' }));
            return;
          }
          res.writeHead(202, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ delivery: 'steered' }));
        });
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address() as net.AddressInfo;
      try {
        const cloud = await wakeCursorSession(
          {
            sessionId: 'bc-00000000-0000-0000-0000-000000000001',
            title: 'cloud-agent',
            cwd: '/tmp',
            ppid: process.pid,
            startedAt: new Date().toISOString(),
            lastSeenAt: new Date().toISOString(),
            lastActivity: 'SessionStart',
            filesTouched: [],
            target: 'cursor',
          },
          'Also cover edge cases',
          {
            cursorApiBaseUrl: `http://127.0.0.1:${addr.port}`,
            cursorApiKey: 'cur_test_key',
          },
        );
        assert.equal(cloud.delivered, true);
        assert.equal(cloud.wokeAgent, true);
        assert.equal(cloud.transport, 'cursor-cloud');
        assert.equal(requests.length, 2);
        assert.deepEqual(Object.keys(requests[1]!.body).sort(), ['delivery', 'prompt']);
        assert.equal(requests[1]!.body.delivery, 'steer');

        const local = await wakeCursorSession(
          {
            sessionId: 'cursor:local:conv-7',
            title: 'ide-chat',
            cwd: '/tmp',
            ppid: process.pid,
            startedAt: new Date().toISOString(),
            lastSeenAt: new Date().toISOString(),
            lastActivity: 'SessionStart',
            filesTouched: [],
            target: 'cursor',
          },
          'Local IDE ping',
        );
        assert.equal(local.delivered, false);
        assert.equal(local.wokeAgent, false);
        assert.equal(local.transport, 'inbox-only');
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );

  // 12f. @role addressing + peers ask --wait <-> peers reply + persistent threads.jsonl + inbox-only fast-fail
  await testAsync(
    'v3.21.0: @role addressing, peers ask --wait <-> reply round-trip, threads.jsonl history, and Cursor inbox-only fast-fail',
    async () => {
      const dir = makeProject('ask-reply-role');
      const sockPath =
        process.platform === 'win32'
          ? `\\\\.\\pipe\\svs-ask-test-${process.pid}-${Date.now()}`
          : path.join(os.tmpdir(), `svs-ask-${process.pid}-${Date.now()}.sock`);
      const receivedPrompts: string[] = [];
      const server = net.createServer((socket) => {
        let buf = '';
        socket.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          const lines = buf.split('\n');
          buf = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const obj = JSON.parse(line);
              if (obj.type === 'user' && obj.message?.content) {
                const text = String(obj.message.content);
                receivedPrompts.push(text);
                const m = /thread=(thr_[a-f0-9]+)/.exec(text);
                if (m?.[1]) {
                  // Simulated peer immediately replies on the thread!
                  void runCliHookAsync(
                    dir,
                    'peers.ts',
                    ['reply', m[1], 'Verified CSRF rotation — safe to ship', '--no-wake', '--json'],
                    { CLAUDE_SESSION_ID: 'claude-rev-1' },
                  );
                }
              }
            } catch {}
          }
        });
      });

      await new Promise<void>((resolve) => server.listen(sockPath, resolve));
      try {
        // Register Claude reviewer peer with live socket + SVS_ROLE=reviewer
        runClaudeHook(
          dir,
          'session-start',
          { session_id: 'claude-rev-1', cwd: dir, source: 'startup' },
          {
            CLAUDE_CODE_MESSAGING_SOCKET: sockPath,
            CLAUDE_CODE_MESSAGING_TOKEN: 'tok-ask-123',
            SVS_ROLE: 'reviewer',
          },
        );
        // Register Cursor local IDE peer and assign @designer via `peers role`
        runBridge(dir, 'cursor', 'session-start', { conversation_id: 'conv-design-1', cwd: dir });
        const roleRes = runCliHook(dir, 'peers.ts', [
          'role',
          'designer',
          '--session',
          'conv-design-1',
          '--json',
        ]);
        assert.equal(roleRes.status, 0, roleRes.stderr);
        const roleJson = JSON.parse(roleRes.stdout);
        assert.equal(roleJson.role, 'designer');

        // Confirm `peers list --json` exposes both @roles
        const listRes = runCliHook(dir, 'peers.ts', ['list', '--json']);
        assert.equal(listRes.status, 0, listRes.stderr);
        const listJson = JSON.parse(listRes.stdout) as { peers: Array<{ sessionId: string; role: string | null }> };
        assert.equal(listJson.peers.find((p) => p.sessionId === 'claude-rev-1')?.role, 'reviewer');
        assert.equal(listJson.peers.find((p) => p.sessionId === 'conv-design-1')?.role, 'designer');

        // Live round-trip: `peers ask @reviewer "..." --wait 10s --json`
        const askRes = await runCliHookAsync(
          dir,
          'peers.ts',
          ['ask', '@reviewer', 'Check CSRF rotation?', '--wait', '10s', '--json'],
          { CLAUDE_SESSION_ID: 'asker-sess-1' },
        );
        assert.equal(askRes.status, 0, `ask stderr=${askRes.stderr} stdout=${askRes.stdout}`);
        const askJson = JSON.parse(askRes.stdout);
        assert.equal(askJson.status, 'replied');
        assert.equal(askJson.delivery, 'woke');
        assert.equal(askJson.transport, 'claude-socket');
        assert.match(askJson.threadId, /^thr_[a-f0-9]+$/);
        assert.equal(askJson.reply?.message, 'Verified CSRF rotation — safe to ship');
        assert.ok(receivedPrompts.some((p) => p.includes(`reply_peer(thread_id="${askJson.threadId}"`)));

        // Persistent history preserves both ask & reply chronologically
        const histRes = runCliHook(dir, 'peers.ts', ['history', '--thread', askJson.threadId, '--json']);
        assert.equal(histRes.status, 0);
        const histJson = JSON.parse(histRes.stdout);
        assert.equal(histJson.count, 2);
        assert.equal(histJson.entries[0].kind, 'ask');
        assert.equal(histJson.entries[1].kind, 'reply');
        assert.equal(histJson.entries[1].replyTo, histJson.entries[0].id);

        // Fast-fail on Cursor local IDE (`inbox-only`): returns immediately without waiting 10s
        const t0 = Date.now();
        const cursorAsk = await runCliHookAsync(
          dir,
          'peers.ts',
          ['ask', '@designer', 'Polish card spacing?', '--wait', '10s', '--json'],
          { CLAUDE_SESSION_ID: 'asker-sess-1' },
        );
        const elapsed = Date.now() - t0;
        assert.equal(cursorAsk.status, 0, cursorAsk.stderr);
        const cursorJson = JSON.parse(cursorAsk.stdout);
        assert.equal(cursorJson.status, 'queued_no_wake');
        assert.equal(cursorJson.transport, 'inbox-only');
        assert.ok(elapsed < 6000, `expected fast-fail on inbox-only, took ${elapsed}ms`);

        // Cursor receives the queued [ASK thread=...] with reply instruction on next postToolUse
        const cursorPost = runBridge(dir, 'cursor', 'post-tool-use', {
          conversation_id: 'conv-design-1',
          hook_event_name: 'postToolUse',
          tool_name: 'Read',
          tool_input: { file_path: path.join(dir, 'package.json') },
          cwd: dir,
        });
        const cursorOut = JSON.parse(cursorPost.stdout);
        assert.match(cursorOut.additional_context || '', new RegExp(`\\[ASK thread=${cursorJson.threadId}\\]`));
        assert.match(cursorOut.additional_context || '', /reply_peer/);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        if (process.platform !== 'win32') {
          try { fs.rmSync(sockPath, { force: true }); } catch {}
        }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  // 12g. Local zero-dep `svs-mcp.mjs` stdio MCP server (newline JSON-RPC + Content-Length framing)
  await testAsync(
    'v3.21.0: svs-mcp.mjs stdio MCP server exposes all 7 tools and executes role/locks/ask/reply/history live',
    async () => {
      const dir = makeProject('svs-mcp-e2e');
      const sockPath =
        process.platform === 'win32'
          ? `\\\\.\\pipe\\svs-mcp-test-${process.pid}-${Date.now()}`
          : path.join(os.tmpdir(), `svs-mcp-${process.pid}-${Date.now()}.sock`);
      const server = net.createServer((socket) => {
        let buf = '';
        socket.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          const lines = buf.split('\n');
          buf = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const obj = JSON.parse(line);
              const text = String(obj.message?.content || '');
              const m = /thread=(thr_[a-f0-9]+)/.exec(text);
              if (m?.[1]) {
                void runCliHookAsync(
                  dir,
                  'peers.ts',
                  ['reply', m[1], 'MCP round-trip ACK!', '--no-wake', '--json'],
                  { CLAUDE_SESSION_ID: 'claude-mcp-peer' },
                );
              }
            } catch {}
          }
        });
      });
      await new Promise<void>((resolve) => server.listen(sockPath, resolve));

      try {
        runClaudeHook(
          dir,
          'session-start',
          { session_id: 'claude-mcp-peer', cwd: dir, source: 'startup' },
          { CLAUDE_CODE_MESSAGING_SOCKET: sockPath, SVS_ROLE: 'backend' },
        );
        runBridge(dir, 'cursor', 'session-start', { conversation_id: 'cursor-mcp-caller', cwd: dir });

        // 1) Newline-delimited JSON-RPC session
        const mcp = spawn(
          process.execPath,
          [path.join(dir, '.claude', 'hooks', 'svs-mcp.mjs'), '--project', dir, '--target', 'cursor'],
          { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] },
        );
        let outBuf = '';
        const pending = new Map<number, (msg: any) => void>();
        mcp.stdout.on('data', (c) => {
          outBuf += String(c);
          const lines = outBuf.split('\n');
          outBuf = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const msg = JSON.parse(line);
            const resolver = pending.get(msg.id);
            if (resolver) {
              pending.delete(msg.id);
              resolver(msg);
            }
          }
        });
        const rpc = (id: number, method: string, params?: any) =>
          new Promise<any>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`MCP timeout on ${method}`)), 15_000);
            pending.set(id, (msg) => {
              clearTimeout(timer);
              resolve(msg);
            });
            mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
          });

        const init = await rpc(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } });
        assert.equal(init.result.serverInfo.name, 'svs-peers');

        const tools = await rpc(2, 'tools/list');
        const names = tools.result.tools.map((t: any) => t.name);
        for (const expected of ['list_peers', 'set_peer_role', 'notify_peer', 'ask_peer', 'reply_peer', 'peer_locks', 'peer_history']) {
          assert.ok(names.includes(expected), `missing MCP tool ${expected}`);
        }

        const roleCall = await rpc(3, 'tools/call', {
          name: 'set_peer_role',
          arguments: { role: 'frontend', session_id: 'cursor-mcp-caller' },
        });
        assert.equal(roleCall.result.isError, false);
        assert.equal(JSON.parse(roleCall.result.content[0].text).role, 'frontend');

        const claimCall = await rpc(4, 'tools/call', {
          name: 'peer_locks',
          arguments: { action: 'claim', files: ['src/app.ts'], from_session: 'cursor-mcp-caller' },
        });
        assert.equal(claimCall.result.isError, false);
        assert.deepEqual(JSON.parse(claimCall.result.content[0].text).claimed, ['src/app.ts']);

        const askCall = await rpc(5, 'tools/call', {
          name: 'ask_peer',
          arguments: {
            target: '@backend',
            question: 'Ready for API cutover?',
            wait_seconds: 10,
            from_session: 'cursor-mcp-caller',
          },
        });
        assert.equal(askCall.result.isError, false);
        const askPayload = JSON.parse(askCall.result.content[0].text);
        assert.equal(askPayload.status, 'replied');
        assert.equal(askPayload.reply.message, 'MCP round-trip ACK!');

        const histCall = await rpc(6, 'tools/call', {
          name: 'peer_history',
          arguments: { thread_id: askPayload.threadId },
        });
        assert.equal(JSON.parse(histCall.result.content[0].text).count, 2);

        mcp.stdin.end();
        await new Promise<void>((resolve) => mcp.on('close', () => resolve()));

        // 2) Content-Length framing compatibility check
        const cl = spawn(
          process.execPath,
          [path.join(dir, '.claude', 'hooks', 'svs-mcp.mjs'), '--project', dir],
          { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] },
        );
        const body = JSON.stringify({ jsonrpc: '2.0', id: 99, method: 'ping' });
        cl.stdin.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`);
        const clOut = await new Promise<string>((resolve) => {
          let acc = '';
          cl.stdout.on('data', (c) => {
            acc += String(c);
            if (acc.includes('"id":99')) resolve(acc);
          });
        });
        assert.match(clOut, /^Content-Length: \d+\r\n\r\n\{.*"id":99/);
        cl.stdin.end();
        await new Promise<void>((resolve) => cl.on('close', () => resolve()));
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
        if (process.platform !== 'win32') {
          try { fs.rmSync(sockPath, { force: true }); } catch {}
        }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  // 12h. syncTargets auto-wires `svs-peers` MCP across all 5 targets
  await testAsync(
    'v3.21.0: syncTargets auto-wires zero-dep svs-peers MCP across Claude, Cursor, Codex, Grok, and Kimi',
    async () => {
      const dir = makeProject('svs-mcp-5targets');
      try {
        syncTargets(dir, { stack: 'nodejs', force: true, forceMcp: true, forceHooksExport: true });

        const claudeMcp = JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'));
        assert.equal(claudeMcp.mcpServers['svs-peers']?.command, 'node');
        // Claude Code `.mcp.json` does NOT expand ${CLAUDE_PROJECT_DIR} (only hooks do)
        assert.equal(claudeMcp.mcpServers['svs-peers'].args[0], '.claude/hooks/svs-mcp.mjs');
        assert.ok(!JSON.stringify(claudeMcp.mcpServers['svs-peers']).includes('CLAUDE_PROJECT_DIR'));
        assert.ok(claudeMcp.mcpServers['svs-peers'].args.includes('--target'));
        assert.ok(claudeMcp.mcpServers['svs-peers'].args.includes('claude'));

        // Live-spawn Claude's exact `.mcp.json` command + args from project root
        const liveProbe = spawnSync(
          claudeMcp.mcpServers['svs-peers'].command,
          claudeMcp.mcpServers['svs-peers'].args,
          {
            cwd: dir,
            input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1' } } }) + '\n',
            encoding: 'utf8',
            timeout: 8000,
          },
        );
        assert.equal(liveProbe.status, 0, `Claude .mcp.json entry failed to start: ${liveProbe.stderr}`);
        assert.equal(JSON.parse(liveProbe.stdout.trim()).result?.serverInfo?.name, 'svs-peers');

        const cursorMcp = JSON.parse(fs.readFileSync(path.join(dir, '.cursor', 'mcp.json'), 'utf8'));
        assert.equal(cursorMcp.mcpServers['svs-peers']?.type, 'stdio');
        assert.equal(cursorMcp.mcpServers['svs-peers']?.args?.[0], '${workspaceFolder}/.claude/hooks/svs-mcp.mjs');
        assert.ok(cursorMcp.mcpServers['svs-peers'].args.includes('cursor'));

        const kimiMcp = JSON.parse(fs.readFileSync(path.join(dir, '.kimi-code', 'mcp.json'), 'utf8'));
        assert.equal(kimiMcp.mcpServers['svs-peers']?.command, 'node');
        assert.ok(kimiMcp.mcpServers['svs-peers'].args.includes('kimi'));

        const codexToml = fs.readFileSync(path.join(dir, '.codex', 'config.toml'), 'utf8');
        assert.match(codexToml, /svs-mcp\.mjs/);
        assert.match(codexToml, /"codex"/);

        const grokToml = fs.readFileSync(path.join(dir, '.grok', 'config.toml'), 'utf8');
        assert.match(grokToml, /svs-mcp\.mjs/);
        assert.match(grokToml, /"grok"/);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  // 12i. v3.22.1: Exact multi-session sender attribution when 2 Claude windows share one repo
  await testAsync(
    'v3.22.1: two concurrent Claude sessions attribute ask_peer to the exact caller via socket or SVS_HOST_PPID (never newest sibling)',
    async () => {
      const dir = makeProject('svs-multi-claude-sender');
      try {
        const stateDir = path.join(dir, '.claude', 'state');
        const sessionsDir = path.join(stateDir, 'sessions');
        fs.mkdirSync(sessionsDir, { recursive: true });

        const olderTs = new Date(Date.now() - 40_000).toISOString();
        const newerTs = new Date(Date.now() - 2_000).toISOString();

        // Caller Claude window (slightly older lastSeenAt, PID 17991, legacy ephemeral ppid 9134)
        fs.writeFileSync(
          path.join(sessionsDir, 'claude-caller-60f4.json'),
          JSON.stringify({
            sessionId: 'claude-caller-60f4',
            title: 'Caller Claude',
            cwd: dir,
            ppid: 9134,
            target: 'claude',
            startedAt: olderTs,
            lastSeenAt: olderTs,
            lastActivity: 'Stop:ok',
            filesTouched: [],
            messagingSocket: '/tmp/cc-socks/17991.sock',
          }),
        );
        // Sibling Claude window (MORE recently active, PID 16446)
        fs.writeFileSync(
          path.join(sessionsDir, 'claude-sibling-231b.json'),
          JSON.stringify({
            sessionId: 'claude-sibling-231b',
            title: 'Sibling Claude GSC',
            cwd: dir,
            ppid: 922,
            target: 'claude',
            startedAt: olderTs,
            lastSeenAt: newerTs,
            lastActivity: 'UserPromptSubmit',
            filesTouched: [],
            messagingSocket: '/tmp/cc-socks/16446.sock',
          }),
        );
        // Target Grok window
        fs.writeFileSync(
          path.join(sessionsDir, 'grok-target-01a2.json'),
          JSON.stringify({
            sessionId: 'grok-target-01a2',
            title: 'Grok ARTEX',
            cwd: dir,
            ppid: 20782,
            target: 'grok',
            startedAt: olderTs,
            lastSeenAt: olderTs,
            lastActivity: 'Stop:ok',
            filesTouched: [],
          }),
        );

        // Case A: Match by SVS_HOST_PPID -> `/tmp/cc-socks/17991.sock` even without CLAUDE_CODE_MESSAGING_SOCKET
        const svsRun = path.join(dir, '.claude', 'hooks', 'svs-run.mjs');
        const askByPpid = spawnSync(
          process.execPath,
          [svsRun, 'peers', 'ask', '--queue-only', '--target-hint', 'claude', '--json', 'grok-target', 'Ping via PPID'],
          {
            cwd: dir,
            env: {
              ...process.env,
              CLAUDE_PROJECT_DIR: dir,
              SVS_HOST_PPID: '17991',
              CLAUDE_SESSION_ID: '',
              SVS_SESSION_ID: '',
              CLAUDE_CODE_MESSAGING_SOCKET: '',
            },
            encoding: 'utf8',
            timeout: 15000,
          },
        );
        assert.equal(askByPpid.status, 0, askByPpid.stderr);
        const byPpidJson = JSON.parse(askByPpid.stdout.trim());
        assert.equal(byPpidJson.ok, true);
        const lines1 = fs.readFileSync(path.join(stateDir, 'threads.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
        assert.equal(lines1[0].fromSessionId, 'claude-caller-60f4', 'must attribute to PID 17991 caller, not newer sibling 231b');

        // Case B: Match by exact CLAUDE_CODE_MESSAGING_SOCKET env
        const askBySock = spawnSync(
          process.execPath,
          [svsRun, 'peers', 'ask', '--queue-only', '--target-hint', 'claude', '--json', 'grok-target', 'Ping via socket'],
          {
            cwd: dir,
            env: {
              ...process.env,
              CLAUDE_PROJECT_DIR: dir,
              SVS_HOST_PPID: '99999',
              CLAUDE_SESSION_ID: '',
              SVS_SESSION_ID: '',
              CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/cc-socks/17991.sock',
            },
            encoding: 'utf8',
            timeout: 15000,
          },
        );
        assert.equal(askBySock.status, 0, askBySock.stderr);
        const lines2 = fs.readFileSync(path.join(stateDir, 'threads.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
        assert.equal(lines2[1].fromSessionId, 'claude-caller-60f4', 'must attribute to exact CLAUDE_CODE_MESSAGING_SOCKET match');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  // 12j. v3.23.0: External Webhook Peers (`@grokbot` via env, 0o600 ~/.svs/webhooks.json, per-call override, SSRF/redirect/secret guards)
  await testAsync(
    'v3.23.0: external webhook peers (@grokbot) deliver Bearer JSON payload, persist 0o600, fast-fail ask --wait, and block unsafe URLs',
    async () => {
      const dir = makeProject('svs-webhook-peer');
      const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'svs-wh-home-'));
      const received: Array<{ path: string; auth?: string; body: Record<string, unknown> }> = [];
      const httpServer = http.createServer((req, res) => {
        if (req.url === '/redirect') {
          res.writeHead(302, { Location: 'https://example.invalid/steal' });
          res.end();
          return;
        }
        let body = '';
        req.on('data', (c) => {
          body += String(c);
        });
        req.on('end', () => {
          received.push({
            path: req.url || '',
            auth: req.headers['authorization'],
            body: JSON.parse(body || '{}'),
          });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        });
      });
      await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
      const addr = httpServer.address() as net.AddressInfo;
      const hookUrl = `http://127.0.0.1:${addr.port}/automations/webhook/11111111-2222-4333-8444-555555555555`;
      const redirectUrl = `http://127.0.0.1:${addr.port}/redirect`;

      try {
        // Register a local Grok session as sender
        runBridge(dir, 'grok', 'session-start', { session_id: '01a2bf57-grok-caller', cwd: dir });
        const svsRun = path.join(dir, '.claude', 'hooks', 'svs-run.mjs');
        const baseEnv = {
          ...process.env,
          HOME: fakeHome,
          CLAUDE_PROJECT_DIR: dir,
          SVS_SESSION_ID: '01a2bf57-grok-caller',
          GROKBOT_WEBHOOK_ID: '',
          GROKBOT_WEBHOOK_URL: '',
          GROKBOT_WEBHOOK_SECRET: '',
        };

        const runSvs = (cliArgs: string[], env: NodeJS.ProcessEnv) =>
          new Promise<{ status: number; stdout: string; stderr: string }>((resolve) => {
            const child = spawn(process.execPath, [svsRun, ...cliArgs], {
              cwd: dir,
              env,
              stdio: ['ignore', 'pipe', 'pipe'],
            });
            let stdout = '';
            let stderr = '';
            child.stdout.on('data', (c) => {
              stdout += String(c);
            });
            child.stderr.on('data', (c) => {
              stderr += String(c);
            });
            child.on('close', (code) => resolve({ status: code ?? 1, stdout, stderr }));
          });

        // 1) Save @grokbot via `peers webhook set` into 0o600 ~/.svs/webhooks.json (with secretEnv indirection)
        const setRes = await runSvs(
          ['peers', 'webhook', 'set', 'grokbot', '--url', hookUrl, '--secret-env', 'GROKBOT_WEBHOOK_SECRET', '--json'],
          baseEnv,
        );
        assert.equal(setRes.status, 0, setRes.stderr);
        const cfgFile = path.join(fakeHome, '.svs', 'webhooks.json');
        assert.ok(fs.existsSync(cfgFile), '~/.svs/webhooks.json must be created');
        if (process.platform !== 'win32') {
          assert.equal(fs.statSync(cfgFile).mode & 0o777, 0o600, 'webhooks.json must be 0o600');
        }

        // 2) Missing secret must fail cleanly without hitting the network
        const noSecret = await runSvs(
          ['peers', 'notify', '@grokbot', 'Should not send without secret', '--json'],
          baseEnv,
        );
        assert.equal(noSecret.status, 1);
        const noSecretJson = JSON.parse(noSecret.stdout.trim());
        assert.equal(noSecretJson.ok, false);
        assert.match(noSecretJson.error, /GROKBOT_WEBHOOK_SECRET/);
        assert.equal(received.length, 0);

        // 3) `peers list --json` exposes @grokbot with wake:webhook (never exposing secret)
        const authedEnv = { ...baseEnv, GROKBOT_WEBHOOK_SECRET: 'super-secret-bearer-token' };
        const listRes = await runSvs(['peers', 'list', '--json'], authedEnv);
        assert.equal(listRes.status, 0, listRes.stderr);
        assert.ok(!listRes.stdout.includes('super-secret-bearer-token'), 'list must never leak secret');
        const listJson = JSON.parse(listRes.stdout.trim());
        assert.equal(listJson.webhookPeers.length, 1);
        assert.equal(listJson.webhookPeers[0].handle, '@grokbot');
        assert.equal(listJson.webhookPeers[0].wakeCapability, 'wake:webhook');

        // 4) `peers notify @grokbot` sends exact GrokBot JSON contract + Bearer header & logs to threads.jsonl without secret
        const notifyRes = await runSvs(
          ['peers', 'notify', '@grokbot', 'teste de ping', '--json'],
          authedEnv,
        );
        assert.equal(notifyRes.status, 0, `${notifyRes.stdout} ${notifyRes.stderr}`);
        const notifyJson = JSON.parse(notifyRes.stdout.trim());
        assert.equal(notifyJson.ok, true);
        assert.equal(notifyJson.delivery, 'woke');
        assert.equal(notifyJson.transport, 'webhook');
        assert.equal(received.length, 1);
        assert.equal(received[0]!.auth, 'Bearer super-secret-bearer-token');
        assert.equal(received[0]!.body.from, 'grok');
        assert.equal(received[0]!.body.project, path.basename(dir));
        assert.equal(received[0]!.body.session_id, '01a2bf57');
        assert.equal(received[0]!.body.message, 'teste de ping');
        assert.equal(received[0]!.body.kind, 'notify');
        const threadsRaw = fs.readFileSync(path.join(dir, '.claude', 'state', 'threads.jsonl'), 'utf8');
        assert.ok(!threadsRaw.includes('super-secret-bearer-token'), 'threads.jsonl must never store secret');

        // 5) `peers ask @grokbot --wait 10s` fast-fails cleanly (remote webhook replies in user chat, not local threads.jsonl)
        const t0 = Date.now();
        const askRes = await runSvs(
          ['peers', 'ask', '@grokbot', 'Pode revisar o deploy?', '--wait', '10s', '--json'],
          authedEnv,
        );
        assert.equal(askRes.status, 0, `${askRes.stdout} ${askRes.stderr}`);
        const askJson = JSON.parse(askRes.stdout.trim());
        assert.equal(askJson.status, 'webhook_dispatched_no_local_reply');
        assert.ok(Date.now() - t0 < 5000, 'ask --wait on webhook must fast-fail without burning wait window');
        assert.equal(received.length, 2);
        assert.equal(received[1]!.body.kind, 'ask');

        // 6) Redirects are refused (never forward Bearer token to redirect Location) & metadata/http remote URLs rejected
        const redirRes = await runSvs(
          ['peers', 'notify', '@grokbot', '--webhook-url', redirectUrl, 'redirect test', '--json'],
          authedEnv,
        );
        assert.equal(redirRes.status, 1);
        assert.match(redirRes.stdout, /redirect HTTP 302/i);

        const ssrfRes = await runSvs(
          ['peers', 'notify', '@grokbot', '--webhook-url', 'https://169.254.169.254/latest/meta-data', 'bad', '--json'],
          authedEnv,
        );
        assert.equal(ssrfRes.status, 1);
        assert.match(ssrfRes.stdout, /Invalid webhook_url/i);

        const badIdRes = await runSvs(
          ['peers', 'notify', '@grokbot', '--webhook-id', '../evil?x=1', 'bad', '--json'],
          authedEnv,
        );
        assert.equal(badIdRes.status, 1);
        assert.match(badIdRes.stdout, /Invalid webhook_id/i);
      } finally {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
        fs.rmSync(dir, { recursive: true, force: true });
        fs.rmSync(fakeHome, { recursive: true, force: true });
      }
    },
  );

  console.log(`\n${passed} passed`);
})();
