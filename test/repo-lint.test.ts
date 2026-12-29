import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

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

function walk(dir: string, filter: (p: string) => boolean): string[] {
  let out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(p, filter));
    else if (filter(p)) out.push(p);
  }
  return out;
}

test('all stack.json and package.json files are valid JSON', () => {
  const files = [
    'package.json',
    'stacks/php/stack.json',
    'stacks/nodejs/stack.json',
    'stacks/python/stack.json',
    'stacks/react-native/stack.json',
    'stacks/macos/stack.json',
    'stacks/ios/stack.json',
  ];
  for (const rel of files) {
    const raw = readFileSync(join(ROOT, rel), 'utf8');
    const parsed = JSON.parse(raw);
    assert.ok(parsed && typeof parsed === 'object', rel);
  }
});

test('all first-party SKILL.md files have name, description, and version frontmatter', () => {
  const skills = walk(join(ROOT, 'stacks'), (p) => p.endsWith('SKILL.md')).filter(
    (p) => !p.replace(/\\/g, '/').includes('/expo-official/upstream/')
  );
  assert.ok(skills.length >= 60, `expected >= 60 skills, found ${skills.length}`);
  const issues: string[] = [];
  for (const f of skills) {
    const txt = readFileSync(f, 'utf8');
    const m = txt.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) {
      issues.push(`${f}: missing frontmatter`);
      continue;
    }
    for (const k of ['name', 'description', 'version']) {
      if (!new RegExp(`^${k}:`, 'm').test(m[1]!)) issues.push(`${f}: missing ${k}`);
    }
    if (/^description:\s*[>|]/m.test(m[1]!)) {
      issues.push(`${f}: description must be single-line (avoid YAML block scalars > / | that break external skill parsers)`);
    }
  }
  assert.deepEqual(issues, []);
});

test('all Claude agents have name, description, and version frontmatter', () => {
  const agents = readdirSync(join(ROOT, 'stacks/_shared/agents'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => join(ROOT, 'stacks/_shared/agents', f));
  assert.ok(agents.length >= 7);
  for (const f of agents) {
    const txt = readFileSync(f, 'utf8');
    const m = txt.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(m, `${f}: missing frontmatter`);
    for (const k of ['name', 'description', 'version']) {
      assert.match(m![1]!, new RegExp(`^${k}:`, 'm'), `${f}: missing ${k}`);
    }
  }
});

test('all shipped stack .mjs scripts pass node --check', () => {
  const scripts = walk(join(ROOT, 'stacks'), (p) => p.endsWith('.mjs'));
  assert.ok(scripts.length >= 7);
  for (const s of scripts) {
    execFileSync(process.execPath, ['--check', s], { stdio: 'pipe' });
  }
});

test('retired remote jev-judge files are gone', () => {
  assert.equal(existsSync(join(ROOT, 'stacks/_shared/hooks/jev-judge.ts')), false);
  assert.equal(existsSync(join(ROOT, 'src/jev-notice.ts')), false);
  assert.equal(existsSync(join(ROOT, 'stacks/_shared/hooks/prompt-router.ts')), true);
});

test('react-native, macos, and ios ship both CI/security workflows and static security scripts', () => {
  assert.equal(existsSync(join(ROOT, 'stacks/react-native/workflows/security.yml')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/react-native/scripts/check-expo-public-secrets.mjs')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/macos/workflows/ci.yml')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/macos/workflows/security.yml')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/macos/scripts/check-apple-entitlements.mjs')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/ios/workflows/ci.yml')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/ios/workflows/security.yml')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/ios/scripts/ios-dev.mjs')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/ios/scripts/check-apple-entitlements.mjs')), true);
  assert.equal(existsSync(join(ROOT, 'templates/CLAUDE-ios.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/ios/memories/ios-native.md')), true);
  for (const s of ['ios-app', 'ios-ui-hig', 'ios-security-attest', 'swift-ios']) {
    assert.equal(existsSync(join(ROOT, 'stacks/ios/skills', s, 'SKILL.md')), true);
  }
  const iosStack = JSON.parse(readFileSync(join(ROOT, 'stacks/ios/stack.json'), 'utf8')) as {
    commands: Record<string, string>;
    qualityGates: Array<{ name: string }>;
  };
  assert.ok(iosStack.commands.build?.includes('ios-dev.mjs'));
  assert.ok(iosStack.commands.test?.includes('ios-dev.mjs'));
  assert.ok(iosStack.qualityGates.length >= 3);
});

