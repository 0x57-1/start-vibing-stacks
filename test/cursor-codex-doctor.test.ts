/**
 * Offline test suite for v3.4.0 capabilities:
 * - Cursor `.cursor/mcp.json` normalization & non-destructive merge
 * - Codex `.codex/config.toml` MCP export & non-destructive merge
 * - `.agents/skills/` open Agent Skills export (stack-scoped + preserves custom)
 * - `.codex/hooks.json` & `.cursor/hooks.json` export + non-destructive merge
 * - `svs-bridge.mjs` protocol translation for Cursor & Codex (`apply_patch`, lease blocks)
 * - `skill-sync.ts` bidirectional sync including `.agents/skills/` + valid HandoffEntry
 * - `svs doctor` health & CVE watchlist checks
 *
 * Run: npx tsx test/cursor-codex-doctor.test.ts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  normalizeCursorInterpolation,
  toCursorMcpJson,
  toKimiMcpJson,
  isMysqlMissingEnv,
  toCodexMcpTomlFragment,
  writeCodexProjectMcpConfig,
} from '../src/targets/mcp-export.js';
import { exportAgentsSkills } from '../src/targets/agents-skills.js';
import { exportHooksToTargets } from '../src/targets/hooks-export.js';
import { runDoctor } from '../src/doctor.js';
import { getCompatibleServers } from '../src/mcp.js';
import { exportCursorRules } from '../src/targets/cursor-rules.js';
import { syncCustomSkillAcrossTargets } from '../stacks/_shared/hooks/skill-sync.js';
import {
  extractTargetFiles,
  acquireFileLease,
  writeSession,
  readRecentHandoffs,
  getStateDir,
  ensureStateDirs,
} from '../stacks/_shared/hooks/_state.js';

let passed = 0;
const ROOT = path.resolve(import.meta.dirname, '..');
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

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `svs-${prefix}-`));
}

console.log('cursor-codex-doctor.test.ts');

// ---------------------------------------------------------------------------
// 1. Cursor MCP normalization & non-destructive merge
// ---------------------------------------------------------------------------
test('normalizeCursorInterpolation translates Claude/shell placeholders to Cursor syntax', () => {
  assert.equal(normalizeCursorInterpolation('${GITHUB_TOKEN}'), '${env:GITHUB_TOKEN}');
  assert.equal(normalizeCursorInterpolation('Bearer ${API_KEY:-fallback}'), 'Bearer ${env:API_KEY}');
  assert.equal(normalizeCursorInterpolation('$CLAUDE_PROJECT_DIR/scripts/run.mjs'), '${workspaceFolder}/scripts/run.mjs');
  assert.equal(normalizeCursorInterpolation('${HOME}/.cache/mcp'), '${userHome}/.cache/mcp');
  assert.equal(normalizeCursorInterpolation('${env:ALREADY_SET}'), '${env:ALREADY_SET}');
});

test('toCursorMcpJson normalizes stdio/remote entries, drops empty mysql & disabled, and preserves user servers', () => {
  const existing = {
    'user-custom': { type: 'stdio', command: 'node', args: ['./my-server.js'] },
  };
  const out = toCursorMcpJson(
    {
      context7: {
        command: 'npx',
        args: ['@upstash/context7-mcp@latest'],
      },
      'remote-docs': {
        type: 'http',
        url: 'https://mcp.example.com/mcp',
        headers: { Authorization: 'Bearer ${API_TOKEN}' },
      },
      mysql: {
        command: 'npx',
        args: ['-y', '@benborla29/mcp-server-mysql'],
        env: { MYSQL_HOST: '', MYSQL_USER: '', MYSQL_DATABASE: '' },
      },
      disabledOne: {
        disabled: true,
        command: 'npx',
        args: ['-y', 'some-pkg'],
      },
    },
    existing,
  );
  const parsed = JSON.parse(out) as { mcpServers: Record<string, Record<string, unknown>> };
  assert.ok(parsed.mcpServers['user-custom'], 'must preserve user-custom server');
  assert.equal(parsed.mcpServers.context7.type, 'stdio');
  assert.deepEqual(parsed.mcpServers.context7.args, ['-y', '@upstash/context7-mcp@latest']);
  assert.equal(parsed.mcpServers['remote-docs'].url, 'https://mcp.example.com/mcp');
  assert.equal(parsed.mcpServers['remote-docs'].type, undefined, 'Cursor remote entries must omit type');
  assert.deepEqual(parsed.mcpServers['remote-docs'].headers, {
    Authorization: 'Bearer ${env:API_TOKEN}',
  });
  assert.equal(parsed.mcpServers.mysql, undefined, 'unconfigured mysql must be dropped');
  assert.equal(parsed.mcpServers.disabledOne, undefined, 'disabled server must be dropped');
});

test('toKimiMcpJson drops mysql (including stale existing) and disabled entries, adds npx -y, and preserves user servers', () => {
  const existing = {
    'user-custom': { command: 'node', args: ['./custom.js'] },
    mysql: {
      command: 'npx',
      args: ['-y', '@benborla29/mcp-server-mysql'],
      env: { MYSQL_HOST: '127.0.0.1', MYSQL_USER: 'root', MYSQL_DATABASE: 'app' },
    },
  };
  const out = toKimiMcpJson(
    {
      context7: { command: 'npx', args: ['@upstash/context7-mcp@latest'] },
      mysql: {
        command: 'npx',
        args: ['-y', '@benborla29/mcp-server-mysql'],
        env: { MYSQL_HOST: '127.0.0.1', MYSQL_USER: 'root', MYSQL_DATABASE: 'app' },
      },
      disabledOne: { disabled: true, command: 'npx', args: ['-y', 'some-pkg'] },
    },
    existing,
  );
  const parsed = JSON.parse(out) as { mcpServers: Record<string, Record<string, unknown>> };
  assert.ok(parsed.mcpServers['user-custom'], 'must preserve user-custom server');
  assert.deepEqual(parsed.mcpServers.context7.args, ['-y', '@upstash/context7-mcp@latest']);
  assert.equal(parsed.mcpServers.mysql, undefined, 'mysql must be dropped in Kimi');
  assert.equal(parsed.mcpServers.disabledOne, undefined, 'disabled server must be dropped in Kimi');

  assert.equal(
    isMysqlMissingEnv('mysql', {
      command: 'npx',
      args: ['-y', '@benborla29/mcp-server-mysql'],
      env: { MYSQL_HOST: '${DB_HOST}', MYSQL_USER: '${DB_USERNAME}', MYSQL_DATABASE: '${DB_DATABASE}' },
    }),
    true,
    'unresolved ${DB_*} placeholders must be treated as missing MySQL env',
  );
});

// ---------------------------------------------------------------------------
// 2. Codex MCP TOML export & non-destructive merge
// ---------------------------------------------------------------------------
test('toCodexMcpTomlFragment emits valid TOML with bearer_token_env_var and npx -y', () => {
  const toml = toCodexMcpTomlFragment({
    context7: { command: 'npx', args: ['@upstash/context7-mcp@latest'] },
    stripe: {
      type: 'http',
      url: 'https://mcp.stripe.com',
      headers: { Authorization: 'Bearer ${STRIPE_KEY}' },
    },
  });
  assert.match(toml, /\[mcp_servers\.context7\]/);
  assert.match(toml, /args = \["-y", "@upstash\/context7-mcp@latest"\]/);
  assert.match(toml, /\[mcp_servers\.stripe\]/);
  assert.match(toml, /url = "https:\/\/mcp\.stripe\.com"/);
  assert.match(toml, /bearer_token_env_var = "STRIPE_KEY"/);
});

test('writeCodexProjectMcpConfig merges non-destructively inside SVS markers', () => {
  const dir = makeTempDir('codex-toml');
  try {
    fs.mkdirSync(path.join(dir, '.codex'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.codex', 'config.toml'),
      'model = "gpt-5.4"\n\n[mcp_servers.custom]\ncommand = "node"\nargs = ["custom.js"]\n',
      'utf-8',
    );
    writeCodexProjectMcpConfig(dir, {
      context7: { command: 'npx', args: ['-y', '@upstash/context7-mcp@latest'] },
    });
    const content = fs.readFileSync(path.join(dir, '.codex', 'config.toml'), 'utf-8');
    assert.match(content, /model = "gpt-5\.4"/);
    assert.match(content, /\[mcp_servers\.custom\]/);
    assert.match(content, /# SVS:MCP:START/);
    assert.match(content, /\[mcp_servers\.context7\]/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 3. `.agents/skills/` export (stack-scoped + preserves custom skills)
// ---------------------------------------------------------------------------
test('exportAgentsSkills writes stack-scoped skills and preserves custom skills', () => {
  const dir = makeTempDir('agents-skills');
  try {
    fs.mkdirSync(path.join(dir, '.claude', 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ stack: 'php', frontend: 'react-api' }),
      'utf-8',
    );
    // Seed minimal .claude/skills with one PHP skill, one macOS skill, and two shared skills
    for (const [slug, desc] of [
      ['security-baseline', 'Universal security baseline'],
      ['laravel-api-architecture', 'Laravel API architecture'],
      ['apple-security', 'Apple security'],
      ['spec-driven-flow', 'Lightweight spec workflow'],
    ]) {
      const sdir = path.join(dir, '.claude', 'skills', slug);
      fs.mkdirSync(sdir, { recursive: true });
      fs.writeFileSync(
        path.join(sdir, 'SKILL.md'),
        `---\nname: ${slug}\ndescription: ${desc}\nversion: 1.0.0\n---\n\n# ${slug}\n`,
        'utf-8',
      );
    }
    // Pre-existing user custom skill in .agents/skills/
    const customDir = path.join(dir, '.agents', 'skills', 'team-deploy');
    fs.mkdirSync(customDir, { recursive: true });
    fs.writeFileSync(
      path.join(customDir, 'SKILL.md'),
      '---\nname: team-deploy\ndescription: Custom team deploy\nversion: 1.0.0\n---\n\n# Custom\n',
      'utf-8',
    );

    const res = exportAgentsSkills(dir, { force: true });
    assert.equal(res.nativeSkillWritten, true);
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'security-baseline', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'laravel-api-architecture', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'spec-driven-flow', 'SKILL.md')));
    assert.ok(
      !fs.existsSync(path.join(dir, '.agents', 'skills', 'apple-security', 'SKILL.md')),
      'PHP repo must not export macOS skills to .agents/skills/',
    );
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'svs-policy', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'svs-dev-process', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(customDir, 'SKILL.md')), 'must preserve custom skill in .agents/skills/');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 4. Hooks export for Codex & Cursor (non-destructive merge)
// ---------------------------------------------------------------------------
test('exportHooksToTargets writes .codex/hooks.json and merges .cursor/hooks.json non-destructively', () => {
  const dir = makeTempDir('hooks-export');
  try {
    fs.mkdirSync(path.join(dir, '.claude', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'hooks', 'svs-bridge.mjs'), '// bridge\n', 'utf-8');
    fs.mkdirSync(path.join(dir, '.cursor'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.cursor', 'hooks.json'),
      JSON.stringify(
        {
          version: 1,
          hooks: {
            afterFileEdit: [{ command: './scripts/my-prettier-hook.sh' }],
          },
        },
        null,
        2,
      ),
      'utf-8',
    );

    const res = exportHooksToTargets(dir, { force: true, targets: ['codex', 'cursor'] });
    assert.equal(res.codexHooksWritten, true);
    assert.equal(res.cursorHooksWritten, true);

    const codexHooks = JSON.parse(fs.readFileSync(path.join(dir, '.codex', 'hooks.json'), 'utf-8'));
    assert.ok(codexHooks.hooks.SessionStart);
    assert.ok(codexHooks.hooks.PreToolUse);
    assert.ok(codexHooks.hooks.Stop);

    const cursorHooks = JSON.parse(fs.readFileSync(path.join(dir, '.cursor', 'hooks.json'), 'utf-8'));
    assert.equal(cursorHooks.version, 1);
    assert.ok(
      cursorHooks.hooks.afterFileEdit.some((h: { command: string }) => h.command === './scripts/my-prettier-hook.sh'),
      'must preserve existing user Cursor hook',
    );
    assert.ok(
      cursorHooks.hooks.afterFileEdit.some((h: { command: string }) => h.command.includes('svs-bridge.mjs cursor post-tool-use')),
      'must append SVS bridge entry',
    );
    assert.ok(
      cursorHooks.hooks.postToolUse.some(
        (h: { command: string; matcher?: string }) =>
          h.command.includes('svs-bridge.mjs cursor post-tool-use') && !h.matcher,
      ),
      'Cursor postToolUse must be unscoped (no matcher) so non-edit tools deliver queued peer inbox via additional_context',
    );
    assert.ok(
      cursorHooks.hooks.postToolUseFailure.some((h: { command: string }) =>
        h.command.includes('svs-bridge.mjs cursor post-tool-use'),
      ),
      'Cursor postToolUseFailure must wire SVS post-tool-use bridge',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 5. Codex apply_patch extraction & svs-bridge.mjs protocol translation
// ---------------------------------------------------------------------------
test('extractTargetFiles parses Codex apply_patch patch headers', () => {
  const patch = [
    '*** Begin Patch',
    '*** Update File: src/app.ts',
    '@@',
    '-old',
    '+new',
    '*** Add File: src/new-file.ts',
    '+export const x = 1;',
    '*** End Patch',
  ].join('\n');
  const files = extractTargetFiles('apply_patch', { input: patch }, '/repo');
  assert.deepEqual(files.sort(), ['src/app.ts', 'src/new-file.ts']);
});

test('svs-bridge.mjs enforces cross-model file leases with native Cursor and Codex deny payloads', () => {
  const dir = makeTempDir('bridge-e2e');
  try {
    // Copy hooks into temp project
    const hooksDst = path.join(dir, '.claude', 'hooks');
    fs.mkdirSync(hooksDst, { recursive: true });
    const hooksSrc = path.join(process.cwd(), 'stacks', '_shared', 'hooks');
    for (const f of fs.readdirSync(hooksSrc)) {
      if (f.endsWith('.ts') || f.endsWith('.mjs')) {
        fs.copyFileSync(path.join(hooksSrc, f), path.join(hooksDst, f));
      }
    }

    // Create an active Claude peer session holding a lease on src/api.ts
    const stateDir = getStateDir(dir);
    ensureStateDirs(stateDir);
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src', 'api.ts'), 'export const v = 1;\n', 'utf-8');
    spawnSync('git', ['init', '-q'], { cwd: dir });
    const peerId = 'claude-peer-live';
    const now = new Date().toISOString();
    writeSession(stateDir, {
      sessionId: peerId,
      target: 'claude',
      pid: process.pid,
      cwd: dir,
      startedAt: now,
      lastSeenAt: now,
      branch: 'main',
      filesTouched: ['src/api.ts'],
      filesCommitted: [],
      status: 'active',
    });
    acquireFileLease(stateDir, 'src/api.ts', {
      sessionId: peerId,
      target: 'claude',
      title: 'editing api',
      gitBranch: 'main',
    });

    const bridgePath = path.join(hooksDst, 'svs-bridge.mjs');

    // Cursor preToolUse trying to edit src/api.ts -> expect exit 2 + { permission: 'deny' }
    const cursorRes = spawnSync(process.execPath, [bridgePath, 'cursor', 'pre-tool-use'], {
      cwd: dir,
      input: JSON.stringify({
        conversation_id: 'cursor-conv-1',
        workspace_roots: [dir],
        hook_event_name: 'preToolUse',
        tool_name: 'Edit',
        tool_input: { file_path: path.join(dir, 'src/api.ts') },
      }),
      encoding: 'utf-8',
      timeout: 30000,
    });
    assert.equal(cursorRes.status, 2, `Cursor block should exit 2, got ${cursorRes.status}: ${cursorRes.stderr}`);
    const cursorOut = JSON.parse(cursorRes.stdout.trim());
    assert.equal(cursorOut.permission, 'deny');
    assert.ok(cursorOut.agent_message.includes('src/api.ts'));

    // Codex PreToolUse with apply_patch on src/api.ts -> expect exit 2 + hookSpecificOutput.permissionDecision: 'deny'
    const codexRes = spawnSync(process.execPath, [bridgePath, 'codex', 'pre-tool-use'], {
      cwd: dir,
      input: JSON.stringify({
        session_id: 'codex-thr-1',
        cwd: dir,
        hook_event_name: 'PreToolUse',
        tool_name: 'apply_patch',
        tool_input: { input: '*** Begin Patch\n*** Update File: src/api.ts\n*** End Patch' },
      }),
      encoding: 'utf-8',
      timeout: 30000,
    });
    assert.equal(codexRes.status, 2, `Codex block should exit 2, got ${codexRes.status}: ${codexRes.stderr}`);
    const codexOut = JSON.parse(codexRes.stdout.trim());
    assert.equal(codexOut.hookSpecificOutput?.permissionDecision, 'deny');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 6. skill-sync.ts mirrors to .agents/skills/ and logs valid HandoffEntry
// ---------------------------------------------------------------------------
test('syncCustomSkillAcrossTargets mirrors to .agents/skills/ and writes valid HandoffEntry', () => {
  const dir = makeTempDir('skill-sync-agents');
  try {
    fs.mkdirSync(path.join(dir, '.claude', 'skills', 'custom-deploy'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.agents', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(dir, '.grok', 'skills'), { recursive: true });
    const skillMd = path.join(dir, '.claude', 'skills', 'custom-deploy', 'SKILL.md');
    fs.writeFileSync(
      skillMd,
      '---\nname: custom-deploy\ndescription: Custom deploy workflow\nversion: 1.0.0\n---\n\n# Deploy\n',
      'utf-8',
    );

    const synced = syncCustomSkillAcrossTargets(dir, skillMd, { sessionId: 'sess-sync-1' });
    assert.equal(synced.synced, true);
    assert.ok(synced.mirroredTo.includes('agents'));
    assert.ok(synced.mirroredTo.includes('grok'));
    assert.ok(fs.existsSync(path.join(dir, '.agents', 'skills', 'custom-deploy', 'SKILL.md')));

    const handoffs = readRecentHandoffs(getStateDir(dir), 5);
    assert.equal(handoffs.length, 1);
    assert.equal(handoffs[0].target, 'claude');
    assert.equal(handoffs[0].sessionId, 'sess-sync-1');
    assert.equal(handoffs[0].kind, 'note');
    assert.ok(handoffs[0].ts && !Number.isNaN(Date.parse(handoffs[0].ts)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 7. svs doctor detects bad Cursor MCP & Dec 2026 CVE floor hits
// ---------------------------------------------------------------------------
test('runDoctor flags broken Cursor MCP placeholders, remote type, missing -y, and vulnerable deps', () => {
  const dir = makeTempDir('doctor-bad');
  try {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Test\n', 'utf-8');
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n', 'utf-8');
    fs.mkdirSync(path.join(dir, '.cursor'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.cursor', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          badStdio: { command: 'npx', args: ['@upstash/context7-mcp@latest'], env: { KEY: '${MY_KEY}' } },
          badRemote: { type: 'http', url: 'https://mcp.example.com' },
        },
      }),
      'utf-8',
    );
    fs.mkdirSync(path.join(dir, '.kimi-code'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.kimi-code', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          mysql: { command: 'npx', args: ['-y', '@benborla29/mcp-server-mysql'] },
        },
      }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'demo',
        dependencies: {
          axios: '1.12.0',
          'expo-jwt': '0.3.0',
        },
      }),
      'utf-8',
    );

    const report = runDoctor(dir);
    assert.ok(report.counts.fail >= 2, `Expected >=2 fails, got ${JSON.stringify(report.checks)}`);
    const cursorIssues = report.checks.filter((c) => c.id === 'mcp.cursor' && c.severity !== 'ok');
    assert.ok(cursorIssues.length >= 1, 'must flag broken .cursor/mcp.json');
    assert.ok(cursorIssues.some((c) => c.message.includes('env:') || c.message.includes('placeholder') || c.message.includes('type')));
    const kimiIssues = report.checks.filter((c) => c.id === 'mcp.kimi' && c.severity === 'warn');
    assert.ok(kimiIssues.length >= 1, 'must warn when .kimi-code/mcp.json contains flaky mysql MCP');
    assert.ok(kimiIssues.some((c) => c.message.includes('mysql')));
    const cveFails = report.checks.filter((c) => c.id === 'security.cve-watchlist' && c.severity === 'fail');
    assert.ok(cveFails.length >= 1, 'must flag CVE watchlist hits');
    assert.ok(cveFails.some((c) => c.message.includes('axios')));
    assert.ok(cveFails.some((c) => c.message.includes('expo-jwt')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runDoctor enforces Dec 2026 frontend, Node, and Python CVE floors', () => {
  const dir = makeTempDir('doctor-cve-dec26');
  try {
    fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Test\n', 'utf-8');
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents\n', 'utf-8');
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'demo-dec26',
        dependencies: {
          'react-router-dom': '7.18.4',
          fastify: '5.12.1',
          hono: '4.12.24',
          '@hono/node-server': '1.19.9',
          'drizzle-orm': '0.45.1',
          '@angular/platform-server': '22.1.5',
          '@angular/ssr': '21.0.3',
          nuxt: '4.5.0',
          '@sveltejs/kit': '3.1.0',
          '@react-native-community/cli': '19.1.1',
        },
        devDependencies: {
          vite: '8.3.2',
        },
      }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'pyproject.toml'),
      '[project]\nname = "auto"\ndependencies = [\n  "pyjwt==2.13.0",\n  "starlette>=1.2.0",\n  "urllib3==2.7.0",\n  "aiohttp==3.14.3",\n  "python-jose>=3.3.0",\n]\n',
      'utf-8',
    );

    const report = runDoctor(dir);
    const cve = report.checks.find((c) => c.id === 'security.cve-watchlist');
    assert.ok(cve && cve.severity === 'fail', `Expected CVE fail, got ${JSON.stringify(cve)}`);
    for (const needle of [
      'react-router-dom',
      'vite',
      'fastify',
      'hono',
      '@hono/node-server',
      'drizzle-orm',
      '@angular/platform-server',
      '@angular/ssr',
      'nuxt',
      '@sveltejs/kit',
      '@react-native-community/cli',
      'pyjwt',
      'starlette',
      'urllib3',
      'aiohttp',
      'python-jose',
    ]) {
      assert.ok(cve.message.includes(needle), `Expected ${needle} in ${cve.message}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runDoctor accepts patched Dec 2026 dependency floors', () => {
  const dir = makeTempDir('doctor-cve-patched');
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        dependencies: {
          'react-router': '8.5.1',
          vite: '8.3.3',
          fastify: '5.12.2',
          hono: '4.12.25',
          '@hono/node-server': '1.19.10',
          'drizzle-orm': '0.45.2',
          '@angular/core': '22.1.6',
          '@angular/compiler': '22.1.6',
          '@angular/platform-server': '22.1.6',
          '@angular/ssr': '21.2.0',
          nuxt: '4.5.1',
          '@sveltejs/kit': '3.1.1',
          '@react-native-community/cli': '19.1.2',
        },
      }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'composer.lock'),
      JSON.stringify({
        packages: [
          { name: 'laravel/framework', version: 'v13.44.1' },
          { name: 'symfony/html-sanitizer', version: 'v8.1.0' },
          { name: 'symfony/http-client', version: 'v8.1.0' },
          { name: 'symfony/http-foundation', version: 'v8.1.7' },
          { name: 'guzzlehttp/guzzle', version: 'v8.0.1' },
          { name: 'league/commonmark', version: 'v2.10.2' },
        ],
      }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'pyproject.toml'),
      '[project]\ndependencies = ["pyjwt==2.14.0", "cryptography==50.0.0", "urllib3==2.8.0", "aiohttp==3.14.4"]\n',
      'utf-8',
    );

    const report = runDoctor(dir);
    const cve = report.checks.find((check) => check.id === 'security.cve-watchlist');
    assert.ok(cve && cve.severity === 'ok', `Expected CVE pass, got ${JSON.stringify(cve)}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runDoctor catches nested, alternate-lockfile, EOL, RSC, Remix, and Symfony risks', () => {
  const dir = makeTempDir('doctor-cve-lockfiles');
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { next: '14.2.0', vite: '5.4.0' } }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'package-lock.json'),
      JSON.stringify({
        packages: {
          'node_modules/next': { version: '14.2.0' },
          'node_modules/vite': { version: '5.4.0' },
          'node_modules/example/node_modules/react-server-dom-webpack': { version: '19.3.0' },
        },
      }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'pnpm-lock.yaml'),
      "lockfileVersion: '9.0'\npackages:\n  '@remix-run/react@2.17.2': {}\n",
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'composer.lock'),
      JSON.stringify({
        packages: [{ name: 'symfony/html-sanitizer', version: 'v7.4.11' }],
        'packages-dev': [
          { name: 'symfony/http-client', version: 'v7.3.5' },
          { name: 'symfony/http-foundation', version: 'v7.4.18' },
          { name: 'laravel/framework', version: 'v11.9.0' },
          { name: 'guzzlehttp/guzzle', version: 'v7.15.1' },
          { name: 'league/commonmark', version: 'v2.10.1' },
        ],
      }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'pyproject.toml'),
      '[tool.poetry.dependencies]\ndjango = "4.2.0"\n',
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'uv.lock'),
      '[[package]]\nname = "pyjwt"\nversion = "2.13.0"\n',
      'utf-8',
    );
    fs.mkdirSync(path.join(dir, 'requirements'));
    fs.writeFileSync(
      path.join(dir, 'requirements', 'base.txt'),
      'fastapi==0.120.0\n',
      'utf-8',
    );

    const report = runDoctor(dir);
    const cve = report.checks.find((check) => check.id === 'security.cve-watchlist');
    assert.ok(cve && cve.severity === 'fail', `Expected CVE fail, got ${JSON.stringify(cve)}`);
    for (const needle of [
      'next',
      'vite',
      'react-server-dom-webpack',
      '@remix-run/react',
      'symfony/html-sanitizer',
      'symfony/http-client',
      'symfony/http-foundation',
      'laravel/framework',
      'guzzlehttp/guzzle',
      'league/commonmark',
      'django',
      'pyjwt',
    ]) {
      assert.ok(cve.message.includes(needle), `Expected ${needle} in ${cve.message}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runDoctor recognizes the SVS source tree without circular generated-install warnings', () => {
  const report = runDoctor(ROOT);
  assert.ok(report.checks.some((check) => check.id === 'source.repository' && check.severity === 'ok'));
  assert.ok(report.checks.some((check) => check.id === 'source.package-gate' && check.severity === 'ok'));
  assert.ok(report.checks.some((check) => check.id === 'source.skills' && check.severity === 'ok'));
  for (const skipped of ['setup.manifest', 'targets.agents-skills', 'targets.mcp-sync', 'mcp.cursor']) {
    assert.ok(!report.checks.some((check) => check.id === skipped), `source mode should skip ${skipped}`);
  }
  assert.equal(report.counts.fail, 0, JSON.stringify(report.checks));
});

test('v3.19.0: Cursor cli.json allows cargo/rustc/rustup and Rust MCP gating scopes playwright/figma to web frontends', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svs-cursor-rust-'));
  try {
    exportCursorRules(dir, 'rust-app', false);
    const cli = JSON.parse(fs.readFileSync(path.join(dir, '.cursor', 'cli.json'), 'utf8')) as {
      permissions?: { allow?: string[] };
    };
    const allow = cli.permissions?.allow ?? [];
    assert.ok(allow.includes('Shell(cargo:*)'), 'missing Shell(cargo:*)');
    assert.ok(allow.includes('Shell(rustc:*)'), 'missing Shell(rustc:*)');
    assert.ok(allow.includes('Shell(rustup:*)'), 'missing Shell(rustup:*)');

    const registry = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'stacks', '_shared', 'config', 'mcp-servers.json'), 'utf8')
    );
    const tauriServers = getCompatibleServers(registry, 'rust', 'sqlite', 'tauri-v2').map((s) => s.id);
    const tuiServers = getCompatibleServers(registry, 'rust', 'sqlite', 'ratatui').map((s) => s.id);
    const noneServers = getCompatibleServers(registry, 'rust', 'sqlite', 'none').map((s) => s.id);
    assert.ok(tauriServers.includes('playwright') && tauriServers.includes('figma'), tauriServers.join(','));
    assert.ok(!tuiServers.includes('playwright') && !tuiServers.includes('figma'), tuiServers.join(','));
    assert.ok(!noneServers.includes('playwright') && !noneServers.includes('figma'), noneServers.join(','));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v3.21.0: runDoctor --wake diagnoses ready & misconfigured wake channels passively across all 5 CLIs', () => {
  const dir = makeTempDir('doctor-wake');
  const fakeHome = makeTempDir('doctor-wake-home');
  try {
    // Seed minimal project with svs-mcp.mjs + _wake.ts + 5 target MCPs
    fs.mkdirSync(path.join(dir, '.claude', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'hooks', 'svs-mcp.mjs'), '// stub\n');
    fs.writeFileSync(path.join(dir, '.claude', 'hooks', '_wake.ts'), '// stub\n');
    fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { 'svs-peers': { command: 'node' } } }));
    fs.mkdirSync(path.join(dir, '.cursor'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { 'svs-peers': { command: 'node' } } }));
    fs.mkdirSync(path.join(dir, '.kimi-code'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.kimi-code', 'mcp.json'), JSON.stringify({ mcpServers: { 'svs-peers': { command: 'node' } } }));
    fs.mkdirSync(path.join(dir, '.codex'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.codex', 'config.toml'), '[mcp_servers."svs-peers"]\ncommand = "node"\nargs = [".claude/hooks/svs-mcp.mjs"]\n');
    fs.mkdirSync(path.join(dir, '.grok'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.grok', 'config.toml'), '[mcp_servers."svs-peers"]\ncommand = "node"\nargs = [".claude/hooks/svs-mcp.mjs"]\n');

    // Case 1: Misconfigured Grok (no use_leader), Kimi (no KAP), old Claude (<2.1.224), old Codex (no queue)
    fs.mkdirSync(path.join(fakeHome, '.grok'), { recursive: true });
    fs.writeFileSync(path.join(fakeHome, '.grok', 'config.toml'), '[cli]\nuse_leader = false\n');
    fs.mkdirSync(path.join(fakeHome, '.kimi-code'), { recursive: true });

    const warnReport = runDoctor(dir, {
      wake: true,
      wakeOverrides: {
        homeDir: fakeHome,
        env: {},
        probeBinary: (b) => ['claude', 'codex', 'grok', 'kimi'].includes(b),
        runCommand: (bin, args) => {
          if (bin === 'claude' && args[0] === '--version') return { status: 0, stdout: '2.1.100 (Claude Code)', stderr: '' };
          if (bin === 'codex' && args[0] === 'queue') return { status: 2, stdout: '', stderr: 'unknown subcommand queue' };
          return { status: 0, stdout: '', stderr: '' };
        },
      },
    });
    assert.equal(warnReport.checks.find((c) => c.id === 'wake.bus-mcp')?.severity, 'ok');
    assert.equal(warnReport.checks.find((c) => c.id === 'wake.claude')?.severity, 'warn');
    assert.equal(warnReport.checks.find((c) => c.id === 'wake.claude-inbound')?.severity, 'warn');
    assert.match(warnReport.checks.find((c) => c.id === 'wake.claude-inbound')?.fix || '', /crossSessionInbound/);
    assert.equal(warnReport.checks.find((c) => c.id === 'wake.codex')?.severity, 'warn');
    assert.equal(warnReport.checks.find((c) => c.id === 'wake.grok')?.severity, 'warn');
    assert.match(warnReport.checks.find((c) => c.id === 'wake.grok')?.fix || '', /use_leader = true/);
    assert.equal(warnReport.checks.find((c) => c.id === 'wake.kimi')?.severity, 'warn');
    assert.equal(warnReport.checks.find((c) => c.id === 'wake.cursor')?.severity, 'ok');

    // Case 2: All channels READY (using Windows named pipe syntax for cross-OS socket check + KAP instance + CURSOR_API_KEY + Claude crossSessionInbound="accept")
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.writeFileSync(
      path.join(fakeHome, '.claude', 'settings.json'),
      JSON.stringify({ crossSessionInbound: 'accept' }, null, 2) + '\n',
    );
    fs.mkdirSync(path.join(fakeHome, '.kimi-code', 'server', 'instances'), { recursive: true });
    fs.writeFileSync(
      path.join(fakeHome, '.kimi-code', 'server', 'instances', 'desktop.json'),
      JSON.stringify({ url: 'http://127.0.0.1:41234' }),
    );
    fs.writeFileSync(path.join(fakeHome, '.kimi-code', 'server.token'), 'kimi-secret-token\n');

    const okReport = runDoctor(dir, {
      wake: true,
      strict: true,
      wakeOverrides: {
        homeDir: fakeHome,
        env: {
          CLAUDE_CODE_MESSAGING_SOCKET: '\\\\.\\pipe\\claude-test',
          GROK_LEADER_SOCKET: '\\\\.\\pipe\\grok-test',
          CURSOR_API_KEY: 'cur_live_test',
        },
        probeBinary: (b) => ['claude', 'codex', 'grok', 'kimi'].includes(b),
        runCommand: (bin, args) => {
          if (bin === 'codex' && args[0] === 'queue') return { status: 0, stdout: 'Usage: codex queue --thread', stderr: '' };
          if (bin === 'codex' && args[0] === '--version') return { status: 0, stdout: 'codex-cli 0.150.0', stderr: '' };
          return { status: 0, stdout: '', stderr: '' };
        },
      },
    });
    assert.equal(okReport.ok, true, JSON.stringify(okReport.checks));
    assert.equal(okReport.counts.warn, 0);
    assert.equal(okReport.counts.fail, 0);
    assert.match(okReport.checks.find((c) => c.id === 'wake.claude')?.message || '', /READY/);
    assert.equal(okReport.checks.find((c) => c.id === 'wake.claude-inbound')?.severity, 'ok');
    assert.match(okReport.checks.find((c) => c.id === 'wake.codex')?.message || '', /READY/);
    assert.match(okReport.checks.find((c) => c.id === 'wake.grok')?.message || '', /READY/);
    assert.match(okReport.checks.find((c) => c.id === 'wake.kimi')?.message || '', /READY/);
    assert.match(okReport.checks.find((c) => c.id === 'wake.cursor')?.message || '', /READY/);

    // Case 3: Project .claude/settings.local.json tightening crossSessionInbound="hold" overrides user "accept"
    fs.writeFileSync(
      path.join(dir, '.claude', 'settings.local.json'),
      JSON.stringify({ crossSessionInbound: 'hold' }, null, 2) + '\n',
    );
    const repoHoldReport = runDoctor(dir, {
      wake: true,
      wakeOverrides: {
        homeDir: fakeHome,
        env: { CLAUDE_CODE_MESSAGING_SOCKET: '\\\\.\\pipe\\claude-test' },
        probeBinary: (b) => b === 'claude',
      },
    });
    const repoHoldCheck = repoHoldReport.checks.find((c) => c.id === 'wake.claude-inbound');
    assert.equal(repoHoldCheck?.severity, 'warn');
    assert.match(repoHoldCheck?.message || '', /settings\.local\.json.*hold/);

    // Case 4: External webhook peer (@grokbot) ready vs missing secret
    const whWarn = runDoctor(dir, {
      wake: true,
      wakeOverrides: {
        homeDir: fakeHome,
        env: { GROKBOT_WEBHOOK_ID: '11111111-2222-4333-8444-555555555555' },
        probeBinary: () => false,
      },
    });
    assert.equal(whWarn.checks.find((c) => c.id === 'wake.webhooks')?.severity, 'warn');
    assert.match(whWarn.checks.find((c) => c.id === 'wake.webhooks')?.message || '', /@grokbot.*GROKBOT_WEBHOOK_SECRET/);

    const whOk = runDoctor(dir, {
      wake: true,
      wakeOverrides: {
        homeDir: fakeHome,
        env: {
          GROKBOT_WEBHOOK_ID: '11111111-2222-4333-8444-555555555555',
          GROKBOT_WEBHOOK_SECRET: 'test-secret',
        },
        probeBinary: () => false,
      },
    });
    assert.equal(whOk.checks.find((c) => c.id === 'wake.webhooks')?.severity, 'ok');
    assert.match(whOk.checks.find((c) => c.id === 'wake.webhooks')?.message || '', /READY.*@grokbot/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

console.log(`\n${passed} passed`);
