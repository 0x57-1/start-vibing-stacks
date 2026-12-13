import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  deriveBranchedSessionTitle,
  isClaudeAutoBranchTitle,
  parseClaudeSessionChunks,
  resolveClaudeBranchedTitle,
} from '../src/sessions.js';
import { shortAge } from '../src/i18n.js';
import { visLen, formatSessionChoice } from '../src/ui.js';

test('parseClaudeSessionChunks prefers custom-title (/rename) over ai-title and agent-name', () => {
  const head = [
    JSON.stringify({
      type: 'user',
      timestamp: '2026-10-01T12:00:00.000Z',
      message: { role: 'user', content: 'Initial user prompt' },
    }),
    JSON.stringify({ type: 'ai-title', aiTitle: 'Old auto title' }),
    JSON.stringify({ type: 'agent-name', agentName: 'agent-slug' }),
  ].join('\n');

  const tail = [
    JSON.stringify({ type: 'custom-title', customTitle: 'api-backend_2026-10-01' }),
    JSON.stringify({
      type: 'user',
      timestamp: '2026-12-04T10:00:00.000Z',
      message: { role: 'user', content: 'Veja o pod model-hub que temos la' },
    }),
  ].join('\n');

  const meta = parseClaudeSessionChunks(head, tail, 1_700_000_000_000);
  assert.equal(meta.title, 'api-backend_2026-10-01');
  assert.equal(meta.lastPrompt, 'Veja o pod model-hub que temos la');
  assert.equal(meta.started, Date.parse('2026-10-01T12:00:00.000Z'));
  assert.equal(meta.at, Date.parse('2026-12-04T10:00:00.000Z'));
});

test('parseClaudeSessionChunks strips synthetic hook/system prompts and keeps real human prompt', () => {
  const lines = [
    JSON.stringify({
      type: 'user',
      timestamp: '2026-12-04T09:00:00.000Z',
      message: { role: 'user', content: 'Implemente a rota de healthcheck' },
    }),
    JSON.stringify({
      type: 'user',
      isMeta: true,
      timestamp: '2026-12-04T09:01:00.000Z',
      message: { role: 'user', content: '<command-name>/clear</command-name>' },
    }),
    JSON.stringify({
      type: 'user',
      timestamp: '2026-12-04T09:02:00.000Z',
      message: {
        role: 'user',
        content: 'Stop hook feedback: BLOCKED: codebase-knowledge _index.json missing',
      },
    }),
    JSON.stringify({
      type: 'user',
      timestamp: '2026-12-04T09:03:00.000Z',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }],
      },
    }),
    JSON.stringify({
      type: 'user',
      timestamp: '2026-12-04T09:04:00.000Z',
      message: { role: 'user', content: '<task-notification>subagent done</task-notification>' },
    }),
  ].join('\n');

  const meta = parseClaudeSessionChunks(lines, '', 1_700_000_000_000);
  assert.equal(meta.lastPrompt, 'Implemente a rota de healthcheck');
  assert.equal(meta.title, 'Implemente a rota de healthcheck');
});

test('parseClaudeSessionChunks returns empty title and prompt for ghost/empty sessions', () => {
  const ghost = [
    JSON.stringify({ type: 'queue-operation', operation: 'enqueue' }),
    JSON.stringify({ type: 'file-history-snapshot', snapshot: {} }),
  ].join('\n');
  const meta = parseClaudeSessionChunks(ghost, '', 1_700_000_000_000);
  assert.equal(meta.title, '');
  assert.equal(meta.lastPrompt, '');
});

test('shortAge renders compact localized relative times', () => {
  const now = Date.now();
  assert.equal(shortAge(now - 5_000, 'pt'), 'agora');
  assert.equal(shortAge(now - 5_000, 'en'), 'now');
  assert.equal(shortAge(now - 5 * 60_000, 'pt'), '5m');
  assert.equal(shortAge(now - 3 * 3_600_000, 'en'), '3h');
  assert.equal(shortAge(now - 10 * 86_400_000, 'es'), '10d');
});

test('visLen accounts for ANSI escapes and wide emojis', () => {
  assert.equal(visLen('\x1b[32mhello\x1b[0m'), 5);
  assert.equal(visLen('🟠 Claude'), 9); // 2 + 1 + 6
});