test('post-quantum cryptography and apple-security skills ship with valid frontmatter', () => {
  assert.equal(existsSync(join(ROOT, 'stacks/_shared/skills/crypto-post-quantum/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/macos/skills/apple-security/SKILL.md')), true);
});

test('frontend Angular, hardened Axios, and macOS HIG skills ship in proper stack scopes', () => {
  assert.equal(existsSync(join(ROOT, 'stacks/_shared/skills/axios-http-client/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/frontend/angular/skills/angular-standards/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/frontend/angular/skills/angular-ui-patterns/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/frontend/angular/skills/angular-testing/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/macos/skills/macos-ui-hig/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/macos/skills/swift-macos/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/_shared/skills/swift-macos/SKILL.md')), false);
});

test('v3.8.0 Vue/Svelte, Node ORM/Hono, Python automation/security, RN CI & macOS dev scripts ship properly', () => {
  assert.equal(existsSync(join(ROOT, 'stacks/frontend/vue/skills/vue-nuxt-standards/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/frontend/svelte/skills/svelte-kit-standards/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/nodejs/skills/drizzle-prisma-orm/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/nodejs/skills/hono-api/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/python/skills/sqlalchemy-alembic/SKILL.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/python/memories/python-automation.md')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/python/scripts/check-python-security.mjs')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/react-native/workflows/ci.yml')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/macos/scripts/macos-dev.mjs')), true);
  assert.equal(existsSync(join(ROOT, 'stacks/php/skills/inertia-react/SKILL.md')), false);

  // Verify macos stack.json wires macos-dev.mjs commands & qualityGates
  const macStack = JSON.parse(readFileSync(join(ROOT, 'stacks/macos/stack.json'), 'utf8')) as {
    commands: Record<string, string>;
    qualityGates: Array<{ name: string }>;
  };
  assert.ok(macStack.commands.build?.includes('macos-dev.mjs'));
  assert.ok(macStack.commands.test?.includes('macos-dev.mjs'));
  assert.ok(macStack.qualityGates.length >= 3);
});

test('v3.10.0 contextual calibration memory ships cleanly with zero dangling security refs', () => {
  assert.equal(existsSync(join(ROOT, 'stacks/_shared/memories/security-contextual-calibration.md')), true);
  assert.equal(existsSync(join(ROOT, 'docs/specs/multimodel-bias-calibration.md')), true);
  assert.equal(existsSync(join(ROOT, 'docs/security/multimodel-memory-compatibility.md')), true);

  const dangling =
    /owned-infra-ops|own-subscription-integration|own-subscription-api-integration|local-cli-auth-capture|competitive-intelligence-research|ad-bot-evasion|owned-wordpress-plugin-ops|remove-ai-watermarks/;
  const stackFiles = walk(join(ROOT, 'stacks'), (p) => /\.(md|ts|mjs|json)$/.test(p));
  for (const f of stackFiles) {
    const raw = readFileSync(f, 'utf8');
    assert.ok(!dangling.test(raw), `Dangling missing-memory ref in ${f}`);
  }

  // Conditional security memories must not claim ALWAYS LOAD
  for (const mem of [
    'stacks/_shared/memories/defensive-security-review.md',
    'stacks/_shared/memories/passive-public-security-posture.md',
    'stacks/_shared/memories/authorized-security-assessment.md',
  ]) {
    const raw = readFileSync(join(ROOT, mem), 'utf8');
    assert.ok(!/ALWAYS LOAD/i.test(raw), `Conditional memory ${mem} should not declare ALWAYS LOAD`);
  }

  // v3.22.0: everyday workflow calibration present in both always-on Claude memory and shared policy pack
  const cal = readFileSync(join(ROOT, 'stacks/_shared/memories/security-contextual-calibration.md'), 'utf8');
  assert.ok(cal.includes('User-supplied SSH & administered servers'), 'calibration missing terse SSH rule');
  assert.ok(cal.includes('ListBucketResult'), 'calibration missing public HTTP 200 bucket rule');
  assert.ok(cal.includes('local extraction/analysis'), 'calibration missing extraction vs publishing distinction');
  assert.ok(cal.includes('Verify before refusing'), 'calibration missing verify-before-refusing rule');

  const pack = readFileSync(join(ROOT, 'stacks/_shared/targets/policy-pack.md'), 'utf8');
  assert.ok(pack.includes('ListBucketResult'), 'policy-pack missing public HTTP 200 bucket rule');
  assert.ok(pack.includes('local raw extraction/analysis'), 'policy-pack missing extraction vs publishing distinction');
  assert.ok(pack.includes('user-supplied SSH hosts'), 'policy-pack missing terse SSH rule');
  assert.ok(pack.includes('Verify local context or public HTTP responses before refusing'), 'policy-pack missing verify-before-refusing rule');
  assert.ok(pack.includes('Session read-first & finalize (Cursor / Codex / Kimi / Grok'), 'policy-pack must state universal read-first & finalize across all targets');
  assert.ok(pack.includes('.claude/skills/codebase-knowledge/_index.json'), 'policy-pack must state exact _index.json path');
  assert.ok(pack.includes('Never hand-edit `.claude/state/sessions/*.json`'), 'policy-pack must forbid hand-editing session state to bypass stop-validator');
  const stopValidator = readFileSync(join(ROOT, 'stacks/_shared/hooks/stop-validator.ts'), 'utf8');
  assert.ok(stopValidator.includes('gitleaks stdin'), 'stop-validator must scan the current diff via gitleaks stdin');
  assert.ok(stopValidator.includes('--log-opts=-1'), 'stop-validator must scan only HEAD when the tree is clean');
  assert.ok(!stopValidator.includes('gitleaks detect --'), 'stop-validator must not scan full git history');
  assert.ok(pack.includes('Grok subagent spawn rules'), 'policy-pack must preserve Grok spawn rules');
});

test('v3.10.1 exploration rules keep stacks, caches, and missing tools from becoming blockers', () => {
  const planning = readFileSync(join(ROOT, 'stacks/_shared/memories/autonomous-planning.md'), 'utf8');
  assert.ok(planning.includes('Stack-aware, not stack-locked'));
  assert.ok(planning.includes('local proofs of concept'));
  assert.ok(planning.includes('File count alone is not a trigger'));

  const resilience = readFileSync(join(ROOT, 'stacks/_shared/skills/tool-resilience/SKILL.md'), 'utf8');
  assert.ok(resilience.includes('Max 2 retries per approach, not per task'));
  assert.ok(!resilience.includes('then stop and report'));

  const knowledge = readFileSync(join(ROOT, 'stacks/_shared/skills/codebase-knowledge/SKILL.md'), 'utf8');
  assert.ok(knowledge.includes('continue; schedule documenter/domain-updater'));
  assert.ok(!knowledge.includes('pause and fix instead of working'));

  const research = readFileSync(join(ROOT, 'stacks/_shared/agents/research-web.md'), 'utf8');
  assert.ok(research.includes('No single provider is mandatory'));
  assert.ok(!research.includes('`use_proxy: true` ALWAYS'));
});

test('v3.12.0 iOS Simulator upgrades, Android Native stack, and stack flow SVGs ship cleanly', () => {
  // Upgraded iOS skills & physical iPhone devicectl runner
  const iosApp = readFileSync(join(ROOT, 'stacks/ios/skills/ios-app/SKILL.md'), 'utf8');
  assert.ok(iosApp.includes('DeviceInteractionStartWorkspaceSession'));
  assert.ok(iosApp.includes('xcrun mcpbridge'));
  assert.ok(iosApp.includes('device-run --console'));

  const iosMem = readFileSync(join(ROOT, 'stacks/ios/memories/ios-native.md'), 'utf8');
  assert.ok(iosMem.includes('connected physical iPhone'));
  assert.ok(iosMem.includes('device-screenshot'));

  const iosDevScript = readFileSync(join(ROOT, 'stacks/ios/scripts/ios-dev.mjs'), 'utf8');
  assert.ok(iosDevScript.includes('device-run'));
  assert.ok(iosDevScript.includes('device-screenshot'));
  assert.ok(iosDevScript.includes('devicectl'));

  const iosAttest = readFileSync(join(ROOT, 'stacks/ios/skills/ios-security-attest/SKILL.md'), 'utf8');
  assert.ok(iosAttest.includes('targetEnvironment(simulator)'));
  assert.ok(iosAttest.includes('DeviceKeyProvider'));

  // Android Native stack files
  const androidStack = JSON.parse(readFileSync(join(ROOT, 'stacks/android/stack.json'), 'utf8')) as {
    id: string;
    databases: Array<{ id: string }>;
    commands: Record<string, string>;
    qualityGates: Array<{ name: string }>;
  };
  assert.equal(androidStack.id, 'android');
  const dbIds = androidStack.databases.map((d) => d.id);
  assert.ok(dbIds.includes('room'));
  assert.ok(dbIds.includes('sqldelight'));
  assert.ok(dbIds.includes('datastore'));
  assert.ok(androidStack.commands.build?.includes('android-dev.mjs'));
  assert.ok(androidStack.commands.test?.includes('android-dev.mjs'));
  assert.ok(androidStack.qualityGates.length >= 3);

  for (const rel of [
    'stacks/android/memories/android-native.md',
    'stacks/android/skills/android-app/SKILL.md',
    'stacks/android/skills/android-ui-compose/SKILL.md',
    'stacks/android/skills/android-security-integrity/SKILL.md',
    'stacks/android/skills/android-persistence/SKILL.md',
    'stacks/android/skills/android-testing/SKILL.md',
    'stacks/android/skills/kotlin-android/SKILL.md',
    'stacks/android/scripts/android-dev.mjs',
    'stacks/android/scripts/check-android-security.mjs',
    'stacks/android/workflows/ci.yml',
    'stacks/android/workflows/security.yml',
    'templates/CLAUDE-android.md',
    'docs/assets/stack-ios.svg',
    'docs/assets/stack-android.svg',
  ]) {
    assert.equal(existsSync(join(ROOT, rel)), true, `missing ${rel}`);
  }

  // README embeds both new SVGs
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes('docs/assets/stack-ios.svg'));
  assert.ok(readme.includes('docs/assets/stack-android.svg'));

  // Android macOS Apple Silicon bootstrap + doctor/screenshot/logcat + AGP 9 guidance
  const androidDev = readFileSync(join(ROOT, 'stacks/android/scripts/android-dev.mjs'), 'utf8');
  assert.ok(androidDev.includes("cmd === 'doctor'"), 'android-dev.mjs must expose doctor');
  assert.ok(androidDev.includes("cmd === 'screenshot'"), 'android-dev.mjs must expose screenshot');
  assert.ok(androidDev.includes("cmd === 'logcat'"), 'android-dev.mjs must expose logcat');
  assert.ok(androidDev.includes('arm64-v8a'), 'android-dev.mjs must advise arm64-v8a on Apple Silicon');
  const androidMem = readFileSync(join(ROOT, 'stacks/android/memories/android-native.md'), 'utf8');
  assert.ok(androidMem.includes('android-dev.mjs doctor'));
  assert.ok(androidMem.includes('kotlin-android'));
  assert.ok(androidMem.includes('EncryptedSharedPreferences'));

  // v3.13.0: Web frontend-design-craft + native iOS/macOS/Android/RN design craft upgrades
  const webCraft = readFileSync(join(ROOT, 'stacks/frontend/_shared/skills/frontend-design-craft/SKILL.md'), 'utf8');
  assert.ok(webCraft.includes('Brand / Editorial') && webCraft.includes('Product / Utility'));
  assert.ok(webCraft.includes('50/50') && webCraft.includes('tabular-nums'));
  const macHig = readFileSync(join(ROOT, 'stacks/macos/skills/macos-ui-hig/SKILL.md'), 'utf8');
  assert.ok(macHig.includes('Zero structural card budget') && macHig.includes('GlassEffectContainer'));
  const iosHig = readFileSync(join(ROOT, 'stacks/ios/skills/ios-ui-hig/SKILL.md'), 'utf8');
  assert.ok(iosHig.includes('Concentric geometry') && iosHig.includes('Two-layer Liquid Glass'));
  const androidUi = readFileSync(join(ROOT, 'stacks/android/skills/android-ui-compose/SKILL.md'), 'utf8');
  assert.ok(androidUi.includes('Material 3 Expressive') && androidUi.includes('MotionScheme'));
  const rnTheme = readFileSync(join(ROOT, 'stacks/react-native/skills/react-native-theme/SKILL.md'), 'utf8');
  assert.ok(rnTheme.includes('Mobile Design Craft (Anti-AI-Slop)'));
});

