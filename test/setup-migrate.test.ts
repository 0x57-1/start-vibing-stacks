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
import {
  exportGrokSkills,
  pruneBlockedSkillDirs,
  resolveProjectCuratedSkills,
} from '../src/targets/grok-skills.ts';
import { exportKimiAgents } from '../src/targets/kimi-agents.ts';
import { exportKimiSkills } from '../src/targets/kimi-skills.ts';
import {
  detectFrontend,
  detectNodeFramework,
  detectProject,
  detectRustFramework,
  detectTauriWebSkillsDir,
} from '../src/detector.ts';
import { filterServersForExport } from '../src/targets/mcp-export.ts';
import { setupProject } from '../src/setup.ts';
import { patchSettings, runMigrate } from '../src/migrate.ts';
import {
  AGENTS_DESIGN_SYSTEM_REL,
  DESIGN_SYSTEM_SKILL_REL,
  ensureProjectDesignSystem,
  GROK_DESIGN_SYSTEM_REL,
  KIMI_DESIGN_SYSTEM_REL,
  projectDesignSystemNeedsSeed,
} from '../src/targets/project-ui.ts';
import { runDoctor } from '../src/doctor.ts';

const ROOT = resolve(import.meta.dirname, '..');

let failed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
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
  assert.ok(php.includes('.claude/memories/security-contextual-calibration.md'));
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

test('Angular detection, curated skills, and 4-target design-system mirroring work cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-angular-'));
  try {
    writeFileSync(join(dir, 'angular.json'), JSON.stringify({ version: 1 }));
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'ng-app', dependencies: { '@angular/core': '^20.1.0', tailwindcss: '^4.3.0' } })
    );
    mkdirSync(join(dir, '.claude', 'config'), { recursive: true });
    writeFileSync(
      join(dir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ stack: 'nodejs', frontend: 'angular' })
    );

    const detected = detectProject(dir);
    assert.equal(detected.stacks[0]?.id, 'nodejs');
    assert.equal(detectNodeFramework(dir), 'angular');
    assert.equal(detectFrontend(dir, 'nodejs'), 'angular');

    const resolved = resolveProjectCuratedSkills(dir);
    assert.ok(resolved.includes('angular-standards'));
    assert.ok(resolved.includes('angular-ui-patterns'));
    assert.ok(resolved.includes('angular-testing'));
    assert.ok(resolved.includes('tailwind-patterns'));
    assert.ok(resolved.includes('axios-http-client'));
    assert.ok(resolved.includes('accessibility-wcag22'));
    assert.ok(!resolved.includes('preline-moon'));
    assert.ok(!resolved.includes('react-theme-apply'));

    assert.equal(projectDesignSystemNeedsSeed(dir, 'angular', 'nodejs'), true);
    const ds = ensureProjectDesignSystem(dir, { frontend: 'angular', stack: 'nodejs', projectName: 'ng-app' });
    assert.equal(ds.seeded, true);
    assert.equal(ds.mirroredTargets.length, 3);
    assert.equal(existsSync(join(dir, DESIGN_SYSTEM_SKILL_REL)), true);
    assert.equal(existsSync(join(dir, GROK_DESIGN_SYSTEM_REL)), true);
    assert.equal(existsSync(join(dir, AGENTS_DESIGN_SYSTEM_REL)), true);
    assert.equal(existsSync(join(dir, KIMI_DESIGN_SYSTEM_REL)), true);
    assert.equal(projectDesignSystemNeedsSeed(dir, 'angular', 'nodejs'), false);
    const body = readFileSync(join(dir, DESIGN_SYSTEM_SKILL_REL), 'utf8');
    assert.ok(body.includes('Angular'), 'expected Angular design-system seed');
    assert.ok(!body.includes('uiStyles.js'), 'Angular seed must not reference Preline uiStyles.js');

    // Doctor detects legacy tailwind.config.js on Tailwind 4
    writeFileSync(join(dir, 'tailwind.config.js'), 'module.exports = {};\n');
    const report = runDoctor(dir);
    assert.ok(
      report.checks.some((c) => c.id === 'frontend.tailwind-v4-legacy-config' && c.severity === 'warn'),
      'expected doctor to warn on legacy tailwind.config.js with Tailwind 4'
    );
    assert.ok(
      report.checks.some((c) => c.id === 'frontend.design-system' && c.severity === 'ok'),
      'expected doctor design-system check ok after 4-target mirror'
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('React curated skills include react-standards/react-ui-patterns/shadcn-ui and macOS receives macos-ui-hig + native seed', () => {
  const reactDir = mkdtempSync(join(tmpdir(), 'svs-react-curated-'));
  const macDir = mkdtempSync(join(tmpdir(), 'svs-mac-ui-'));
  try {
    mkdirSync(join(reactDir, '.claude', 'config'), { recursive: true });
    writeFileSync(
      join(reactDir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ stack: 'nodejs', frontend: 'react-tailwind' })
    );
    const reactResolved = resolveProjectCuratedSkills(reactDir);
    assert.ok(reactResolved.includes('react-standards'));
    assert.ok(reactResolved.includes('react-ui-patterns'));
    assert.ok(reactResolved.includes('shadcn-ui'));
    assert.ok(reactResolved.includes('accessibility-wcag22'));
    assert.ok(reactResolved.includes('axios-http-client'));

    mkdirSync(join(macDir, '.claude', 'config'), { recursive: true });
    writeFileSync(join(macDir, 'Package.swift'), '// swift-tools-version: 6.0\n');
    writeFileSync(
      join(macDir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ stack: 'macos', frontend: 'none' })
    );
    const macResolved = resolveProjectCuratedSkills(macDir);
    assert.ok(macResolved.includes('macos-ui-hig'));
    assert.ok(macResolved.includes('swift-macos'));
    assert.ok(!macResolved.includes('axios-http-client'));
    assert.ok(!macResolved.includes('playwright-automation'));

    const macDs = ensureProjectDesignSystem(macDir, { frontend: 'none', stack: 'macos', projectName: 'MacTool' });
    assert.equal(macDs.seeded, true);
    assert.equal(macDs.mirroredTargets.length, 3);
    const macBody = readFileSync(join(macDir, DESIGN_SYSTEM_SKILL_REL), 'utf8');
    assert.ok(macBody.includes('macOS / Apple HIG'));
  } finally {
    rmSync(reactDir, { recursive: true, force: true });
    rmSync(macDir, { recursive: true, force: true });
  }
});

test('Vue/Svelte curated skills + Python automation memory + static Python/Apple security checks', () => {
  const vueDir = mkdtempSync(join(tmpdir(), 'svs-vue-'));
  const svDir = mkdtempSync(join(tmpdir(), 'svs-svelte-'));
  try {
    mkdirSync(join(vueDir, '.claude', 'config'), { recursive: true });
    writeFileSync(
      join(vueDir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ stack: 'nodejs', frontend: 'vue' })
    );
    const vueSkills = resolveProjectCuratedSkills(vueDir);
    assert.ok(vueSkills.includes('vue-nuxt-standards'));
    assert.ok(vueSkills.includes('tailwind-patterns'));
    assert.ok(!vueSkills.includes('react-theme-apply'));

    mkdirSync(join(svDir, '.claude', 'config'), { recursive: true });
    writeFileSync(
      join(svDir, '.claude', 'config', 'active-project.json'),
      JSON.stringify({ stack: 'nodejs', frontend: 'svelte' })
    );
    const svSkills = resolveProjectCuratedSkills(svDir);
    assert.ok(svSkills.includes('svelte-kit-standards'));
    assert.ok(svSkills.includes('tailwind-patterns'));

    const pyMems = memoryFilesForStack('python', 'none');
    assert.ok(pyMems.includes('.claude/memories/python-automation.md'));
  } finally {
    rmSync(vueDir, { recursive: true, force: true });
    rmSync(svDir, { recursive: true, force: true });
  }
});