test('formatSessionChoice omits duplicate prompt when identical to title and marks active sessions', () => {
  const same = formatSessionChoice({
    title: 'Veja se o deploy ja esta em producao',
    age: '3d',
    prompt: 'Veja se o deploy ja esta em producao agora',
    active: false,
  });
  assert.ok(same.includes('○'));
  assert.ok(!same.includes('"'));

  const distinct = formatSessionChoice({
    title: 'api-backend_2026-10-01',
    age: 'agora',
    prompt: 'Veja o pod model-hub',
    active: true,
  });
  assert.ok(distinct.includes('●'));
  assert.ok(distinct.includes('api-backend_2026-10-01'));
  assert.ok(distinct.includes('Veja o pod model-hub'));
});

test('deriveBranchedSessionTitle updates trailing dates or appends branch date', () => {
  const dec13 = Date.parse('2026-12-13T15:00:00.000Z');
  assert.equal(isClaudeAutoBranchTitle('Branched session (Branch)'), true);
  assert.equal(isClaudeAutoBranchTitle('Continue, internet caiu (Branch)'), true);
  assert.equal(isClaudeAutoBranchTitle('pubweb-link_sms-2026-12-13'), false);

  assert.equal(deriveBranchedSessionTitle('pubweb-backend_2026-10-01', dec13), 'pubweb-backend_2026-12-13');
  assert.equal(deriveBranchedSessionTitle('legolas-tools-2026-08-06', dec13), 'legolas-tools-2026-12-13');
  assert.equal(deriveBranchedSessionTitle('legolas-my-sites-2026_09_12', dec13), 'legolas-my-sites-2026_12_13');
  assert.equal(
    deriveBranchedSessionTitle('Ajustes de SEO (2026-12-10)', dec13),
    'Ajustes de SEO (2026-12-13)'
  );
  assert.equal(
    deriveBranchedSessionTitle('Ajustes de SEO na home', dec13),
    'Ajustes de SEO na home (2026-12-13)'
  );
});

test('resolveClaudeBranchedTitle inherits parent title across chained branches and preserves manual renames', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-branch-sessions-'));
  try {
    const dec13 = Date.parse('2026-12-13T15:00:00.000Z');
    const rootId = '11111111-1111-4111-8111-111111111111';
    const midId = '22222222-2222-4222-8222-222222222222';
    const leafId = '33333333-3333-4333-8333-333333333333';

    writeFileSync(
      join(dir, `${rootId}.jsonl`),
      [
        JSON.stringify({ type: 'custom-title', customTitle: 'pubweb-backend_2026-10-01', sessionId: rootId }),
        JSON.stringify({ type: 'user', message: { role: 'user', content: 'start' } }),
      ].join('\n') + '\n'
    );
    writeFileSync(
      join(dir, `${midId}.jsonl`),
      [
        JSON.stringify({
          type: 'derived-from',
          v: 1,
          sessionId: midId,
          sessions: [{ type: 'claude_code_session', id: rootId, via: 'branch' }],
        }),
        JSON.stringify({ type: 'custom-title', customTitle: 'Branched session (Branch)', sessionId: midId }),
      ].join('\n') + '\n'
    );
    writeFileSync(
      join(dir, `${leafId}.jsonl`),
      [
        JSON.stringify({
          type: 'derived-from',
          v: 1,
          sessionId: leafId,
          sessions: [{ type: 'claude_code_session', id: midId, via: 'branch' }],
        }),
        JSON.stringify({ type: 'custom-title', customTitle: 'Continue, internet caiu (Branch)', sessionId: leafId }),
      ].join('\n') + '\n'
    );

    const parsed = parseClaudeSessionChunks(
      JSON.stringify({
        type: 'derived-from',
        v: 1,
        sessionId: leafId,
        sessions: [{ type: 'claude_code_session', id: midId, via: 'branch' }],
      }),
      '',
      dec13
    );
    assert.equal(parsed.derivedFromId, midId);

    assert.equal(
      resolveClaudeBranchedTitle(dir, leafId, 'Continue, internet caiu (Branch)', dec13, midId),
      'pubweb-backend_2026-12-13'
    );
    // Manual /rename without (Branch) suffix is preserved untouched
    assert.equal(
      resolveClaudeBranchedTitle(dir, leafId, 'pubweb-link_sms-2026-12-13', dec13, midId),
      'pubweb-link_sms-2026-12-13'
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