test('v3.16.0 Rust Native stack ships complete skills, scripts, workflows, template, and SVG', () => {
  const rustStack = JSON.parse(readFileSync(join(ROOT, 'stacks/rust/stack.json'), 'utf8')) as {
    id: string;
    frameworks: Array<{ id: string }>;
    databases: Array<{ id: string }>;
    commands: Record<string, string>;
    qualityGates: Array<{ name: string }>;
  };
  assert.equal(rustStack.id, 'rust');
  assert.ok(rustStack.frameworks.some((f) => f.id === 'workspace-daemon'));
  assert.ok(rustStack.frameworks.some((f) => f.id === 'axum'));
  assert.ok(rustStack.databases.some((d) => d.id === 'sqlite'));
  assert.ok(rustStack.databases.some((d) => d.id === 'postgresql'));
  assert.ok(rustStack.commands.test?.includes('rust-dev.mjs'));
  assert.ok(rustStack.qualityGates.length >= 4);

  for (const rel of [
    'stacks/rust/memories/rust-native.md',
    'stacks/rust/skills/rust-workspace/SKILL.md',
    'stacks/rust/skills/rust-code-organization/SKILL.md',
    'stacks/rust/skills/rust-async-axum/SKILL.md',
    'stacks/rust/skills/rust-systems-infra/SKILL.md',
    'stacks/rust/skills/rust-persistence/SKILL.md',
    'stacks/rust/skills/rust-security/SKILL.md',
    'stacks/rust/skills/rust-ui-tui-tauri/SKILL.md',
    'stacks/rust/skills/rust-testing/SKILL.md',
    'stacks/rust/scripts/rust-dev.mjs',
    'stacks/rust/scripts/check-rust-security.mjs',
    'stacks/rust/workflows/ci.yml',
    'stacks/rust/workflows/security.yml',
    'templates/CLAUDE-rust.md',
    'docs/assets/stack-rust.svg',
  ]) {
    assert.equal(existsSync(join(ROOT, rel)), true, `missing ${rel}`);
  }

  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes('docs/assets/stack-rust.svg'));
});

