// @sv-version: 2.3.0
/**
 * Deterministic Zero-Latency Prompt Router.
 *
 * Runs locally in < 1 ms with zero network calls, zero API keys, and zero
 * timeouts. Handles:
 *   1. Short-circuit on system/hook/resume payloads and trivial short turns.
 *   2. Negation-aware ship/status/work intent classification (PT + EN).
 *   3. False-friend disambiguation (push notification ≠ git push; file paths
 *      containing "theme" ≠ UI redesign).
 *   4. On-demand conditional memory + skill routing so Claude keeps only
 *      critical memories always-on while injecting domain-specific memories
 *      and skills only when the prompt matches.
 */

import type { SvsTarget } from './_state.js';

export type RouteKind = 'ship' | 'status' | 'work';
export type RouteGate = 'safe_ship' | 'attention' | 'do_not_ship';
export type SecurityLane = 'source_review' | 'passive_osint' | 'authorized_active' | 'not_security';

export interface RouteMatch {
  domain: string;
  memories: string[];
  skills: string[];
  note?: string;
}

export interface RouteDecision {
  kind: RouteKind;
  gate: RouteGate;
  visualUi: boolean;
  skillAuthoring: boolean;
  securityLane: SecurityLane;
  matches: RouteMatch[];
}

const SYSTEM_PREFIX_RE =
  /^\s*(<task-notification>|<cross-session-message|Stop hook feedback:|This session is being continued from a previous conversation|Another Claude session sent a message:)/i;

const TRIVIAL_PROMPT_RE =
  /^\s*(ok|okay|sim|yes|nao|não|no|continua|continue|vai|go|segue|beleza|blz|valeu|obrigado|thanks|thx|pode fazer|faz|feito|done|onde paramos\??)\s*[.!?]*\s*$/i;