test('PHP and Python expose Vue/Svelte parity and Python consistently requires patched 3.15+', () => {
  const php = JSON.parse(readFileSync(join(ROOT, 'stacks/php/stack.json'), 'utf8')) as {
    frontendOptions: Array<{ id: string; skillsDir?: string }>;
  };
  const python = JSON.parse(readFileSync(join(ROOT, 'stacks/python/stack.json'), 'utf8')) as {
    runtime: string;
    minVersion: string;
    frontendOptions: Array<{ id: string; skillsDir?: string }>;
    requirements: Array<{
      name: string;
      minVersion: string;
      installCommand: Record<string, string>;
    }>;
  };

  for (const stack of [php, python]) {
    assert.equal(stack.frontendOptions.find((option) => option.id === 'vue')?.skillsDir, 'vue');
    assert.equal(stack.frontendOptions.find((option) => option.id === 'svelte')?.skillsDir, 'svelte');
  }

  assert.match(python.runtime, /3\.15\.2\+/);
  assert.equal(python.minVersion, '3.15.2');
  const requirement = python.requirements.find((item) => item.name === 'Python');
  assert.equal(requirement?.minVersion, '3.15.2');
  assert.match(requirement?.installCommand.macos ?? '', /3\.15/);
  assert.match(requirement?.installCommand.linux ?? '', /3\.15\.2/);
  assert.doesNotMatch(JSON.stringify(python), /curl\s.*\|\s*(?:sh|bash)/);
});

