import assert from 'node:assert/strict';
import {
  isSystemOrTrivialPrompt,
  renderRouteDirective,
  routePrompt,
} from '../stacks/_shared/hooks/prompt-router.ts';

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

test('short-circuits system notifications and trivial replies', () => {
  assert.equal(isSystemOrTrivialPrompt('<task-notification>done</task-notification>'), true);
  assert.equal(isSystemOrTrivialPrompt('Stop hook feedback: BLOCKED'), true);
  assert.equal(isSystemOrTrivialPrompt('ONde paramos?'), true);
  assert.equal(isSystemOrTrivialPrompt('ok'), true);
  assert.equal(routePrompt('continua'), null);
});

test('negated ship in PT and EN resolves to do_not_ship', () => {
  const pt = routePrompt('não publique ainda, só corrige o typecheck do arquivo', 'nodejs')!;
  assert.equal(pt.kind, 'work');
  assert.equal(pt.gate, 'do_not_ship');

  const en = routePrompt("don't push yet, just review the diff", 'php')!;
  assert.equal(en.kind, 'work');
  assert.equal(en.gate, 'do_not_ship');
});

test('push notification is NOT confused with git push', () => {
  const d = routePrompt('implemente push notification via FCM para o app mobile', 'react-native')!;
  assert.equal(d.kind, 'work');
  assert.equal(d.gate, 'do_not_ship');
});

test('ship with failing tests triggers attention gate', () => {
  const d = routePrompt('pode commitar e fazer push, mas os testes estão falhando no CI', 'php')!;
  assert.equal(d.kind, 'ship');
  assert.equal(d.gate, 'attention');
});

test('clean ship request resolves to safe_ship', () => {
  const d = routePrompt('pode commitar e publicar a nova versão', 'nodejs')!;
  assert.equal(d.kind, 'ship');
  assert.equal(d.gate, 'safe_ship');
});

test('status question resolves to status', () => {
  const d = routePrompt('já publicou no npm? passou no ci?', 'nodejs')!;
  assert.equal(d.kind, 'status');
  assert.equal(d.gate, 'do_not_ship');
});

test('file paths with theme do not cause false positives', () => {
  const d = routePrompt('corrige o bug em scripts/theme-check.mjs e app/theme.ts', 'php')!;
  assert.equal(d.visualUi, false);
  assert.ok(!d.matches.some((m) => m.domain === 'visual-ui'));
});

test('skill authoring prompt routes skill-authoring-sync memory', () => {
  const pt = routePrompt('crie uma skill para o nosso fluxo de deploy com Docker', 'nodejs')!;
  assert.equal(pt.skillAuthoring, true);
  const out = renderRouteDirective(pt, 'claude');
  assert.ok(out.includes('.claude/memories/skill-authoring-sync.md'), out);

  const en = routePrompt('turn this workflow into a new skill and sync skills across agents', 'php')!;
  assert.equal(en.skillAuthoring, true);
});

test('security review routes defensive memory + target-specific skills', () => {
  const d = routePrompt('faça uma auditoria de segurança OWASP contra SSRF e IDOR nessas rotas', 'php')!;
  assert.equal(d.securityLane, 'source_review');
  assert.ok(renderRouteDirective(d, 'grok').includes('.grok/skills/security-baseline/SKILL.md'));
  assert.ok(renderRouteDirective(d, 'kimi').includes('.kimi-code/skills/security-assessment-ops/SKILL.md'));
});

test('visual UI routes theme parity on web stacks, skipped on native stacks', () => {
  const web = routePrompt('ajuste o dark mode e os CSS tokens do botão no Tailwind', 'php')!;
  assert.equal(web.visualUi, true);
  assert.ok(renderRouteDirective(web, 'claude').includes('react-theme-parity.md'));

  const mac = routePrompt('ajuste o dark mode no app SwiftUI', 'macos')!;
  assert.equal(mac.visualUi, false);
});

test('macOS Metal 4 / MLX / sqlite-vec prompts route native Apple skills', () => {
  const d = routePrompt('otimize o shader Metal 4 MTLTensor e a busca híbrida sqlite-vec com MLX', 'macos')!;
  const out = renderRouteDirective(d, 'claude');
  assert.ok(out.includes('apple-metal/SKILL.md'), out);
  assert.ok(out.includes('apple-ai/SKILL.md'), out);
  assert.ok(out.includes('sqlite-vec/SKILL.md'), out);
});