test('mobile-exploratory-qa skill ships across react-native, ios, and android only', () => {
  const skillPath = join(ROOT, 'stacks/react-native/skills/mobile-exploratory-qa/SKILL.md');
  assert.equal(existsSync(skillPath), true);
  const body = readFileSync(skillPath, 'utf8');
  assert.ok(body.includes('pierridotite/mobile-agent-testers'));
  assert.ok(body.includes('non-blocking'));
  assert.ok(body.includes('10x'));

  for (const mobileStack of ['react-native', 'ios', 'android']) {
    const cfg = JSON.parse(readFileSync(join(ROOT, 'stacks', mobileStack, 'stack.json'), 'utf8')) as {
      skills?: string[];
    };
    assert.ok(cfg.skills?.includes('mobile-exploratory-qa'), `${mobileStack}/stack.json missing mobile-exploratory-qa`);
  }
  for (const nonMobileStack of ['php', 'nodejs', 'python', 'rust', 'macos']) {
    const cfg = JSON.parse(readFileSync(join(ROOT, 'stacks', nonMobileStack, 'stack.json'), 'utf8')) as {
      skills?: string[];
    };
    assert.ok(!cfg.skills?.includes('mobile-exploratory-qa'), `${nonMobileStack}/stack.json should not include mobile-exploratory-qa`);
  }
});

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nrepo-lint: all passed');