const NEGATED_SHIP_RE =
  /\b(n[aã]o\s+(publique|publica|commita|commite|suba|subir|d[eê]\s+push|fa[cç]a\s+(push|commit|publish|deploy))|sem\s+(push|commit|publicar|publish|deploy)|antes\s+de\s+(commitar|publicar|subir)|don['’]?t\s+(push|commit|publish|deploy|ship)|do\s+not\s+(push|commit|publish|deploy|ship)|hold\s+off\s+on\s+(push|publish|commit|deploy)|no\s+push\s+yet)\b/i;

const PUSH_NOTIF_RE =
  /\b(push\s+notifications?|notifica[cç][oõ]es?\s+push|web\s*push|vapid|onesignal|firebase\s+cloud\s+messaging|\bfcm\b|\bapns\b)\b/i;

const SHIP_INTENT_RE =
  /\b(commit(ar|e)?|git\s+push|push\s+to\s+main|push\s+origin|publish(\s+to\s+npm)?|publica(r)?|lan[cç]a(r)?\s+(vers[aã]o|release)|gera(r)?\s+release|bump\s+(version|e\s+push)|ship\s+(it|now|this)|pode\s+subir|sobe\s+pra\s+main|faz\s+o\s+push|deploy\s+now)\b/i;

const FAILING_SIGNAL_RE =
  /\b(test(e|es|s)?\s+(est[aã]o\s+)?(falhando|quebrados?|vermelhos?|failing|broken|red)|typecheck\s+(failing|falhando|quebrado|red)|build\s+(failing|falhando|quebrado|broken|red)|ci\s+(failing|falhando|red|vermelho)|tsc\s+errors?)\b/i;

const STATUS_INTENT_RE =
  /^\s*(j[aá]\s+(publicou|subiu|passou|foi\s+pro\s+ar)|t[aá]\s+no\s+ar|como\s+t[aá]\s+o\s+(ci|deploy|npm|actions?)|passou\s+no\s+ci|check\s+(ci|actions|deploy|npm)|is\s+it\s+(live|published)|did\s+(ci|deploy|publish)\s+pass)\b/i;

const FILE_PATH_RE = /[\w./-]+\.(ts|tsx|js|jsx|mjs|cjs|php|py|swift|md|json|yml|yaml|blade\.php)\b/gi;

/** Strip file paths so filenames like `theme-check.mjs` don't trigger false positives. */
export function stripFilePaths(prompt: string): string {
  return prompt.replace(FILE_PATH_RE, ' ');
}

export function isSystemOrTrivialPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return true;
  if (SYSTEM_PREFIX_RE.test(trimmed)) return true;
  if (trimmed.length <= 24 && TRIVIAL_PROMPT_RE.test(trimmed)) return true;
  return false;
}

export function routePrompt(prompt: string, stack: string = ''): RouteDecision | null {
  if (isSystemOrTrivialPrompt(prompt)) return null;

  const clean = stripFilePaths(prompt);
  const stackNorm = stack.toLowerCase();
  const isNativeStack = stackNorm === 'macos' || stackNorm === 'react-native';

  // 1. Ship / Status / Work classification with negation & false-friend protection
  const cleanedForShip = clean.replace(PUSH_NOTIF_RE, ' ');
  const negatedShip = NEGATED_SHIP_RE.test(cleanedForShip);
  const asksShip = !negatedShip && SHIP_INTENT_RE.test(cleanedForShip);
  const failing = FAILING_SIGNAL_RE.test(clean);
  const asksStatus = !asksShip && STATUS_INTENT_RE.test(clean);

  const kind: RouteKind = asksStatus ? 'status' : asksShip ? 'ship' : 'work';
  const gate: RouteGate = asksShip ? (failing ? 'attention' : 'safe_ship') : 'do_not_ship';

  const matches: RouteMatch[] = [];
  const seenDomains = new Set<string>();
  const addMatch = (m: RouteMatch) => {
    if (seenDomains.has(m.domain)) return;
    seenDomains.add(m.domain);
    matches.push(m);
  };

  // 2. Custom Skill Authoring & Cross-CLI Sync
  const skillAuthoring =
    /\b((cri(ar|e)|adicion(ar|e)|salv(ar|e)|ger(ar|e)|transform(ar|e)\s+em|create|add|save|author|write|turn\s+into|extract)\s+(uma?\s+|a\s+|new\s+|nova?\s+)?skill|skill\s+(nova|customizada|do\s+projeto|custom|reutiliz[aá]vel)|sincroniz(ar|e)\s+skills?|sync\s+skills?)\b/i.test(
      clean
    );
  if (skillAuthoring) {
    addMatch({
      domain: 'skill-authoring',
      memories: ['skill-authoring-sync.md'],
      skills: [],
    });
  }

  // 3. Security Lane
  let securityLane: SecurityLane = 'not_security';
  if (/\b(pentest|active\s+scan|bug\s+bounty|authorized\s+assessment|varredura\s+ativa)\b/i.test(clean)) {
    securityLane = 'authorized_active';
    addMatch({
      domain: 'security-lane',
      memories: ['authorized-security-assessment.md'],
      skills: ['security-assessment-ops'],
    });
  } else if (/\b(osint|headers?\s+p[uú]blicos?|tls\s+check|dns\s+posture|passive\s+recon)\b/i.test(clean)) {
    securityLane = 'passive_osint';
    addMatch({
      domain: 'security-lane',
      memories: ['passive-public-security-posture.md'],
      skills: ['security-assessment-ops'],
    });
  } else if (
    /\b(security\s+(review|audit)|auditoria\s+de\s+seguran[cç]a|owasp|cve\b|vulnerabilid|ssrf|idor|xss|csrf|sql\s+injection)\b/i.test(
      clean
    )
  ) {
    securityLane = 'source_review';
    addMatch({
      domain: 'security-lane',
      memories: ['defensive-security-review.md'],
      skills: ['security-baseline', 'security-assessment-ops'],
    });
  }

  // 3b. Cryptography & Post-Quantum Readiness (on-demand)
  if (
    /\b(criptograf|cryptograph|p[oó]s[- ]qu[aâ]ntic|post[- ]quantum|\bpqc\b|ml[- ]?kem|ml[- ]?dsa|slh[- ]?dsa|x-?wing|x25519mlkem|kyber|dilithium|argon2|chacha20|aes[- ]?(128|256|gcm|cbc)|fernet|blind\s+index|hkdf|key\s+rotation|rota[cç][aã]o\s+de\s+chaves?|cryptokit|keychain|secure\s+enclave|jwt\s+(sign|verify|alg)|encrypt(ion)?|decrypt(ion)?|cifra(r|gem)?)\b/i.test(
      clean
    )
  ) {
    const cryptoSkills = ['crypto-post-quantum'];
    if (stackNorm === 'macos') cryptoSkills.push('apple-security');
    addMatch({
      domain: 'cryptography',
      memories: [],
      skills: cryptoSkills,
    });
  }

  // 4. Visual UI / Theme Parity (Web React; ignore CLI script mentions and non-React tracks)
  const isCliScript = /\b(cli\s+script|node\s+scripts\/|bash\s+script)\b/i.test(clean);
  const mentionsAngular =
    /\b(angular|@angular|angular\s+material|angular\s+cdk|spartan\s+ui|ng\s+serve|zoneless|rxresource|@defer|ngoptimizedimage)\b/i.test(
      clean
    );
  const mentionsVue =
    /\b(vue\s*3?|nuxt\s*[34]?|pinia|composables?|nitro\s+route|usefetch|useasyncdata|v-html|defineprops)\b/i.test(
      clean
    );
  const mentionsSvelte =
    /\b(svelte\s*5?|sveltekit|\$state\b|\$derived\b|\$effect\b|\$props\b|\+page\.server|\+layout\.server|form\s+actions?)\b/i.test(
      clean
    );
  const visualUi =
    !isNativeStack &&
    !mentionsAngular &&
    !mentionsVue &&
    !mentionsSvelte &&
    !isCliScript &&
    /\b(dark\s*mode|light\s*mode|tema\s+(claro|escuro)|design[- ]system|preline|tailwind|css\s+tokens?|button\s+variant|layout\s+da\s+p[aá]gina|estiliza[cç][aã]o|visual\s+ui|componentes?\s+ui|shadcn)\b/i.test(
      clean
    );
  if (visualUi) {
    addMatch({
      domain: 'visual-ui',
      memories: ['react-theme-parity.md'],
      skills: ['react-theme-apply', 'tailwind-patterns', 'ui-ux-audit'],
    });
  }

  // 4b. Angular / Vue / Svelte Web UI & Standards
  if (!isNativeStack && !isCliScript && mentionsAngular) {
    addMatch({
      domain: 'angular-ui',
      memories: [],
      skills: ['angular-standards', 'angular-ui-patterns', 'tailwind-patterns'],
    });
  }
  if (!isNativeStack && !isCliScript && mentionsVue) {
    addMatch({
      domain: 'vue-nuxt-ui',
      memories: [],
      skills: ['vue-nuxt-standards', 'tailwind-patterns'],
    });
  }
  if (!isNativeStack && !isCliScript && mentionsSvelte) {
    addMatch({
      domain: 'svelte-kit-ui',
      memories: [],
      skills: ['svelte-kit-standards', 'tailwind-patterns'],
    });
  }

  // 4c. Native UI & Apple AI Routing (React Native / Expo & macOS SwiftUI/AppKit/AI)
  if (
    stackNorm === 'react-native' &&
    /\b(dark\s*mode|light\s*mode|tema\s+(claro|escuro)|design[- ]system|nativewind|uniwind|safe\s*area|edge[- ]to[- ]edge|reanimated|flashlist|flatlist|expo[- ]ui|maestro|dynamic\s+type|tela|screen|layout|navega[cç][aã]o|bottom\s+tab|a11y|acessibilidade)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'react-native-ui',
      memories: ['react-native-theme.md'],
      skills: ['react-native-theme', 'react-native-patterns', 'react-native-a11y'],
    });
  } else if (
    stackNorm === 'macos' &&
    /\b(swiftui|appkit|uikit|liquid\s+glass|glasseffect|hig\b|navigationsplitview|inspector|menubarextra|settings\s+scene|sidebar|toolbar|dark\s*mode|light\s*mode|tema\s+(claro|escuro)|voiceover|focusstate|xcuitest|atalhos?|keyboard\s+shortcut|janela|window)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'macos-ui',
      memories: [],
      skills: ['macos-ui-hig', 'macos-app'],
    });
  }

  if (
    stackNorm === 'macos' &&
    /\b(foundation\s*models|languagemodelsession|@generable|@guide|mlx\s*swift|mlxllm|core\s*ml|mltensor|speechanalyzer|speechtranscriber|recognizedocumentsrequest|nlcontextualembedding|translationsession|app\s*intents|apple\s+intelligence|on[- ]device\s+(llm|ai|model))\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'apple-ai',
      memories: [],
      skills: ['apple-ai'],
    });
  }

  // 4d. Axios / HTTP Client Hardening
  if (
    stackNorm !== 'macos' &&
    /\b(axios|interceptor|withxsrftoken|allowabsoluteurls|sanctum\/csrf|csrf[- ]cookie|refresh\s+token|single[- ]flight|err_canceled|abort\s*signal|idempotency[- ]key|retry[- ]after|419\b)\b/i.test(
      clean
    )
  ) {
    const httpSkill =
      stackNorm === 'php'
        ? 'axios-laravel-api'
        : stackNorm === 'react-native'
          ? 'react-native-http'
          : 'axios-http-client';
    addMatch({
      domain: 'http-axios',
      memories: [],
      skills: [httpSkill],
    });
  }

  // 4e. Node.js ORM & Hono / Python Automations & SQLAlchemy (on-demand)
  if (
    stackNorm === 'nodejs' &&
    /\b(drizzle|drizzle-orm|prisma|@prisma\/client|prisma\.config|sql\.raw|\$queryraw)\b/i.test(clean)
  ) {
    addMatch({
      domain: 'node-orm',
      memories: [],
      skills: ['drizzle-prisma-orm'],
    });
  }
  if (stackNorm === 'nodejs' && /\b(hono|@hono\/zod-validator|hono\/client|hc<)\b/i.test(clean)) {
    addMatch({
      domain: 'hono-api',
      memories: [],
      skills: ['hono-api'],
    });
  }
  if (
    stackNorm === 'python' &&
    /\b(uv\s+run|pep\s*723|typer|httpx|automa[cç][aã]o|automations?|rotina\s+local|cron|launchd|systemd|flock|batch\s+script|scraper|etl|cli\s+python)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'python-automation',
      memories: [],
      skills: ['scripting-automation'],
    });
  }
  if (
    stackNorm === 'python' &&
    /\b(sqlalchemy|alembic|async_sessionmaker|selectinload|asyncsession|declarativebase)\b/i.test(clean)
  ) {
    addMatch({
      domain: 'python-orm',
      memories: [],
      skills: ['sqlalchemy-alembic'],
    });
  }

  // 5. OAuth Preflight
  if (/\b(oauth2?|redirect_uri|callback\s+url|google\s+login|github\s+oauth|client_secret)\b/i.test(clean)) {
    addMatch({
      domain: 'oauth',
      memories: ['oauth-integration-preflight.md'],
      skills: [],
    });
  }

  // 6. MCP discovery / Cursor IDE sync / Tool failure
  if (/\b(mcp\s+(faltando|missing|migrar|copiar|n[aã]o\s+aparece)|migrar\s+mcp|\.mcp\.json)\b/i.test(clean)) {
    addMatch({
      domain: 'mcp-discovery',
      memories: ['multi-target-mcp-discovery.md'],
      skills: [],
    });
  }
  if (/\b(opened\s+changes|save\s+file\s+to\s+continue|buffer\s+sync|hook\s+block|spawn\s+error|tool\s+timeout)\b/i.test(clean)) {
    addMatch({
      domain: 'tool-resilience',
      memories: ['cursor-ide-edit-sync.md'],
      skills: ['tool-resilience'],
    });
  }

  // 7. CDN / Asset Deploy Verify
  if (/\b(cdn\b|cloudflare\s+cache|asset\s+deploy|verificar\s+cdn)\b/i.test(clean)) {
    addMatch({
      domain: 'cdn-verify',
      memories: ['cdn-asset-deploy-verify.md'],
      skills: [],
    });
  }

  // 8. Stack-specific lightweight skill hints
  if (stackNorm === 'php' && /\b(frankenphp|roadrunner|swoole|octane)\b/i.test(clean)) {
    addMatch({ domain: 'php-octane', memories: [], skills: ['laravel-octane'] });
  } else if (stackNorm === 'php' && /\b(saloon|http::|vendor\s+sdk|external\s+api)\b/i.test(clean)) {
    addMatch({ domain: 'php-http', memories: [], skills: ['external-api-patterns'] });
  } else if (stackNorm === 'macos' && /\b(metal\s*4?|shader|mtltensor|mlx|core\s*ml|foundationmodels|sqlite-vec|grdb)\b/i.test(clean)) {
    const skills: string[] = [];
    if (/\b(metal|shader|mtltensor)\b/i.test(clean)) skills.push('apple-metal');
    if (/\b(mlx|core\s*ml|foundationmodels|ai\s+local|on-device)\b/i.test(clean)) skills.push('apple-ai');
    if (/\b(sqlite-vec|grdb|vetor|vector|fts5|rag)\b/i.test(clean)) skills.push('sqlite-vec');
    if (skills.length > 0) addMatch({ domain: 'apple-ai-metal', memories: [], skills });
  }

  return {
    kind,
    gate,
    visualUi,
    skillAuthoring,
    securityLane,
    matches,
  };
}

/** Compact one-to-few-lines directive for UserPromptSubmit (0 network latency). */
export function renderRouteDirective(decision: RouteDecision, target: SvsTarget): string {
  if (decision.matches.length === 0) return '';
  const memPrefix = '.claude/memories/';
  const skillPrefix =
    target === 'grok'
      ? '.grok/skills/'
      : target === 'kimi'
        ? '.kimi-code/skills/'
        : target === 'codex' || target === 'cursor'
          ? '.agents/skills/'
          : '.claude/skills/';

  const memPaths = new Set<string>();
  const skillPaths = new Set<string>();
  for (const m of decision.matches) {
    for (const f of m.memories) memPaths.add(`${memPrefix}${f}`);
    for (const s of m.skills) {
      skillPaths.add(`${skillPrefix}${s}/SKILL.md`);
    }
  }

  const lines: string[] = ['\n\nCONDITIONAL CONTEXT (matched this turn — Read before acting):'];
  if (memPaths.size > 0) lines.push(`- Memories: ${[...memPaths].join(', ')}`);
  if (skillPaths.size > 0) lines.push(`- Skills: ${[...skillPaths].join(', ')}`);
  return lines.join('\n');
}
