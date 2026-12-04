import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  CONDITIONAL_MEMORY_FILES,
  CRITICAL_MEMORY_FILES,
  RETIRED_REL_PATHS,
  memoryFilesForStack,
} from '../src/memories-canon.ts';
import { exportGrokSkills, resolveProjectCuratedSkills } from '../src/targets/grok-skills.ts';
import { exportKimiAgents } from '../src/targets/kimi-agents.ts';
import { exportKimiSkills } from '../src/targets/kimi-skills.ts';

const ROOT = resolve(import.meta.dirname, '..');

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

test('memoryFilesForStack loads only lean critical set + stack memory (no conditional bloat)', () => {
  const php = memoryFilesForStack('php', 'react-api');
  assert.ok(php.includes('.claude/memories/laravel-page-layout.md'));
  assert.ok(php.includes('.claude/memories/verify-before-claim.md'));
  assert.ok(php.includes('.claude/memories/autonomous-planning.md'));
  assert.ok(!php.includes('.claude/memories/advertising-optimization-authorization.md'));
  assert.ok(!php.includes('.claude/memories/react-theme-parity.md'));
  assert.ok(php.length <= CRITICAL_MEMORY_FILES.length + 2);

  const mac = memoryFilesForStack('macos', 'none');
  assert.ok(mac.includes('.claude/memories/macos-native.md'));
  assert.ok(!mac.includes('.claude/memories/project-design-system.md'));

  // No overlap between critical and conditional
  const crit = new Set<string>(CRITICAL_MEMORY_FILES);
  for (const c of CONDITIONAL_MEMORY_FILES) {
    assert.ok(!crit.has(c), `overlap: ${c}`);
  }

  // jev-judge.ts is retired so migrate cleans legacy installs
  assert.ok(RETIRED_REL_PATHS.includes('.claude/hooks/jev-judge.ts'));
});

test('Grok stack-aware skill export gives PHP projects all PHP + React-API skills and zero Swift/Expo bloat', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-grok-php-'));
  try {
    mkdirSync(join(dir, '.claude', 'config'), { recursive: true });
    mkdirSync(join(dir, '.claude', 'memories'), { recursive: true });
    writeFileSync(
      join(dir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ stack: 'php', frontend: 'react-api' })
    );
    writeFileSync(join(dir, '.claude', 'memories', 'laravel-page-layout.md'), '# Laravel SPA + API Layout\n');

    const resolved = resolveProjectCuratedSkills(dir);
    assert.ok(resolved.includes('laravel-patterns'));
    assert.ok(resolved.includes('laravel-api-architecture'));
    assert.ok(resolved.includes('api-security'));
    assert.ok(resolved.includes('axios-laravel-api'));
    assert.ok(resolved.includes('react-api-standards'));
    assert.ok(!resolved.includes('swift-macos'));
    assert.ok(!resolved.includes('expo-router'));

    const res = exportGrokSkills(dir, { force: true });
    assert.ok(res.curatedCopied > 15, `expected >15 skills copied, got ${res.curatedCopied}`);
    assert.equal(existsSync(join(dir, '.grok/skills/laravel-patterns/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.grok/skills/axios-laravel-api/SKILL.md')), true);
    const memIdx = readFileSync(join(dir, '.grok/skills/svs-memory-index/SKILL.md'), 'utf8');
    assert.ok(memIdx.includes('laravel-page-layout.md'), 'dynamic memory index missing php memory');

    // Idempotent second run
    const res2 = exportGrokSkills(dir);
    assert.equal(res2.nativeSkillWritten, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Grok export on Node.js gives Next/Fastify/tRPC/Tailwind/Zod skills', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-grok-node-'));
  try {
    mkdirSync(join(dir, '.claude', 'config'), { recursive: true });
    writeFileSync(
      join(dir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ stack: 'nodejs', frontend: 'react-tailwind' })
    );
    const resolved = resolveProjectCuratedSkills(dir);
    assert.ok(resolved.includes('nextjs-app-router'));
    assert.ok(resolved.includes('api-security-node'));
    assert.ok(resolved.includes('fastify-api'));
    assert.ok(resolved.includes('trpc-api'));
    assert.ok(resolved.includes('tailwind-patterns'));
    assert.ok(resolved.includes('zod-validation'));
    assert.ok(resolved.includes('react-server-components'));
    assert.ok(!resolved.includes('laravel-patterns'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Kimi native agent export writes lean protocols without Claude/Grok-only frontmatter', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-kimi-agents-'));
  try {
    mkdirSync(join(dir, '.claude', 'config'), { recursive: true });
    writeFileSync(join(dir, '.claude', 'config', 'active-project.json'), JSON.stringify({ stack: 'python', frontend: 'none' }));

    const res = exportKimiAgents(dir, { force: true });
    assert.equal(res.written, 7);
    const auditor = readFileSync(join(dir, '.kimi-code/agents/security-auditor.md'), 'utf8');
    assert.ok(!auditor.includes('prompt_mode:'));
    assert.ok(!auditor.includes('claude-opus'));
    assert.ok(!auditor.includes('.grok/roles/'));

    const skills = exportKimiSkills(dir, { force: true });
    assert.equal(skills.nativeSkillWritten, true);
    assert.equal(existsSync(join(dir, '.kimi-code/skills/fastapi-patterns/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.kimi-code/skills/django-patterns/SKILL.md')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('check-expo-public-secrets catches leaked secret and passes clean fixture', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-rn-sec-'));
  const script = join(ROOT, 'stacks/react-native/scripts/check-expo-public-secrets.mjs');
  try {
    writeFileSync(join(dir, '.env'), 'EXPO_PUBLIC_API_URL=https://api.example.com\n');
    execFileSync(process.execPath, [script, dir], { stdio: 'pipe' });

    writeFileSync(join(dir, '.env'), 'EXPO_PUBLIC_ADMIN_SECRET=oops\n');
    assert.throws(() => execFileSync(process.execPath, [script, dir], { stdio: 'pipe' }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('check-apple-entitlements catches ATS disable and passes clean fixture', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-mac-sec-'));
  const script = join(ROOT, 'stacks/macos/scripts/check-apple-entitlements.mjs');
  try {
    writeFileSync(join(dir, 'Info.plist'), '<plist><dict><key>CFBundleName</key><string>App</string></dict></plist>');
    execFileSync(process.execPath, [script, dir], { stdio: 'pipe' });

    writeFileSync(join(dir, 'Info.plist'), '<plist><dict><key>NSAllowsArbitraryLoads</key><true/></dict></plist>');
    assert.throws(() => execFileSync(process.execPath, [script, dir], { stdio: 'pipe' }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nsetup-migrate: all passed');