test('pruneBlockedSkillDirs drops offensive packs while preserving defensive skills', () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-prune-skills-'));
  try {
    const offensive = [
      'cybersecurity-suite',
      'analyzing-malware-samples',
      'building-c2-infra',
      'exploit-pack-tools',
      'exploiting-ms17-010-eternalblue-vulnerability',
      'exploiting-zerologon-cve-2020-1472',
      'exploiting-vulnerabilities-with-metasploit-framework',
      'conducting-domain-persistence-with-dcsync',
      'conducting-spearphishing-simulation-campaign',
      'bypassing-authentication-with-forced-browsing',
    ];
    const defensive = [
      'phishing-detection',
      'exploit-mitigation',
      'security-assessment-ops',
    ];
    for (const name of [...offensive, ...defensive]) {
      mkdirSync(join(dir, name), { recursive: true });
      writeFileSync(join(dir, name, 'SKILL.md'), `---\nname: ${name}\nversion: 1.0.0\n---\n`);
    }

    pruneBlockedSkillDirs(dir);

    for (const name of offensive) {
      assert.equal(existsSync(join(dir, name)), false, `Expected offensive skill ${name} to be pruned`);
    }
    for (const name of defensive) {
      assert.equal(existsSync(join(dir, name)), true, `Expected defensive skill ${name} to be preserved`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function testAsync(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL ${name}\n     ${(err as Error).message}`);
  }
}

await testAsync('iOS native stack detects iOS Xcode projects, shares Apple skills, seeds iOS design-system, and exports Xcode MCP', async () => {
  const iosDir = mkdtempSync(join(tmpdir(), 'svs-ios-stack-'));
  const macDir = mkdtempSync(join(tmpdir(), 'svs-mac-detect-'));
  try {
    // 1. iOS .xcodeproj detection vs macOS .xcodeproj detection
    mkdirSync(join(iosDir, 'MyPhoneApp.xcodeproj'), { recursive: true });
    writeFileSync(
      join(iosDir, 'MyPhoneApp.xcodeproj', 'project.pbxproj'),
      'SDKROOT = iphoneos;\nIPHONEOS_DEPLOYMENT_TARGET = 18.0;\nTARGETED_DEVICE_FAMILY = "1,2";\n'
    );
    const iosDetected = detectProject(iosDir);
    assert.equal(iosDetected.stacks[0]?.id, 'ios', `expected ios first, got ${JSON.stringify(iosDetected.stacks)}`);
    assert.equal(detectFrontend(iosDir, 'ios'), 'none');

    mkdirSync(join(macDir, 'MyMacApp.xcodeproj'), { recursive: true });
    writeFileSync(
      join(macDir, 'MyMacApp.xcodeproj', 'project.pbxproj'),
      'SDKROOT = macosx;\nMACOSX_DEPLOYMENT_TARGET = 15.0;\n'
    );
    const macDetected = detectProject(macDir);
    assert.equal(macDetected.stacks[0]?.id, 'macos', `expected macos first, got ${JSON.stringify(macDetected.stacks)}`);

    // 1b. XcodeGen project.yml detection for iOS
    const xgenDir = mkdtempSync(join(tmpdir(), 'svs-ios-xgen-'));
    try {
      writeFileSync(
        join(xgenDir, 'project.yml'),
        'name: MobileApp\ntargets:\n  MobileApp:\n    type: application\n    platform: iOS\n'
      );
      const xgenDetected = detectProject(xgenDir);
      assert.equal(xgenDetected.stacks[0]?.id, 'ios', `expected ios from project.yml, got ${JSON.stringify(xgenDetected.stacks)}`);
    } finally {
      rmSync(xgenDir, { recursive: true, force: true });
    }

    // 1c. domain-mapping.json covers Swift tests and views
    const mapping = JSON.parse(readFileSync(join(ROOT, 'stacks/_shared/config/domain-mapping.json'), 'utf8')) as {
      domains: Record<string, { patterns: string[] }>;
    };
    assert.ok(mapping.domains.testing?.patterns.includes('**/*Tests.swift'));
    assert.ok(mapping.domains['ui-components']?.patterns.includes('**/*View.swift'));

    // 2. Full setupProject for stack=ios
    const ok = await setupProject(
      iosDir,
      {
        name: 'MyPhoneApp',
        stack: 'ios',
        framework: 'swiftui-uikit',
        database: 'swiftdata',
        frontend: 'none',
        deploy: 'testflight',
        mcps: ['xcode'],
        cursorRules: false,
      },
      { force: true, noClaude: true }
    );
    assert.equal(ok, true);

    // 3. Dedicated + shared cross-Apple skills present in .claude/skills and curated targets
    for (const s of ['ios-app', 'ios-ui-hig', 'ios-security-attest', 'swift-ios', 'apple-security', 'apple-testing', 'apple-ai', 'mobile-exploratory-qa']) {
      assert.equal(existsSync(join(iosDir, '.claude/skills', s, 'SKILL.md')), true, `missing .claude skill ${s}`);
      assert.equal(existsSync(join(iosDir, '.agents/skills', s, 'SKILL.md')), true, `missing .agents skill ${s}`);
      assert.equal(existsSync(join(iosDir, '.grok/skills', s, 'SKILL.md')), true, `missing .grok skill ${s}`);
      assert.equal(existsSync(join(iosDir, '.kimi-code/skills', s, 'SKILL.md')), true, `missing .kimi-code skill ${s}`);
    }
    const curated = resolveProjectCuratedSkills(iosDir);
    assert.ok(curated.includes('ios-security-attest'));
    assert.ok(curated.includes('apple-security'));
    assert.ok(!curated.includes('frontend-design-craft'));
    assert.ok(!curated.includes('axios-http-client'));
    assert.ok(!curated.includes('playwright-automation'));

    // 4. iOS memory, scripts, workflows, CLAUDE.md, and 4-target design-system seed
    const mems = memoryFilesForStack('ios', 'none');
    assert.ok(mems.includes('.claude/memories/ios-native.md'));
    assert.ok(!mems.includes('.claude/memories/macos-native.md'));
    assert.equal(existsSync(join(iosDir, 'scripts/ios-dev.mjs')), true);
    assert.equal(existsSync(join(iosDir, 'scripts/check-apple-entitlements.mjs')), true);
    assert.equal(existsSync(join(iosDir, '.github/workflows/ci.yml')), true);
    assert.ok(readFileSync(join(iosDir, 'CLAUDE.md'), 'utf8').includes('iPhone Simulator'));

    const dsBody = readFileSync(join(iosDir, DESIGN_SYSTEM_SKILL_REL), 'utf8');
    assert.ok(dsBody.includes('iOS / Apple HIG'));
    assert.equal(existsSync(join(iosDir, AGENTS_DESIGN_SYSTEM_REL)), true);
    assert.equal(existsSync(join(iosDir, GROK_DESIGN_SYSTEM_REL)), true);
    assert.equal(existsSync(join(iosDir, KIMI_DESIGN_SYSTEM_REL)), true);

    // 5. MCP export keeps only xcrun mcpbridge for ios
    const filtered = filterServersForExport(
      {
        playwright: { command: 'npx', args: ['-y', '@playwright/mcp@latest'] },
        context7: { command: 'npx', args: ['-y', '@upstash/context7-mcp'] },
      },
      'ios'
    );
    assert.deepEqual(Object.keys(filtered.servers), ['xcode']);
    assert.equal(filtered.servers.xcode?.command, 'xcrun');
  } finally {
    rmSync(iosDir, { recursive: true, force: true });
    rmSync(macDir, { recursive: true, force: true });
  }
});

await testAsync('Android native stack detects Gradle Android projects (not Expo/RN), seeds Material 3 design-system, and validates check-android-security.mjs', async () => {
  const androidDir = mkdtempSync(join(tmpdir(), 'svs-android-stack-'));
  const rnDir = mkdtempSync(join(tmpdir(), 'svs-rn-with-android-'));
  try {
    // 1. Native Android Gradle project detection
    mkdirSync(join(androidDir, 'app', 'src', 'main'), { recursive: true });
    writeFileSync(
      join(androidDir, 'app', 'build.gradle.kts'),
      'plugins { id("com.android.application") }\nandroid { compileSdk = 36 }\n'
    );
    writeFileSync(
      join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml'),
      '<manifest package="com.example.app"><application android:allowBackup="false" /></manifest>\n'
    );
    const detected = detectProject(androidDir);
    assert.equal(detected.stacks[0]?.id, 'android', `expected android first, got ${JSON.stringify(detected.stacks)}`);
    assert.equal(detectFrontend(androidDir, 'android'), 'none');

    // 1b. Expo/RN project with android/ subfolder still detects react-native (not android)
    mkdirSync(join(rnDir, 'android', 'app'), { recursive: true });
    writeFileSync(
      join(rnDir, 'package.json'),
      JSON.stringify({ dependencies: { expo: '^58.0.0', 'react-native': '0.88.1' } })
    );
    writeFileSync(join(rnDir, 'app.json'), JSON.stringify({ expo: { name: 'RnApp', slug: 'rn-app' } }));
    writeFileSync(join(rnDir, 'android', 'app', 'build.gradle'), 'apply plugin: "com.android.application"\n');
    const rnDetected = detectProject(rnDir);
    assert.equal(rnDetected.stacks[0]?.id, 'react-native', `expected react-native first, got ${JSON.stringify(rnDetected.stacks)}`);

    // 1c. domain-mapping.json covers Kotlin screens, DAOs, and tests
    const mapping = JSON.parse(readFileSync(join(ROOT, 'stacks/_shared/config/domain-mapping.json'), 'utf8')) as {
      domains: Record<string, { patterns: string[] }>;
    };
    assert.ok(mapping.domains.testing?.patterns.includes('**/*Test.kt'));
    assert.ok(mapping.domains.pages?.patterns.includes('**/*Screen.kt'));

    // 2. Full setupProject for stack=android
    const ok = await setupProject(
      androidDir,
      {
        name: 'MyAndroidApp',
        stack: 'android',
        framework: 'compose-m3',
        database: 'room',
        frontend: 'none',
        deploy: 'play-internal',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true }
    );
    assert.equal(ok, true);

    // 3. Dedicated Android skills present in .claude/skills and curated targets
    for (const s of [
      'android-app',
      'android-ui-compose',
      'android-security-integrity',
      'android-persistence',
      'android-testing',
      'kotlin-android',
      'mobile-exploratory-qa',
    ]) {
      assert.equal(existsSync(join(androidDir, '.claude/skills', s, 'SKILL.md')), true, `missing .claude skill ${s}`);
      assert.equal(existsSync(join(androidDir, '.agents/skills', s, 'SKILL.md')), true, `missing .agents skill ${s}`);
      assert.equal(existsSync(join(androidDir, '.grok/skills', s, 'SKILL.md')), true, `missing .grok skill ${s}`);
      assert.equal(existsSync(join(androidDir, '.kimi-code/skills', s, 'SKILL.md')), true, `missing .kimi-code skill ${s}`);
    }
    const curated = resolveProjectCuratedSkills(androidDir);
    assert.ok(curated.includes('android-security-integrity'));
    assert.ok(curated.includes('android-persistence'));
    assert.ok(!curated.includes('axios-http-client'));
    assert.ok(!curated.includes('playwright-automation'));
    assert.ok(!curated.includes('frontend-design-craft'));

    // 4. Android memory, scripts, workflows, CLAUDE.md, and 4-target Material 3 design-system seed
    const mems = memoryFilesForStack('android', 'none');
    assert.ok(mems.includes('.claude/memories/android-native.md'));
    assert.ok(!mems.includes('.claude/memories/ios-native.md'));
    assert.equal(existsSync(join(androidDir, 'scripts/android-dev.mjs')), true);
    assert.equal(existsSync(join(androidDir, 'scripts/check-android-security.mjs')), true);
    assert.equal(existsSync(join(androidDir, '.github/workflows/ci.yml')), true);
    assert.ok(readFileSync(join(androidDir, 'CLAUDE.md'), 'utf8').includes('Jetpack Compose'));

    const dsBody = readFileSync(join(androidDir, DESIGN_SYSTEM_SKILL_REL), 'utf8');
    assert.ok(dsBody.includes('Android / Material 3'));
    assert.equal(existsSync(join(androidDir, AGENTS_DESIGN_SYSTEM_REL)), true);
    assert.equal(existsSync(join(androidDir, GROK_DESIGN_SYSTEM_REL)), true);
    assert.equal(existsSync(join(androidDir, KIMI_DESIGN_SYSTEM_REL)), true);

    // 5. check-android-security.mjs passes on clean fixture and catches cleartext traffic
    const cleanRes = execFileSync(process.execPath, [join(androidDir, 'scripts/check-android-security.mjs')], {
      cwd: androidDir,
      encoding: 'utf8',
    });
    assert.ok(cleanRes.length >= 0);

    writeFileSync(
      join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml'),
      '<manifest package="com.example.app"><application android:usesCleartextTraffic="true" android:debuggable="true" /></manifest>\n'
    );
    let caught = false;
    try {
      execFileSync(process.execPath, [join(androidDir, 'scripts/check-android-security.mjs')], {
        cwd: androidDir,
        stdio: 'pipe',
      });
    } catch {
      caught = true;
    }
    assert.equal(caught, true, 'check-android-security.mjs should fail on usesCleartextTraffic + debuggable');
  } finally {
    rmSync(androidDir, { recursive: true, force: true });
    rmSync(rnDir, { recursive: true, force: true });
  }
});

await testAsync('Web stacks receive frontend-design-craft across all targets while API-only projects skip it', async () => {
  const webDir = mkdtempSync(join(tmpdir(), 'svs-web-craft-'));
  const apiOnlyDir = mkdtempSync(join(tmpdir(), 'svs-api-only-'));
  try {
    writeFileSync(join(webDir, 'package.json'), JSON.stringify({ name: 'web-app', dependencies: { next: '16.0.0', react: '19.3.1' } }));
    mkdirSync(join(webDir, '.cursor/skills/ui-ux-pro-max'), { recursive: true });
    writeFileSync(join(webDir, '.cursor/skills/ui-ux-pro-max/SKILL.md'), '---\nname: ui-ux-pro-max\ndescription: stub\nversion: 1.0.0\n---\n');
    const okWeb = await setupProject(
      webDir,
      { stack: 'nodejs', framework: 'nextjs', database: 'postgresql', frontend: 'react', deploy: 'vercel' },
      { force: true, noClaude: true }
    );
    assert.equal(okWeb, true);
    assert.equal(existsSync(join(webDir, '.claude/skills/frontend-design-craft/SKILL.md')), true);
    assert.equal(existsSync(join(webDir, '.agents/skills/frontend-design-craft/SKILL.md')), true);
    assert.ok(resolveProjectCuratedSkills(webDir).includes('frontend-design-craft'));

    writeFileSync(join(apiOnlyDir, 'pyproject.toml'), '[project]\nname = "api-only"\n');
    const okApi = await setupProject(
      apiOnlyDir,
      { stack: 'python', framework: 'fastapi', database: 'postgresql', frontend: 'none', deploy: 'docker' },
      { force: true, noClaude: true }
    );
    assert.equal(okApi, true);
    assert.equal(existsSync(join(apiOnlyDir, '.claude/skills/frontend-design-craft/SKILL.md')), false);
    assert.ok(!resolveProjectCuratedSkills(apiOnlyDir).includes('frontend-design-craft'));
  } finally {
    rmSync(webDir, { recursive: true, force: true });
    rmSync(apiOnlyDir, { recursive: true, force: true });
  }
});

await testAsync('svs-run.mjs executes hooks cleanly and patchSettings upgrades legacy npx tsx hooks + timeouts idempotently', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-fast-hooks-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'hook-test' }));
    mkdirSync(join(dir, '.cursor/skills/ui-ux-pro-max'), { recursive: true });
    writeFileSync(join(dir, '.cursor/skills/ui-ux-pro-max/SKILL.md'), '---\nname: ui-ux-pro-max\ndescription: stub\nversion: 1.0.0\n---\n');
    const ok = await setupProject(
      dir,
      { stack: 'nodejs', framework: 'hono', database: 'sqlite', frontend: 'none', deploy: 'docker' },
      { force: true, noClaude: true }
    );
    assert.equal(ok, true);
    assert.equal(existsSync(join(dir, '.claude/hooks/svs-run.mjs')), true);

    const freshSettings = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
    assert.equal(freshSettings.model, 'claude-opus-5-5');
    assert.equal(freshSettings.advisorModel, 'claude-opus-5-5');
    assert.equal(freshSettings.ultracode, false);
    const workflowPreBlock = freshSettings.hooks.PreToolUse.find((b: any) => b.matcher === 'Workflow');
    assert.ok(workflowPreBlock, 'setup must wire PreToolUse Workflow matcher');
    assert.equal(
      workflowPreBlock.hooks[0].command,
      'node "$CLAUDE_PROJECT_DIR/.claude/hooks/svs-run.mjs" workflow-guard'
    );
    const upsHook = freshSettings.hooks.UserPromptSubmit[0].hooks[0];
    assert.equal(upsHook.command, 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/svs-run.mjs" user-prompt-submit');
    assert.equal(upsHook.timeout, 25);

    // Run svs-run.mjs end-to-end against user-prompt-submit.ts
    const runOut = execFileSync(
      process.execPath,
      [join(dir, '.claude/hooks/svs-run.mjs'), 'user-prompt-submit'],
      {
        cwd: dir,
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
        input: JSON.stringify({ prompt: 'hello world', session_id: 'svs-run-test', cwd: dir }),
        encoding: 'utf8',
        timeout: 30000,
      }
    );
    const parsedOut = JSON.parse(runOut.trim());
    assert.equal(parsedOut.continue, true);
    assert.ok(typeof parsedOut.systemMessage === 'string' && parsedOut.systemMessage.length > 0);

    // Missing hook fails open with exit 0
    execFileSync(process.execPath, [join(dir, '.claude/hooks/svs-run.mjs'), 'does-not-exist'], {
      cwd: dir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
      stdio: 'pipe',
      timeout: 15000,
    });

    // Legacy settings.json with npx tsx + timeout: 10 / 5 + custom hook
    const legacySettings = {
      model: 'claude-opus-5-5',
      ultracode: true,
      effortLevel: 'xhigh',
      permissions: { defaultMode: 'bypassPermissions', allow: ['Read'] },
      hooks: {
        UserPromptSubmit: [
          {
            matcher: '',
            hooks: [
              {
                type: 'command',
                command: 'npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/user-prompt-submit.ts"',
                timeout: 10,
              },
              {
                type: 'command',
                command: 'node ./scripts/my-custom-hook.mjs',
                timeout: 8,
              },
            ],
          },
        ],
        PreToolUse: [
          {
            matcher: 'Edit|Write|MultiEdit|NotebookEdit',
            hooks: [
              {
                type: 'command',
                command: 'npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/pre-tool-use.ts"',
                timeout: 5,
              },
            ],
          },
        ],
      },
    };
    writeFileSync(join(dir, '.claude/settings.json'), JSON.stringify(legacySettings, null, 2));

    const first = patchSettings(dir, false);
    assert.ok(first.added.some((s) => s.includes('UserPromptSubmit:user-prompt-submit')));
    assert.ok(first.added.some((s) => s.includes('PreToolUse:pre-tool-use')));
    assert.ok(first.added.some((s) => s.includes('PreToolUse:plan-gate')));
    assert.ok(first.added.some((s) => s.includes('PreToolUse:workflow-guard')));
    assert.ok(first.added.includes('advisorModel:claude-opus-5-5'));
    assert.ok(first.added.some((s) => s.startsWith('ultracode:false')));

    const upgraded = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
    assert.equal(upgraded.advisorModel, 'claude-opus-5-5');
    assert.equal(upgraded.ultracode, false);
    const upgradedWorkflowBlock = upgraded.hooks.PreToolUse.find((b: any) => b.matcher === 'Workflow');
    assert.ok(upgradedWorkflowBlock, 'patchSettings must add PreToolUse Workflow matcher');
    assert.equal(
      upgradedWorkflowBlock.hooks[0].command,
      'node "$CLAUDE_PROJECT_DIR/.claude/hooks/svs-run.mjs" workflow-guard'
    );
    const upgradedUps = upgraded.hooks.UserPromptSubmit[0].hooks;
    assert.equal(
      upgradedUps[0].command,
      'node "$CLAUDE_PROJECT_DIR/.claude/hooks/svs-run.mjs" user-prompt-submit'
    );
    assert.equal(upgradedUps[0].timeout, 25);
    // Custom user hook preserved untouched
    assert.equal(upgradedUps[1].command, 'node ./scripts/my-custom-hook.mjs');
    assert.equal(upgradedUps[1].timeout, 8);
    assert.equal(upgraded.hooks.PreToolUse[0].hooks[0].timeout, 15);

    // Second run is 100% idempotent (zero hook re-adds/upgrades)
    const second = patchSettings(dir, false);
    assert.equal(
      second.added.filter((s) => s.includes(':')).length,
      0,
      `Expected idempotent patchSettings, got: ${second.added.join(', ')}`
    );

    // Explicit user advisorModel override is preserved untouched
    const customSettings = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
    customSettings.advisorModel = 'fable';
    writeFileSync(join(dir, '.claude/settings.json'), JSON.stringify(customSettings, null, 2));
    const third = patchSettings(dir, false);
    assert.ok(!third.added.some((s) => s.startsWith('advisorModel')));
    assert.equal(JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8')).advisorModel, 'fable');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await testAsync('workflow-guard hybrid mode blocks Q&A/docs/simple, allows complex/post-plan/ultracode with strict caps', async () => {
  const {
    classifyWorkflowEligibility,
    promptExplicitlyRequestsWorkflow,
    inspectWorkflowScript,
  } = await import('../stacks/_shared/hooks/workflow-guard.js');

  // Prompt classifier (EN + PT + negations + complex coding + plan approval + GitHub workflow non-match)
  assert.equal(
    classifyWorkflowEligibility('Faça um passo a passo de como migrar a conta para business na Apple, já tenho o DUNS'),
    'blocked_simple'
  );
  assert.equal(classifyWorkflowEligibility('Ok, já criei dentro do servidor.'), 'blocked_simple');
  assert.equal(classifyWorkflowEligibility('Atualize o plano em docs/plans/push.md'), 'blocked_simple');
  assert.equal(classifyWorkflowEligibility('Fix the GitHub Actions workflow in .github/workflows/ci.yml'), 'blocked_simple');
  assert.equal(classifyWorkflowEligibility('Precisa de um ultracode para isso? Serio que n sabe como funciona'), 'negated');
  assert.equal(classifyWorkflowEligibility('Faça sem ultracode e sem workflow'), 'negated');
  assert.equal(
    classifyWorkflowEligibility('Implemente o sistema de push nativo no backend, app iOS e testes completos'),
    'eligible_complex'
  );
  assert.equal(classifyWorkflowEligibility('Aprovado, pode implementar o plano'), 'eligible_complex');
  assert.equal(classifyWorkflowEligibility('rode um ultracode para auditar todos os 40 módulos'), 'opt_in');
  assert.equal(promptExplicitlyRequestsWorkflow('/effort ultracode'), true);
  assert.equal(promptExplicitlyRequestsWorkflow('Please run a multi-agent workflow across services'), true);

  // Script inspector: multiline templates, comments, missing model, phase count, doc/guide-only detection
  const runawayDocScript = `
    ui.phase('Write');
    // agent('commented out')
    const res = await agent(\`Edit ONLY docs/plans/native-app-push.md (phase 1, phase 2, phase 3)\`, {
      name: 'write',
      tools: ['Read', 'Edit'],
    });
    ui.phase('Adversarial Verify');
    await agent('Verify docs/plans/native-app-push.md', { model: 'claude-sonnet-5-5', effort: 'low' });
    ui.phase('Fix');
    await agent('Fix docs/plans/native-app-push.md');
  `;
  const inspectedBad = inspectWorkflowScript(runawayDocScript);
  assert.equal(inspectedBad.agentCount, 3);
  assert.equal(inspectedBad.agentCallsMissingModel, 2);
  assert.equal(inspectedBad.phaseCount, 3);
  assert.equal(inspectedBad.isDocOrGuideOnly, true);

  const cleanCodeScript = `
    ui.phase('Research');
    await agent(\`Inspect src/api/push.ts and src/ios/PushManager.swift — do not call phase() in prose\`, {
      model: 'claude-sonnet-5-5',
      effort: 'low',
    });
    ui.phase('Implement');
    const model = 'claude-sonnet-5-5';
    await agent('Update src/api/push.ts and test/push.test.ts', { model, effort: 'medium' });
  `;
  const inspectedGood = inspectWorkflowScript(cleanCodeScript);
  assert.equal(inspectedGood.agentCount, 2);
  assert.equal(inspectedGood.agentCallsMissingModel, 0);
  assert.equal(inspectedGood.phaseCount, 2);
  assert.equal(inspectedGood.isDocOrGuideOnly, false);

  const guideOnlyCleanScript = `
    ui.phase('Write');
    await agent('Write apple-org-migration-guide passo a passo in docs/apple.md', {
      model: 'claude-sonnet-5-5',
      effort: 'medium',
    });
  `;
  assert.equal(inspectWorkflowScript(guideOnlyCleanScript).isDocOrGuideOnly, true);

  // End-to-end hook flow via svs-run.mjs
  const dir = mkdtempSync(join(tmpdir(), 'svs-wf-guard-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'wf-guard-test' }));
    mkdirSync(join(dir, '.cursor/skills/ui-ux-pro-max'), { recursive: true });
    writeFileSync(join(dir, '.cursor/skills/ui-ux-pro-max/SKILL.md'), '---\nname: ui-ux-pro-max\ndescription: stub\nversion: 1.0.0\n---\n');
    await setupProject(
      dir,
      { stack: 'nodejs', framework: 'hono', database: 'sqlite', frontend: 'none', deploy: 'docker' },
      { force: true, noClaude: true }
    );

    const runHook = (hook: string, payload: Record<string, unknown>) =>
      JSON.parse(
        execFileSync(process.execPath, [join(dir, '.claude/hooks/svs-run.mjs'), hook], {
          cwd: dir,
          env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
          input: JSON.stringify(payload),
          encoding: 'utf8',
          timeout: 30000,
        }).trim()
      );

    // 1. Q&A / guide prompt -> Workflow DENIED
    runHook('user-prompt-submit', {
      session_id: 'wf-sess-1',
      cwd: dir,
      prompt: 'Faça um passo a passo de como migrar a conta para business na Apple, já tenho o DUNS',
    });
    const qaDenied = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: { script: cleanCodeScript },
    });
    assert.equal(qaDenied.continue, true);
    assert.equal(qaDenied.hookSpecificOutput?.permissionDecision, 'deny');
    assert.ok(qaDenied.hookSpecificOutput?.permissionDecisionReason.includes('simple/Q&A/routine'));

    // 2. Large multi-module coding task -> clean ≤2-phase Sonnet 5.5 Workflow ALLOWED automatically!
    runHook('user-prompt-submit', {
      session_id: 'wf-sess-1',
      cwd: dir,
      prompt: 'Implemente o sistema de push nativo no backend, frontend e testes integrados',
    });
    // Still blocks doc/guide-only script on complex prompt
    const docDenied = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: { script: guideOnlyCleanScript },
    });
    assert.equal(docDenied.hookSpecificOutput?.permissionDecision, 'deny');
    assert.ok(docDenied.hookSpecificOutput?.permissionDecisionReason.includes('doc/markdown/guide-only'));

    // Still blocks missing model: and >2 phases
    const missingModel = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: { script: `ui.phase('Run'); await agent('edit src/app.ts', { name: 'w' });` },
    });
    assert.equal(missingModel.hookSpecificOutput?.permissionDecision, 'deny');
    assert.ok(missingModel.hookSpecificOutput?.permissionDecisionReason.includes('omit `model:`'));

    const tooManyPhases = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: {
        script: `
          ui.phase('P1'); await agent('edit src/a.ts', { model: 'claude-sonnet-5-5' });
          ui.phase('P2'); await agent('edit src/b.ts', { model: 'claude-sonnet-5-5' });
          ui.phase('P3'); await agent('edit src/c.ts', { model: 'claude-sonnet-5-5' });
        `,
      },
    });
    assert.equal(tooManyPhases.hookSpecificOutput?.permissionDecision, 'deny');
    assert.ok(tooManyPhases.hookSpecificOutput?.permissionDecisionReason.includes('3 phases'));

    // Clean 2-phase Sonnet 5.5 code Workflow -> ALLOWED automatically
    const allowedComplex = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: { script: cleanCodeScript },
    });
    assert.equal(allowedComplex.continue, true);
    assert.equal(allowedComplex.hookSpecificOutput, undefined);

    // Chained 2nd Workflow in the same turn -> DENIED
    const chained = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: { script: cleanCodeScript },
    });
    assert.equal(chained.hookSpecificOutput?.permissionDecision, 'deny');
    assert.ok(chained.hookSpecificOutput?.permissionDecisionReason.includes('chained Workflow'));

    // 3. Plan approval turn -> ALLOWED automatically
    runHook('user-prompt-submit', {
      session_id: 'wf-sess-1',
      cwd: dir,
      prompt: 'Aprovado, pode implementar o plano',
    });
    const allowedPlan = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: { script: cleanCodeScript },
    });
    assert.equal(allowedPlan.hookSpecificOutput, undefined);

    // 4. Local settings.local.json `ultracode: true` allows coding Workflow on short prompt,
    //    but explicit user negation ("sem ultracode") STILL blocks!
    writeFileSync(join(dir, '.claude/settings.local.json'), JSON.stringify({ ultracode: true }));
    runHook('user-prompt-submit', {
      session_id: 'wf-sess-1',
      cwd: dir,
      prompt: 'Corrija o handler em src/api/push.ts',
    });
    const allowedLocalOverride = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: { script: cleanCodeScript },
    });
    assert.equal(allowedLocalOverride.hookSpecificOutput, undefined);

    runHook('user-prompt-submit', {
      session_id: 'wf-sess-1',
      cwd: dir,
      prompt: 'Corrija src/api/push.ts sem ultracode',
    });
    const negatedOverride = runHook('workflow-guard', {
      session_id: 'wf-sess-1',
      cwd: dir,
      tool_name: 'Workflow',
      tool_input: { script: cleanCodeScript },
    });
    assert.equal(negatedOverride.hookSpecificOutput?.permissionDecision, 'deny');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test('v3.16.0 Rust Native detection, multi-target setup, and check-rust-security static gate', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'svs-rust-e2e-'));
  try {
    mkdirSync(join(dir, 'crates/agent-proto/src'), { recursive: true });
    mkdirSync(join(dir, 'crates/agent-store/src'), { recursive: true });
    mkdirSync(join(dir, 'xtask/src'), { recursive: true });
    writeFileSync(
      join(dir, 'Cargo.toml'),
      '[workspace]\nresolver = "2"\nmembers = ["crates/*", "xtask"]\n',
    );
    writeFileSync(join(dir, 'deny.toml'), '[advisories]\nversion = 2\n');
    writeFileSync(
      join(dir, 'crates/agent-proto/Cargo.toml'),
      '[package]\nname = "agent-proto"\nversion = "0.1.0"\nedition = "2024"\n',
    );
    writeFileSync(
      join(dir, 'crates/agent-proto/src/lib.rs'),
      '#![forbid(unsafe_code)]\npub fn ping() -> &\'static str { "ok" }\n',
    );
    writeFileSync(
      join(dir, 'xtask/Cargo.toml'),
      '[package]\nname = "xtask"\nversion = "0.1.0"\nedition = "2024"\n',
    );

    // 1. Auto-detection picks rust + workspace-daemon
    const detected = detectProject(dir);
    assert.equal(detected.stacks[0]?.id, 'rust');
    assert.equal(detectRustFramework(dir), 'workspace-daemon');

    // 2. Full setup installs skills, memory, scripts, workflows, and AGENTS/.agents across targets
    const ok = await setupProject(
      dir,
      {
        name: 'rust-agent-demo',
        stack: 'rust',
        framework: 'workspace-daemon',
        database: 'sqlite',
        frontend: 'none',
        deploy: 'github',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true },
    );
    assert.equal(ok, true);

    assert.equal(existsSync(join(dir, '.claude/memories/rust-native.md')), true);
    assert.equal(existsSync(join(dir, '.claude/skills/rust-workspace/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.claude/skills/rust-code-organization/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.claude/skills/rust-systems-infra/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.claude/skills/rust-ui-tui-tauri/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.claude/skills/rust-security/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.agents/skills/rust-code-organization/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.agents/skills/rust-persistence/SKILL.md')), true);
    assert.equal(existsSync(join(dir, '.grok/skills/rust-async-axum/SKILL.md')), true);
    assert.equal(existsSync(join(dir, 'scripts/rust-dev.mjs')), true);
    assert.equal(existsSync(join(dir, 'scripts/check-rust-security.mjs')), true);
    assert.equal(existsSync(join(dir, '.github/workflows/ci.yml')), true);
    assert.equal(existsSync(join(dir, '.github/workflows/security.yml')), true);
    assert.equal(existsSync(join(dir, 'CLAUDE.md')), true);
    assert.equal(existsSync(join(dir, 'AGENTS.md')), true);

    const settings = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8')) as {
      context?: { memory_files?: string[] };
    };
    assert.ok(settings.context?.memory_files?.includes('.claude/memories/rust-native.md'));
    assert.ok(!settings.context?.memory_files?.includes('.claude/memories/project-design-system.md'));

    // 3. Clean workspace passes check-rust-security.mjs
    const okOut = execFileSync('node', [join(dir, 'scripts/check-rust-security.mjs'), dir], {
      encoding: 'utf8',
    });
    assert.ok(okOut.includes('check-rust-security: OK'), okOut);

    // 4. Unsafe TLS + format! SQL + old hickory-proto + unsafe Tauri CSP fails check-rust-security.mjs & svs doctor
    writeFileSync(
      join(dir, 'crates/agent-store/src/lib.rs'),
      'pub fn bad(conn: &Conn, id: &str) {\n  let _ = client.danger_accept_invalid_certs(true);\n  let _ = conn.execute(&format!("DELETE FROM t WHERE id = {}", id));\n}\n',
    );
    writeFileSync(
      join(dir, 'crates/agent-store/Cargo.toml'),
      '[package]\nname = "agent-store"\nversion = "0.1.0"\n[dependencies]\nhickory-proto = "0.25.0"\n',
    );
    mkdirSync(join(dir, 'src-tauri'), { recursive: true });
    writeFileSync(
      join(dir, 'src-tauri/tauri.conf.json'),
      JSON.stringify({ app: { security: { csp: "default-src 'self' 'unsafe-eval'" } } }),
    );
    writeFileSync(
      join(dir, 'Cargo.lock'),
      '[[package]]\nname = "rustls"\nversion = "0.23.10"\n\n[[package]]\nname = "hickory-proto"\nversion = "0.25.0"\n',
    );
    let failedSecurity = false;
    try {
      execFileSync('node', [join(dir, 'scripts/check-rust-security.mjs'), dir], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err: unknown) {
      failedSecurity = true;
      const stderr = (err as { stderr?: string }).stderr ?? '';
      assert.ok(stderr.includes('CWE-295'), stderr);
      assert.ok(stderr.includes('CWE-89'), stderr);
      assert.ok(stderr.includes('hickory-proto'), stderr);
      assert.ok(stderr.includes('rustls'), stderr);
      assert.ok(stderr.includes('unsafe-eval'), stderr);
    }
    assert.equal(failedSecurity, true, 'check-rust-security.mjs must fail on unsafe Rust code');

    // 5. svs doctor catches outdated Cargo.lock security floors
    const docReport = runDoctor(dir);
    const cveCheck = docReport.checks.find((c) => c.id === 'security.cve-watchlist');
    assert.equal(cveCheck?.severity, 'fail');
    assert.ok(cveCheck?.message.includes('hickory-proto'), cveCheck?.message);
    assert.ok(cveCheck?.message.includes('rustls'), cveCheck?.message);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test('v3.18.0: Rust Tauri v2 (src-tauri/) detection, multi-target React parity, capability/SQLi checks & Ratatui non-web isolation', async () => {
  const tauriDir = mkdtempSync(join(tmpdir(), 'svs-rust-tauri-'));
  const tuiDir = mkdtempSync(join(tmpdir(), 'svs-rust-ratatui-'));
  try {
    // A. Realistic create-tauri-app React-TS layout (package.json + tsconfig.json at root + src-tauri/Cargo.toml, NO root Cargo.toml)
    mkdirSync(join(tauriDir, 'src-tauri/src'), { recursive: true });
    mkdirSync(join(tauriDir, 'src-tauri/capabilities'), { recursive: true });
    writeFileSync(
      join(tauriDir, 'package.json'),
      JSON.stringify({ name: 'tauri-app', dependencies: { react: '^19.3.1' }, devDependencies: { typescript: '^5.8.0' } }),
    );
    writeFileSync(join(tauriDir, 'tsconfig.json'), '{}\n');
    writeFileSync(
      join(tauriDir, 'src-tauri/Cargo.toml'),
      '[package]\nname = "tauri-app"\nversion = "0.1.0"\nedition = "2024"\n[dependencies]\ntauri = "2.5"\n',
    );
    writeFileSync(
      join(tauriDir, 'src-tauri/tauri.conf.json'),
      JSON.stringify({ app: { security: { csp: "default-src 'self'" } } }),
    );

    const detected = detectProject(tauriDir);
    assert.equal(detected.stacks[0]?.id, 'rust', 'src-tauri/Cargo.toml must beat package.json+tsconfig.json nodejs tie');
    assert.equal(detectFrontend(tauriDir, 'rust'), 'tauri-v2');

    // Pre-create uipro-cli marker so offline CI does not invoke npx uipro-cli
    mkdirSync(join(tauriDir, '.cursor/skills/ui-ux-pro-max'), { recursive: true });
    writeFileSync(join(tauriDir, '.cursor/skills/ui-ux-pro-max/SKILL.md'), '---\nname: ui-ux-pro-max\n---\n');

    // Also verify tauri-v2 gets React skills on ALL targets even when frontendSkillsDir is omitted
    const okTauri = await setupProject(
      tauriDir,
      {
        name: 'tauri-app',
        stack: 'rust',
        framework: 'workspace-daemon',
        database: 'sqlite',
        frontend: 'tauri-v2',
        deploy: 'github',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true },
    );
    assert.equal(okTauri, true);
    // Multi-target parity: tauri-v2 gets React skills in Claude, .agents (Codex/Cursor), and Grok
    assert.equal(existsSync(join(tauriDir, '.claude/skills/react-patterns/SKILL.md')), true);
    assert.equal(existsSync(join(tauriDir, '.agents/skills/react-patterns/SKILL.md')), true);
    assert.equal(existsSync(join(tauriDir, '.grok/skills/react-patterns/SKILL.md')), true);
    assert.equal(existsSync(join(tauriDir, '.grok/skills/frontend-design-craft/SKILL.md')), true);

    // Wildcard capability + formatted SQL variable + nested src-tauri/Cargo.lock floor violation
    writeFileSync(
      join(tauriDir, 'src-tauri/capabilities/default.json'),
      JSON.stringify({ permissions: ['fs:allow-all', { identifier: 'shell:allow-execute', allow: [{ name: '*' }] }] }),
    );
    writeFileSync(
      join(tauriDir, 'src-tauri/src/lib.rs'),
      'pub fn q(conn: &Conn, id: &str) {\n  let sql = format!("SELECT * FROM users WHERE id = {}", id);\n  let _ = conn.execute(&sql, []);\n}\n',
    );
    writeFileSync(
      join(tauriDir, 'src-tauri/Cargo.lock'),
      '[[package]]\nname = "ring"\nversion = "0.17.8"\n',
    );

    let secFailed = false;
    try {
      execFileSync('node', [join(tauriDir, 'scripts/check-rust-security.mjs'), tauriDir], {
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err: unknown) {
      secFailed = true;
      const stderr = (err as { stderr?: string }).stderr ?? '';
      assert.ok(stderr.includes('fs:allow-all'), stderr);
      assert.ok(stderr.includes('CWE-89'), stderr);
      assert.ok(stderr.includes('ring'), stderr);
    }
    assert.equal(secFailed, true, 'check-rust-security.mjs must fail on src-tauri/ violations');

    const tauriDoctor = runDoctor(tauriDir);
    const tauriCve = tauriDoctor.checks.find((c) => c.id === 'security.cve-watchlist');
    assert.equal(tauriCve?.severity, 'fail');
    assert.ok(tauriCve?.message.includes('ring'), tauriCve?.message);

    // B. Ratatui TUI must NOT be treated as a web UI (no design-system, no frontend-design-craft, no Preline)
    writeFileSync(
      join(tuiDir, 'Cargo.toml'),
      '[package]\nname = "term-app"\nversion = "0.1.0"\nedition = "2024"\n[dependencies]\nratatui = "0.30"\n',
    );
    assert.equal(detectRustFramework(tuiDir), 'cli-tui');
    assert.equal(detectFrontend(tuiDir, 'rust'), 'ratatui');

    const okTui = await setupProject(
      tuiDir,
      {
        name: 'term-app',
        stack: 'rust',
        framework: 'cli-tui',
        database: 'sqlite',
        frontend: 'ratatui',
        deploy: 'github',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true },
    );
    assert.equal(okTui, true);
    assert.equal(existsSync(join(tuiDir, '.claude/skills/design-system/SKILL.md')), false);
    assert.equal(existsSync(join(tuiDir, '.claude/skills/frontend-design-craft/SKILL.md')), false);
    assert.equal(existsSync(join(tuiDir, '.grok/skills/frontend-design-craft/SKILL.md')), false);
    assert.equal(existsSync(join(tuiDir, '.grok/skills/playwright-automation/SKILL.md')), false);
    const tuiSettings = JSON.parse(readFileSync(join(tuiDir, '.claude/settings.json'), 'utf8')) as {
      context?: { memory_files?: string[] };
    };
    assert.ok(!tuiSettings.context?.memory_files?.includes('.claude/memories/project-design-system.md'));

    // C. check-rust-security.mjs zero-false-positive regression suite:
    //    (1) Cargo.lock authoritative over compatible Cargo.toml pin (ring 0.17.8 -> locked 0.17.14)
    //    (2) Function-local formatted SQL var does not taint another function's parameterized query
    //    (3) Constant Command::new("sh") statement followed by unrelated format! line
    mkdirSync(join(tuiDir, 'src'), { recursive: true });
    writeFileSync(join(tuiDir, 'deny.toml'), '[advisories]\nversion = 2\n');
    writeFileSync(
      join(tuiDir, 'Cargo.toml'),
      '[package]\nname = "term-app"\nversion = "0.1.0"\nedition = "2024"\n[dependencies]\nring = "0.17.8"\n',
    );
    writeFileSync(
      join(tuiDir, 'Cargo.lock'),
      '[[package]]\nname = "ring"\nversion = "0.17.14"\n',
    );
    writeFileSync(
      join(tuiDir, 'src/lib.rs'),
      [
        'pub fn log_only(name: &str) -> String {',
        '  let sql = format!("SELECT label={}", name);',
        '  sql',
        '}',
        'pub fn safe_query(conn: &Conn, id: &str) {',
        '  let sql = "SELECT * FROM items WHERE id = ?1";',
        '  let _ = conn.execute(sql, [id]);',
        '}',
        'pub fn safe_cmd(status: i32) -> String {',
        '  let _ = std::process::Command::new("sh").args(["-c", "echo ok"]).status();',
        '  let msg = format!("exit={}", status);',
        '  msg',
        '}',
      ].join('\n') + '\n',
    );
    const cleanOut = execFileSync('node', [join(tuiDir, 'scripts/check-rust-security.mjs'), tuiDir, '--strict'], {
      encoding: 'utf8',
    });
    assert.ok(cleanOut.includes('check-rust-security: OK'), cleanOut);

    // D. v3.19.0: Rust quality-gates.json + active-project.json#commands + Tauri v2 framework/Vue parity + rust-dev.mjs init idempotency
    const rustQgPath = join(tuiDir, '.claude/config/quality-gates.json');
    assert.equal(existsSync(rustQgPath), true, 'Rust setup must install .claude/config/quality-gates.json');
    const rustQg = JSON.parse(readFileSync(rustQgPath, 'utf8')) as { runAll?: string };
    assert.equal(rustQg.runAll, 'node scripts/rust-dev.mjs gate');
    const tuiActive = JSON.parse(readFileSync(join(tuiDir, '.claude/config/active-project.json'), 'utf8')) as {
      qualityGates?: string;
      commands?: Record<string, string>;
    };
    assert.equal(tuiActive.qualityGates, '.claude/config/quality-gates.json');
    assert.equal(tuiActive.commands?.test, 'node scripts/rust-dev.mjs test');

    // Pure Tauri v2 + Vue frontend detection & 5-target skill parity
    const tauriVueDir = mkdtempSync(join(tmpdir(), 'svs-rust-tauri-vue-'));
    try {
      mkdirSync(join(tauriVueDir, 'src-tauri'), { recursive: true });
      writeFileSync(
        join(tauriVueDir, 'package.json'),
        JSON.stringify({ name: 'desk-vue', dependencies: { vue: '^3.5.0' } }),
      );
      writeFileSync(
        join(tauriVueDir, 'src-tauri/Cargo.toml'),
        '[package]\nname = "desk-vue"\nversion = "0.1.0"\nedition = "2024"\n[dependencies]\ntauri = "2"\nclap = "4"\n',
      );
      writeFileSync(join(tauriVueDir, 'src-tauri/tauri.conf.json'), '{"productName":"desk-vue"}');
      assert.equal(detectRustFramework(tauriVueDir), 'tauri-v2');
      assert.equal(detectFrontend(tauriVueDir, 'rust'), 'tauri-v2');
      assert.equal(detectTauriWebSkillsDir(tauriVueDir), 'vue');

      const okTauriVue = await setupProject(
        tauriVueDir,
        {
          name: 'desk-vue',
          stack: 'rust',
          framework: 'tauri-v2',
          database: 'sqlite',
          frontend: 'tauri-v2',
          deploy: 'github',
          mcps: [],
          cursorRules: false,
        },
        { force: true, noClaude: true },
      );
      assert.equal(okTauriVue, true);
      assert.equal(existsSync(join(tauriVueDir, '.claude/skills/vue-nuxt-standards/SKILL.md')), true);
      assert.equal(existsSync(join(tauriVueDir, '.grok/skills/vue-nuxt-standards/SKILL.md')), true);
      assert.equal(existsSync(join(tauriVueDir, '.kimi-code/skills/vue-nuxt-standards/SKILL.md')), true);
      assert.equal(existsSync(join(tauriVueDir, '.claude/skills/react-standards/SKILL.md')), false);

      // rust-dev.mjs init idempotency on root
      const init1 = execFileSync('node', [join(tauriVueDir, 'scripts/rust-dev.mjs'), 'init'], {
        cwd: tauriVueDir,
        encoding: 'utf8',
      });
      assert.ok(init1.includes('clippy.toml'), init1);
      const init2 = execFileSync('node', [join(tauriVueDir, 'scripts/rust-dev.mjs'), 'init'], {
        cwd: tauriVueDir,
        encoding: 'utf8',
      });
      assert.ok(!init2.includes('created'), `second init must not recreate files: ${init2}`);
    } finally {
      rmSync(tauriVueDir, { recursive: true, force: true });
    }
  } finally {
    rmSync(tauriDir, { recursive: true, force: true });
    rmSync(tuiDir, { recursive: true, force: true });
  }
});

await testAsync('mobile-exploratory-qa ships on react-native + migrates onto android/ios without leaking to nodejs', async () => {
  const rnDir = mkdtempSync(join(tmpdir(), 'svs-rn-expl-qa-'));
  const nodeDir = mkdtempSync(join(tmpdir(), 'svs-node-no-expl-qa-'));
  try {
    writeFileSync(join(rnDir, 'app.json'), JSON.stringify({ expo: { name: 'Demo', slug: 'demo' } }));
    const okRn = await setupProject(
      rnDir,
      {
        name: 'DemoRN',
        stack: 'react-native',
        framework: 'expo-tabs',
        database: 'none',
        frontend: 'native',
        deploy: 'github',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true }
    );
    assert.equal(okRn, true);
    for (const rel of [
      '.claude/skills/mobile-exploratory-qa/SKILL.md',
      '.agents/skills/mobile-exploratory-qa/SKILL.md',
      '.grok/skills/mobile-exploratory-qa/SKILL.md',
      '.kimi-code/skills/mobile-exploratory-qa/SKILL.md',
    ]) {
      assert.equal(existsSync(join(rnDir, rel)), true, `missing ${rel}`);
    }

    // Remove skill & verify migrate --apply restores it on react-native
    rmSync(join(rnDir, '.claude/skills/mobile-exploratory-qa'), { recursive: true, force: true });
    await runMigrate(rnDir, { apply: true, noLaunch: true });
    assert.equal(existsSync(join(rnDir, '.claude/skills/mobile-exploratory-qa/SKILL.md')), true);

    // Non-mobile nodejs must NOT receive mobile-exploratory-qa
    writeFileSync(join(nodeDir, 'package.json'), JSON.stringify({ name: 'web-only', dependencies: { next: '16.0.0' } }));
    const okNode = await setupProject(
      nodeDir,
      {
        name: 'WebOnly',
        stack: 'nodejs',
        framework: 'nextjs',
        database: 'none',
        frontend: 'react',
        deploy: 'github',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true }
    );
    assert.equal(okNode, true);
    assert.equal(existsSync(join(nodeDir, '.claude/skills/mobile-exploratory-qa/SKILL.md')), false);
    assert.equal(existsSync(join(nodeDir, '.agents/skills/mobile-exploratory-qa/SKILL.md')), false);
    assert.ok(!resolveProjectCuratedSkills(nodeDir).includes('mobile-exploratory-qa'));
  } finally {
    rmSync(rnDir, { recursive: true, force: true });
    rmSync(nodeDir, { recursive: true, force: true });
  }
});

await test('v3.25.0 shared Apple/mobile & stack-scoped Wave 2 skills install without leakage', async () => {
  const iosDir = mkdtempSync(join(tmpdir(), 'svs-ios-w2-'));
  const androidDir = mkdtempSync(join(tmpdir(), 'svs-and-w2-'));
  const macDir = mkdtempSync(join(tmpdir(), 'svs-mac-w2-'));
  try {
    // iOS gets shared Apple + cross-mobile skills, NOT macos-gui-qa or android skills
    const okIos = await setupProject(
      iosDir,
      {
        name: 'DemoIOS',
        stack: 'ios',
        framework: 'swiftui-uikit',
        database: 'swiftdata',
        frontend: 'none',
        deploy: 'testflight',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true }
    );
    assert.equal(okIos, true);
    for (const s of ['swift-concurrency', 'apple-profiling', 'app-store-connect-cli', 'mobile-device-loop']) {
      assert.equal(existsSync(join(iosDir, `.claude/skills/${s}/SKILL.md`)), true, `ios missing .claude ${s}`);
      assert.equal(existsSync(join(iosDir, `.agents/skills/${s}/SKILL.md`)), true, `ios missing .agents ${s}`);
      assert.equal(existsSync(join(iosDir, `.grok/skills/${s}/SKILL.md`)), true, `ios missing .grok ${s}`);
      assert.equal(existsSync(join(iosDir, `.kimi-code/skills/${s}/SKILL.md`)), true, `ios missing .kimi ${s}`);
    }
    assert.equal(existsSync(join(iosDir, '.claude/skills/macos-gui-qa/SKILL.md')), false, 'ios must not get macos-gui-qa');
    assert.equal(existsSync(join(iosDir, '.claude/skills/android-performance/SKILL.md')), false, 'ios must not get android-performance');

    // Delete swift-concurrency & mobile-device-loop and confirm migrate --apply restores both
    rmSync(join(iosDir, '.claude/skills/swift-concurrency'), { recursive: true, force: true });
    rmSync(join(iosDir, '.claude/skills/mobile-device-loop'), { recursive: true, force: true });
    await runMigrate(iosDir, { apply: true, noLaunch: true });
    assert.equal(existsSync(join(iosDir, '.claude/skills/swift-concurrency/SKILL.md')), true);
    assert.equal(existsSync(join(iosDir, '.claude/skills/mobile-device-loop/SKILL.md')), true);

    // Android gets android-performance, kotlin-coroutines-flow, mobile-device-loop, NOT swift-concurrency
    const okAnd = await setupProject(
      androidDir,
      {
        name: 'DemoAndroid',
        stack: 'android',
        framework: 'compose-m3',
        database: 'room',
        frontend: 'none',
        deploy: 'play-internal',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true }
    );
    assert.equal(okAnd, true);
    for (const s of ['android-performance', 'kotlin-coroutines-flow', 'mobile-device-loop']) {
      assert.equal(existsSync(join(androidDir, `.claude/skills/${s}/SKILL.md`)), true, `android missing ${s}`);
      assert.equal(existsSync(join(androidDir, `.agents/skills/${s}/SKILL.md`)), true, `android missing .agents ${s}`);
    }
    assert.equal(existsSync(join(androidDir, '.claude/skills/swift-concurrency/SKILL.md')), false);

    // macOS gets macos-gui-qa + shared Apple skills, NOT mobile-device-loop
    const okMac = await setupProject(
      macDir,
      {
        name: 'DemoMac',
        stack: 'macos',
        framework: 'swiftui-appkit',
        database: 'swiftdata',
        frontend: 'none',
        deploy: 'dmg',
        mcps: [],
        cursorRules: false,
      },
      { force: true, noClaude: true }
    );
    assert.equal(okMac, true);
    for (const s of ['swift-concurrency', 'apple-profiling', 'app-store-connect-cli', 'macos-gui-qa']) {
      assert.equal(existsSync(join(macDir, `.claude/skills/${s}/SKILL.md`)), true, `macos missing ${s}`);
      assert.equal(existsSync(join(macDir, `.agents/skills/${s}/SKILL.md`)), true, `macos missing .agents ${s}`);
    }
    assert.equal(existsSync(join(macDir, '.claude/skills/mobile-device-loop/SKILL.md')), false);
  } finally {
    rmSync(iosDir, { recursive: true, force: true });
    rmSync(androidDir, { recursive: true, force: true });
    rmSync(macDir, { recursive: true, force: true });
  }
});

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nsetup-migrate: all passed');
