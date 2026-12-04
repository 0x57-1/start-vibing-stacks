import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  detectCustomSkillEdit,
  syncCustomSkillAcrossTargets,
} from '../stacks/_shared/hooks/skill-sync.ts';
import {
  adaptLinuxInstallCommand,
  claudeProjectSlug,
  detectPlatform,
  resolveWindowsInstallCommand,
} from '../src/platform.ts';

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

test('detectCustomSkillEdit recognizes Claude, Grok, and Kimi skills and skips reserved slugs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-skill-detect-'));
  try {
    const c = detectCustomSkillEdit(dir, join(dir, '.claude', 'skills', 'deploy-docker', 'SKILL.md'));
    assert.equal(c?.sourceTarget, 'claude');
    assert.equal(c?.slug, 'deploy-docker');

    const g = detectCustomSkillEdit(dir, '.grok/skills/stripe-billing/reference/webhooks.md');
    assert.equal(g?.sourceTarget, 'grok');
    assert.equal(g?.slug, 'stripe-billing');

    const k = detectCustomSkillEdit(dir, '.kimi-code\\skills\\custom-lint\\SKILL.md');
    assert.equal(k?.sourceTarget, 'kimi');
    assert.equal(k?.slug, 'custom-lint');

    // Reserved/runtime skills are ignored
    assert.equal(detectCustomSkillEdit(dir, '.grok/skills/svs-policy/SKILL.md'), null);
    assert.equal(detectCustomSkillEdit(dir, '.claude/skills/codebase-knowledge/domains/api.md'), null);
    assert.equal(detectCustomSkillEdit(dir, '.claude/skills/preline-moon/SKILL.md'), null);
    assert.equal(detectCustomSkillEdit(dir, 'src/index.ts'), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('syncCustomSkillAcrossTargets mirrors Claude → Grok + Kimi and writes handoff', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-skill-c2gk-'));
  try {
    mkdirSync(join(dir, '.claude', 'skills', 'my-deploy', 'reference'), { recursive: true });
    mkdirSync(join(dir, '.claude', 'state'), { recursive: true });
    mkdirSync(join(dir, '.grok', 'skills'), { recursive: true });
    mkdirSync(join(dir, '.kimi-code', 'skills'), { recursive: true });

    const skillPath = join(dir, '.claude', 'skills', 'my-deploy', 'SKILL.md');
    const refPath = join(dir, '.claude', 'skills', 'my-deploy', 'reference', 'checklist.md');
    writeFileSync(skillPath, '---\nname: my-deploy\nversion: 1.0.0\n---\n# Deploy\n');
    writeFileSync(refPath, '# Checklist\n');

    const res = syncCustomSkillAcrossTargets(dir, skillPath, { sessionId: 'sess-claude-1' });
    assert.equal(res.synced, true);
    assert.equal(res.sourceTarget, 'claude');
    assert.deepEqual(res.mirroredTo.sort(), ['grok', 'kimi']);
    assert.equal(res.filesCopied, 4);

    assert.equal(
      readFileSync(join(dir, '.grok', 'skills', 'my-deploy', 'SKILL.md'), 'utf8'),
      '---\nname: my-deploy\nversion: 1.0.0\n---\n# Deploy\n'
    );
    assert.ok(existsSync(join(dir, '.kimi-code', 'skills', 'my-deploy', 'reference', 'checklist.md')));

    // Idempotent second run copies 0 files
    const second = syncCustomSkillAcrossTargets(dir, skillPath);
    assert.equal(second.synced, false);
    assert.equal(second.filesCopied, 0);

    // Handoff logged for cross-CLI peer visibility
    const handoffPath = join(dir, '.claude', 'state', 'handoffs.jsonl');
    assert.ok(existsSync(handoffPath), 'handoffs.jsonl should exist');
    assert.ok(readFileSync(handoffPath, 'utf8').includes('my-deploy'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('syncCustomSkillAcrossTargets mirrors Grok → Claude + Kimi (reverse direction)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-skill-g2ck-'));
  try {
    mkdirSync(join(dir, '.claude', 'skills'), { recursive: true });
    mkdirSync(join(dir, '.grok', 'skills', 'grok-helper'), { recursive: true });
    mkdirSync(join(dir, '.kimi-code', 'skills'), { recursive: true });

    const grokSkill = join(dir, '.grok', 'skills', 'grok-helper', 'SKILL.md');
    writeFileSync(grokSkill, '---\nname: grok-helper\nversion: 1.0.0\n---\n# From Grok\n');

    const res = syncCustomSkillAcrossTargets(dir, grokSkill, { sessionId: 'sess-grok-1' });
    assert.equal(res.synced, true);
    assert.equal(res.sourceTarget, 'grok');
    assert.deepEqual(res.mirroredTo.sort(), ['claude', 'kimi']);
    assert.ok(existsSync(join(dir, '.claude', 'skills', 'grok-helper', 'SKILL.md')));
    assert.ok(existsSync(join(dir, '.kimi-code', 'skills', 'grok-helper', 'SKILL.md')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('platform helpers normalize POSIX and Windows slugs and resolve installers', () => {
  assert.equal(claudeProjectSlug('/Users/alice/projects/app'), '-Users-alice-projects-app');
  assert.equal(claudeProjectSlug('C:\\Users\\alice\\projects\\app'), 'C--Users-alice-projects-app');

  const win = detectPlatform('win32');
  assert.equal(win.os, 'windows');
  assert.equal(win.isWindows, true);
  assert.equal(win.label, 'Windows');

  const mac = detectPlatform('darwin');
  assert.equal(mac.os, 'macos');
  assert.equal(mac.isMac, true);

  assert.ok(resolveWindowsInstallCommand('node', 'winget')?.includes('OpenJS.NodeJS.LTS'));
  assert.ok(resolveWindowsInstallCommand('php', 'choco')?.includes('choco install php'));
  assert.ok(resolveWindowsInstallCommand('python3', 'scoop')?.includes('scoop install python'));

  assert.equal(adaptLinuxInstallCommand('sudo apt-get install -y php8.4', 'dnf'), 'sudo dnf install -y php8.4');
  assert.equal(adaptLinuxInstallCommand('sudo apt install -y nodejs', 'pacman'), 'sudo pacman -S --noconfirm nodejs');
  assert.equal(adaptLinuxInstallCommand('sudo apt-get install -y python3', 'apk'), 'sudo apk add --no-cache python3');
});

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nskill-sync-platform: all passed');