test('cryptography / post-quantum prompts route crypto-post-quantum (+ apple-security on macOS)', () => {
  const node = routePrompt('vamos migrar a criptografia para ML-KEM pós-quântica e Argon2id', 'nodejs')!;
  const nodeOut = renderRouteDirective(node, 'claude');
  assert.ok(nodeOut.includes('.claude/skills/crypto-post-quantum/SKILL.md'), nodeOut);

  const mac = routePrompt('armazene a chave no Keychain e assine com CryptoKit ML-DSA', 'macos')!;
  const macOut = renderRouteDirective(mac, 'grok');
  assert.ok(macOut.includes('.grok/skills/crypto-post-quantum/SKILL.md'), macOut);
  assert.ok(macOut.includes('.grok/skills/apple-security/SKILL.md'), macOut);
});

test('Angular, React Native, macOS UI, and Axios prompts route stack-specific skills across targets', () => {
  const ng = routePrompt('crie um componente Angular zoneless com @defer e Tailwind', 'nodejs')!;
  assert.equal(ng.visualUi, false);
  const ngOut = renderRouteDirective(ng, 'codex');
  assert.ok(ngOut.includes('.agents/skills/angular-standards/SKILL.md'), ngOut);
  assert.ok(ngOut.includes('.agents/skills/angular-ui-patterns/SKILL.md'), ngOut);
  assert.ok(ngOut.includes('.agents/skills/tailwind-patterns/SKILL.md'), ngOut);

  const rn = routePrompt('ajuste o dark mode, SafeArea edge-to-edge e Reanimated na tela mobile', 'react-native')!;
  assert.equal(rn.visualUi, false);
  const rnOut = renderRouteDirective(rn, 'cursor');
  assert.ok(rnOut.includes('.agents/skills/react-native-theme/SKILL.md'), rnOut);
  assert.ok(rnOut.includes('.agents/skills/react-native-a11y/SKILL.md'), rnOut);

  const mac = routePrompt('melhore a NavigationSplitView com Liquid Glass e atalhos de teclado SwiftUI', 'macos')!;
  assert.equal(mac.visualUi, false);
  const macOut = renderRouteDirective(mac, 'claude');
  assert.ok(macOut.includes('.claude/skills/macos-ui-hig/SKILL.md'), macOut);

  const axNode = routePrompt('configure o cliente Axios com single-flight refresh token e AbortSignal', 'nodejs')!;
  assert.ok(renderRouteDirective(axNode, 'claude').includes('.claude/skills/axios-http-client/SKILL.md'));

  const axPhp = routePrompt('corrija o interceptor Axios do Sanctum CSRF 419', 'php')!;
  assert.ok(renderRouteDirective(axPhp, 'claude').includes('.claude/skills/axios-laravel-api/SKILL.md'));

  const axRn = routePrompt('corrija o interceptor Axios refresh token no Expo', 'react-native')!;
  assert.ok(renderRouteDirective(axRn, 'claude').includes('.claude/skills/react-native-http/SKILL.md'));
});

test('Vue/Nuxt, Svelte/SvelteKit, Node ORM/Hono, Python automations/SQLAlchemy, and Apple AI route cleanly', () => {
  const vue = routePrompt('crie um composable Nuxt 4 com Pinia e Tailwind', 'nodejs')!;
  assert.equal(vue.visualUi, false);
  const vueOut = renderRouteDirective(vue, 'claude');
  assert.ok(vueOut.includes('.claude/skills/vue-nuxt-standards/SKILL.md'), vueOut);
  assert.ok(vueOut.includes('.claude/skills/tailwind-patterns/SKILL.md'), vueOut);

  const sv = routePrompt('corrija a form action em +page.server.ts no SvelteKit 2 com $state', 'nodejs')!;
  assert.equal(sv.visualUi, false);
  const svOut = renderRouteDirective(sv, 'codex');
  assert.ok(svOut.includes('.agents/skills/svelte-kit-standards/SKILL.md'), svOut);

  const orm = routePrompt('migre a query Drizzle ORM e valide a rota Hono com @hono/zod-validator', 'nodejs')!;
  const ormOut = renderRouteDirective(orm, 'claude');
  assert.ok(ormOut.includes('.claude/skills/drizzle-prisma-orm/SKILL.md'), ormOut);
  assert.ok(ormOut.includes('.claude/skills/hono-api/SKILL.md'), ormOut);

  const pyAuto = routePrompt('crie uma automação local em Python com uv run PEP 723, Typer e httpx', 'python')!;
  assert.ok(renderRouteDirective(pyAuto, 'claude').includes('.claude/skills/scripting-automation/SKILL.md'));

  const pyOrm = routePrompt('adicione uma migration Alembic com SQLAlchemy async_sessionmaker e selectinload', 'python')!;
  assert.ok(renderRouteDirective(pyOrm, 'claude').includes('.claude/skills/sqlalchemy-alembic/SKILL.md'));

  const appleAi = routePrompt('integre FoundationModels @Generable e SpeechAnalyzer no app macOS', 'macos')!;
  assert.ok(renderRouteDirective(appleAi, 'claude').includes('.claude/skills/apple-ai/SKILL.md'));
});

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nprompt-router: all passed');
