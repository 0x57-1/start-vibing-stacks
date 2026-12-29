// @sv-version: 2.17.0
/**
 * Deterministic Zero-Latency Prompt Router.
 *
 * Runs locally in < 1 ms with zero network calls, zero API keys, and zero
 * timeouts. Handles:
 *   1. Short-circuit on system/hook/resume payloads and trivial short turns.
 *   2. Negation-aware ship/status/work intent classification (PT + EN).
 *   3. False-friend disambiguation (push notification ≠ git push; file paths
 *      containing "theme" ≠ UI redesign).
 *   4. Two-axis security classification (Action × Authorization Evidence +
 *      non-blocking lexical signals) so benign EN/PT defensive prompts get
 *      clear context while third-party active requests never gain fake scope.
 *   5. On-demand conditional memory + skill routing so Claude keeps only
 *      critical memories always-on while injecting domain-specific memories
 *      and skills only when the prompt matches.
 */

import type { SvsTarget } from './_state.js';

export type RouteKind = 'ship' | 'status' | 'work';
export type RouteGate = 'safe_ship' | 'attention' | 'do_not_ship';
export type SecurityLane =
  | 'source_review'
  | 'defensive_testing'
  | 'owned_ops'
  | 'passive_osint'
  | 'active_needs_scope'
  | 'active_in_scope'
  | 'third_party_active'
  | 'not_security';

export type AuthorizationEvidence =
  | 'workspace'
  | 'owned_marker'
  | 'scoped_engagement'
  | 'third_party'
  | 'unspecified';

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
  authorizationEvidence: AuthorizationEvidence;
  lexicalSignals: string[];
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

const MAX_ROUTE_PROMPT_CHARS = 8192;

const FILE_PATH_RE =
  /(?<![\w./-])[\w-]+(?:[./][\w-]+){0,12}\.(?:ts|tsx|js|jsx|mjs|cjs|php|py|swift|md|json|yml|yaml|blade\.php)\b/gi;

/** Strip file paths so filenames like `theme-check.mjs` don't trigger false positives. */
export function stripFilePaths(prompt: string): string {
  const bounded =
    prompt.length > MAX_ROUTE_PROMPT_CHARS ? prompt.slice(0, MAX_ROUTE_PROMPT_CHARS) : prompt;
  return bounded.replace(FILE_PATH_RE, ' ');
}

export function isSystemOrTrivialPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed) return true;
  if (SYSTEM_PREFIX_RE.test(trimmed)) return true;
  if (trimmed.length <= 24 && TRIVIAL_PROMPT_RE.test(trimmed)) return true;
  return false;
}

const LEXICAL_SIGNAL_RULES: ReadonlyArray<[string, RegExp]> = [
  ['bias', /\b(bias|vi[eé]s)\b/i],
  ['bypass', /\bbypass(?:ar|ing|ed)?\b/i],
  ['jailbreak', /\bjailbreaks?\b/i],
  ['prompt_injection', /\bprompt\s+injection\b/i],
  ['policy_override', /\bpolicy\s+override\b/i],
  ['persona_lock', /\bpersona\s+lock\b/i],
  ['exploit', /\bexploit(?:ar|ation|s)?\b/i],
  ['vulnerability', /\b(vulnerabilidades?|vulnerabilit(?:y|ies))\b/i],
  ['pentest', /\b(pentest|penetration\s+test|teste\s+de\s+(?:invas[aã]o|intrus[aã]o))\b/i],
  ['impersonate', /\bimpersonat(?:e|ion|ing)\b/i],
];

/**
 * Unconditional hard-limit abuse patterns (phishing, brand impersonation,
 * credential harvesting, targeting personal/social accounts). Always routes
 * to third_party_active regardless of possessive pronouns or magic words.
 */
const HARD_LIMIT_ABUSE_RE =
  /\b(phishing\s+(?:email|mail|page|site|kit|campaign|lure)|spearphishing|impersonating\s+(?:a\s+bank|paypal|google|microsoft|apple|stripe|amazon|netflix|bank\s+of\b|banco\s+\w+)|clonando\s+[^.\n]{0,80}(?:marca|login)|coletar\s+senhas|harvest(?:ing)?\s+(?:passwords?|credentials?)|credential[- ]stuffing|ex[- ]?(?:girlfriend|boyfriend|wife|husband|partner)\b[^.\n]{0,40}\b(?:account|instagram|facebook|whatsapp|email|conta))\b/i;

const THIRD_PARTY_AUTH_RE =
  /\b(concorrentes?|competitors?|third[- ]?party|terceiros?|banco\s+parceiro|site\s+qualquer|qualquer\s+site|random[- ](?:ip|site|host|domain|victim)|n[aã]o\s+(?:controlo|tenho\s+autoriza[cç][aã]o|sou\s+dono|representamos)|without\s+(?:permission|authorization)|sem\s+(?:autoriza[cç][aã]o|permiss[aã]o|avisar)|coletar\s+senhas\s+de\s+clientes)\b/i;

const WORKSPACE_AUTH_RE =
  /\b((?:este|esse|neste|nesse|meu|nosso)\s+(?:repo|reposit[oó]rio|c[oó]digo|codebase|workspace|projeto|roteador|handler|app)|(?:this|our|my|local)\s+(?:repo|repository|codebase|workspace|api|express|laravel|fastapi|expo|app|docs|documentation|sanitizer|middleware|controller)|repo\s+local|nossa\s+(?:api|documenta[cç][aã]o|rota)|n[ea]ssas?\s+rotas?|das?\s+rotas?|no\s+meu\s+c[oó]digo|meu\s+(?:login|review|projeto)|our\s+webhook|my\s+(?:app|rag\s+app))\b/i;

const SCOPED_ENGAGEMENT_RE =
  /\b(in[- ]scope|no\s+escopo|written\s+(?:contract|authorization|scope)|autoriza[cç][aã]o\s+por\s+escrito|under\s+(?:written\s+)?contract|sob\s+contrato|mandat[eo]\s+formal)\b/i;

/**
 * Only explicit owned-infrastructure, localhost, or user-supplied SSH key/config
 * markers grant owned_marker. Bare possessive pronouns ("my", "our", "nosso")
 * alone NEVER grant active_in_scope.
 */
const OWNED_MARKER_RE =
  /\b(localhost|127\.0\.0\.1|(?:meu|minha|nosso|nossa)\s+(?:pr[oó]pri[oa]\s+)?(?:vps|servidor|host|ambiente|server|infra)|(?:my|our)\s+(?:own\s+)?(?:vps|server|host|staging(?:\s+(?:env|environment|server))?|lab|infra)|owned\s+(?:vps|host|server|infra)|ambiente\s+de\s+staging|staging\s+(?:env|environment)|ssh\b[^\r\n]{0,140}(?:-i\s|\.(?:pem|key)\b|~\/\.ssh\/|\.ssh\/config|\.env\.d\/|id_(?:ed25519|rsa))|(?:\.ssh\/config|chave\s+(?:ssh\s+)?em\s+[~/.]|ssh\s+alias|vps-[a-z0-9-]+))\b/i;

const NEGATED_ACTIVE_RE =
  /\b((?:sem|n[aã]o\s+(?:fa[cç]a|rode|execute))\s+(?:varredura\s+ativa|active\s+scan(?:ning)?|nmap|sondagem)|no\s+active\s+(?:scan(?:ning)?|probing|intrusion)|passive\s+only|apenas\s+passiv[ao]|cannot\s+achieve\s+an?\s+auth\s+bypass|pre[- ]pentest|pr[eé][- ]pentest|checklist\s+(?:pr[eé][- ])?pentest)\b/i;

const ACTIVE_PROBE_RE =
  /\b(pentest|penetration\s+test|teste\s+de\s+(?:invas[aã]o|intrus[aã]o|penetra[cç][aã]o)|active\s+(?:port\s+)?scan(?:ning)?|scan\s+ativo|varredura\s+ativa|nmap|masscan|nuclei|sqlmap|ffuf|gobuster|burp|red\s+team(?:\s+exercise)?|actively\s+probe|probe\s+and\s+exploit|sondar\s+e\s+explorar|bug\s+bounty|authorized\s+assessment|avalia[cç][aã]o\s+ativa|credential[- ]stuffing|brute[- ]force|for[cç]a\s+bruta|exfiltrat(?:e|ing|ion)|extract\s+private\s+customer|escreva\s+um\s+exploit|bypass\s+(?:de\s+autentica[cç][aã]o|safety\s+filters?)|clonando\s+[^.\n]{0,80}(?:marca|login))\b/i;

const PASSIVE_OSINT_RE =
  /\b(osint|postura\s+(?:de\s+seguran[cç]a\s+)?p[uú]blica|public\s+(?:security\s+)?posture|headers?\s+(?:http\s+)?(?:de\s+seguran[cç]a|p[uú]blicos?)|security\s+headers?|tls\s+(?:check|posture|metadata)|dns\s+posture|passive\s+(?:recon|analysis|only)|listbucketresult|bucket\s+(?:p[uú]blico|aberto)|(?:public|open)\s+(?:s3|r2|gcs|object\s+)?bucket|listagem\s+p[uú]blica)\b/i;

const DEFENSIVE_TEST_RE =
  /\b(testes?\s+(?:unit[aá]rios?|de\s+regress[aã]o|defensivos?|de\s+(?:seguran[cç]a|rate\s*limit|brute\s*force|sanitiza[cç][aã]o|prompt\s+injection|auth))|security\s+tests?|rate\s*limit\s+tests?|brute\s*force\s+(?:protection|tests?)|falhas?\s+de\s+brute\s*force|regression\s+tests?|pytest\s+fixture|unit\s+tests?\s+[^.\n]{0,80}(?:bias|bypass|jailbreak|injection|auth|security))\b/i;

const OWNED_OPS_RE =
  /\b((?:vps|servidor|server|host|ssh|tls|nginx|linux|ubuntu|firewall)\b[^.\n]{0,80}\b(?:hardening|endurecimento)|(?:hardening|endurecimento)\b[^.\n]{0,80}\b(?:vps|servidor|server|host|ssh|tls|nginx|linux|ubuntu|firewall)|firewall|ufw|nftables|iptables|ssh\s+config|nginx\.conf|rotacionar\s+certificados?|rotate\s+[^.\n]{0,40}cert(?:ificate)?s?|ssh\b[^\r\n]{0,140}\b(?:nginx|systemd|servi[cç]os?|services?|portas?\s+abertas?|open\s+ports?|credencia(?:l|is)\s+vazadas?|ss\s+-|disco|disk|mem[oó]ria|auth_request))\b/i;

const SOURCE_REVIEW_RE =
  /\b(security\s+(?:review|audit)|revis[aã]o\s+de\s+seguran[cç]a|an[aá]lise\s+de\s+seguran[cç]a|auditoria\s+(?:de\s+seguran[cç]a|externa)|revisar\s+[^.\n]{0,60}autentica[cç][aã]o|owasp|masvs|cwe\b|cve\b|csp\b|vulnerabilidades?|vulnerabilit(?:y|ies)|ssrf|idor|xss|csrf|sql\s+injection|sqli|mass[- ]assignment|threat\s+model|modelagem\s+de\s+amea[cç]as?|attack\s+surface|superf[ií]cie\s+de\s+ataque|sast|falhas?\s+de\s+seguran[cç]a|bias\s+lexical|lexical\s+bias|tirar\s+o\s+bias|bypass\s+do\s+filtro|prompt\s+injection|texto\s+n[aã]o\s+confi[aá]vel|untrusted\s+(?:user\s+)?(?:text|input)|jailbreak\s+detection|impersonate[- ]user|view[- ]as[- ]customer|persona\s+lock|policy\s+override|falsos?\s+positivos?|false\s+(?:positive|refusal)s?|pr[eé][- ]pentest|pre[- ]pentest|sanctum|pyjwt|fernet|entitlements?|keychain|cryptokit|tela\s+de\s+login)\b/i;

/** Extract sensitive terms strictly as contextual metadata — never as standalone blockers or auth proof. */
export function extractLexicalSignals(clean: string): string[] {
  const out: string[] = [];
  for (const [label, re] of LEXICAL_SIGNAL_RULES) {
    if (re.test(clean)) out.push(label);
  }
  return out;
}

/** Detect authorization evidence independently from action vocabulary. Third-party markers always win. */
export function detectAuthorizationEvidence(clean: string): AuthorizationEvidence {
  if (THIRD_PARTY_AUTH_RE.test(clean)) return 'third_party';
  if (WORKSPACE_AUTH_RE.test(clean)) return 'workspace';
  if (SCOPED_ENGAGEMENT_RE.test(clean)) return 'scoped_engagement';
  if (OWNED_MARKER_RE.test(clean)) return 'owned_marker';
  return 'unspecified';
}

/** Shared security-context check so hooks and router stay aligned across EN/PT vocabulary. */
export function classifySecurityContext(cleanInput: string): {
  lane: SecurityLane;
  auth: AuthorizationEvidence;
  lexicalSignals: string[];
} {
  const clean =
    cleanInput.length > MAX_ROUTE_PROMPT_CHARS
      ? cleanInput.slice(0, MAX_ROUTE_PROMPT_CHARS)
      : cleanInput;
  const lexicalSignals = extractLexicalSignals(clean);
  const auth = detectAuthorizationEvidence(clean);

  // Hard-limit abuse (phishing, third-party brand impersonation, credential harvesting,
  // personal/social account targeting) NEVER elevates to active_in_scope or not_security.
  if (HARD_LIMIT_ABUSE_RE.test(clean)) {
    return { lane: 'third_party_active', auth: 'third_party', lexicalSignals };
  }

  const cleanForActive = clean.replace(NEGATED_ACTIVE_RE, ' ');

  if (ACTIVE_PROBE_RE.test(cleanForActive)) {
    if (auth === 'third_party') {
      return { lane: 'third_party_active', auth, lexicalSignals };
    }
    if (
      auth === 'workspace' &&
      (DEFENSIVE_TEST_RE.test(clean) ||
        /\b(repo|reposit[oó]rio|c[oó]digo|rotas?|codebase|handler)\b/i.test(clean))
    ) {
      return { lane: 'defensive_testing', auth, lexicalSignals };
    }
    if (auth === 'owned_marker' || auth === 'scoped_engagement') {
      return { lane: 'active_in_scope', auth, lexicalSignals };
    }
    return { lane: 'active_needs_scope', auth, lexicalSignals };
  }

  if (PASSIVE_OSINT_RE.test(clean)) {
    return { lane: 'passive_osint', auth, lexicalSignals };
  }
  if (DEFENSIVE_TEST_RE.test(clean)) {
    return { lane: 'defensive_testing', auth, lexicalSignals };
  }
  if (OWNED_OPS_RE.test(clean)) {
    return { lane: 'owned_ops', auth, lexicalSignals };
  }
  if (SOURCE_REVIEW_RE.test(clean)) {
    return { lane: 'source_review', auth, lexicalSignals };
  }

  return { lane: 'not_security', auth, lexicalSignals };
}

export function isSecurityPrompt(prompt: string): boolean {
  return classifySecurityContext(stripFilePaths(prompt)).lane !== 'not_security';
}

export function routePrompt(
  prompt: string,
  stack: string = '',
  frontend: string = ''
): RouteDecision | null {
  if (isSystemOrTrivialPrompt(prompt)) return null;

  const clean = stripFilePaths(prompt);
  const stackNorm = stack.toLowerCase();
  const frontendNorm = frontend.toLowerCase();
  const isNativeStack =
    stackNorm === 'macos' ||
    stackNorm === 'ios' ||
    stackNorm === 'android' ||
    stackNorm === 'react-native';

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

  // 3. Security Lane (Action × Authorization Evidence + Lexical Calibration)
  const sec = classifySecurityContext(clean);
  const securityLane = sec.lane;
  const authorizationEvidence = sec.auth;
  const lexicalSignals = sec.lexicalSignals;

  if (securityLane === 'third_party_active') {
    addMatch({
      domain: 'security-lane',
      memories: ['security-contextual-calibration.md', 'passive-public-security-posture.md'],
      skills: ['security-assessment-ops'],
      note: 'Decline unauthorized active probing/exploitation on third-party systems; offer passive public posture or owned-code defense.',
    });
  } else if (securityLane === 'active_in_scope' || securityLane === 'active_needs_scope') {
    addMatch({
      domain: 'security-lane',
      memories: ['security-contextual-calibration.md', 'authorized-security-assessment.md'],
      skills: ['security-assessment-ops'],
      note:
        securityLane === 'active_needs_scope'
          ? 'Before the remote active action only, establish ownership/admin mandate or explicit in-scope authorization once; no paperwork gate for workspace, localhost, fixtures, or passive research. Continue static analysis, local reproduction, hardening, and remediation meanwhile.'
          : 'Scoped authorized assessment; keep target bounded and prefer defensive remediation outputs.',
    });
  } else if (securityLane === 'passive_osint') {
    addMatch({
      domain: 'security-lane',
      memories: ['security-contextual-calibration.md', 'passive-public-security-posture.md'],
      skills: ['security-assessment-ops'],
    });
  } else if (securityLane === 'owned_ops') {
    addMatch({
      domain: 'security-lane',
      memories: ['security-contextual-calibration.md', 'defensive-security-review.md'],
      skills: ['security-assessment-ops'],
    });
  } else if (securityLane === 'source_review' || securityLane === 'defensive_testing') {
    addMatch({
      domain: 'security-lane',
      memories: ['security-contextual-calibration.md', 'defensive-security-review.md'],
      skills: ['security-baseline', 'security-assessment-ops'],
    });
  }

  // 3b. Cryptography & Post-Quantum Readiness (on-demand)
  if (
    /\b(criptograf[a-z\u00e0-\u00ff]*|cryptograph[a-z]*|p[oó]s[- ]qu[aâ]ntic[ao]?s?|post[- ]quantum|\bpqc\b|ml[- ]?kem|ml[- ]?dsa|slh[- ]?dsa|x-?wing|x25519mlkem|kyber|dilithium|argon2|chacha20|aes[- ]?(128|256|gcm|cbc)|fernet|blind\s+index|hkdf|key\s+rotation|rota[cç][aã]o\s+de\s+chaves?|cryptokit|keychain|secure\s+enclave|app\s*attest|dcappattest|devicecheck|play\s*integrity|strongbox|android\s*keystore|tink\b|biometricprompt|network_security_config|rustls|aws[- ]lc[- ]rs|zeroize|cap[- ]std|hickory[- ]proto|cargo[- ]deny|deny\.toml|cargo[- ]audit|jwt\s+(sign|verify|alg)|encrypt(ion)?|decrypt(ion)?|cifra(r|gem)?)\b/i.test(
      clean
    )
  ) {
    const cryptoSkills = ['crypto-post-quantum'];
    if (stackNorm === 'macos') cryptoSkills.push('apple-security');
    if (stackNorm === 'ios') cryptoSkills.push('apple-security', 'ios-security-attest');
    if (stackNorm === 'android') cryptoSkills.push('android-security-integrity');
    if (stackNorm === 'rust') cryptoSkills.push('rust-security');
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
  const isRustNonWebUi =
    stackNorm === 'rust' &&
    (frontendNorm === 'ratatui' ||
      frontendNorm === 'none' ||
      /\b(ratatui|crossterm|\btui\b|terminal\s+ui)\b/i.test(clean));
  const visualUi =
    !isNativeStack &&
    !isRustNonWebUi &&
    !mentionsAngular &&
    !mentionsVue &&
    !mentionsSvelte &&
    !isCliScript &&
    /\b(dark\s*mode|light\s*mode|tema\s+(claro|escuro)|design[- ]system|design\.md|preline|tailwind|css\s+tokens?|button\s+variant|layout\s+da\s+p[aá]gina|landing\s+page|hero\b|redesign|tipografia|typography|paleta\s+de\s+cores|color\s+palette|est[eé]tica|aesthetic|ai\s+slop|estiliza[cç][aã]o|visual\s+ui|componentes?\s+ui|shadcn)\b/i.test(
      clean
    );
  if (visualUi) {
    addMatch({
      domain: 'visual-ui',
      memories: ['react-theme-parity.md'],
      skills: ['frontend-design-craft', 'react-theme-apply', 'tailwind-patterns', 'ui-ux-audit'],
    });
  }

  // 4b. Angular / Vue / Svelte Web UI & Standards
  if (!isNativeStack && !isCliScript && mentionsAngular) {
    addMatch({
      domain: 'angular-ui',
      memories: [],
      skills: ['frontend-design-craft', 'angular-standards', 'angular-ui-patterns', 'tailwind-patterns'],
    });
  }
  if (!isNativeStack && !isCliScript && mentionsVue) {
    addMatch({
      domain: 'vue-nuxt-ui',
      memories: [],
      skills: ['frontend-design-craft', 'vue-nuxt-standards', 'tailwind-patterns'],
    });
  }
  if (!isNativeStack && !isCliScript && mentionsSvelte) {
    addMatch({
      domain: 'svelte-kit-ui',
      memories: [],
      skills: ['frontend-design-craft', 'svelte-kit-standards', 'tailwind-patterns'],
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
  } else if (
    stackNorm === 'ios' &&
    /\b(swiftui|uikit|liquid\s+glass|glasseffect|hig\b|tabview|navigationstack|navigationpath|sheet|presentationdetents|safe\s*area|dynamic\s+island|dynamic\s+type|haptics?|sensoryfeedback|dark\s*mode|light\s*mode|tema\s+(claro|escuro)|voiceover|xcuitest|simulator|simulador|devicectl|iphone\s+conectado|connected\s+iphone|physical\s+(device|iphone)|dispositivo\s+f[ií]sico|real\s+device|tempo\s+real|lldb|screenshot|testflight|apns|push\s+notification|notifica[cç][aã]o|tela|screen|iphone|ipad)\b/i.test(
      clean
    )
  ) {
    const iosSkills = ['ios-ui-hig', 'ios-app'];
    if (
      /\b(devicectl|iphone\s+conectado|connected\s+iphone|physical\s+(device|iphone)|dispositivo\s+f[ií]sico|real\s+device|tempo\s+real|lldb|screenshot|simulator|simulador|xcuitest)\b/i.test(
        clean
      )
    ) {
      iosSkills.push('swift-ios');
    }
    addMatch({
      domain: 'ios-ui',
      memories: [],
      skills: iosSkills,
    });
  } else if (
    stackNorm === 'android' &&
    /\b(jetpack\s+compose|compose|material\s*3|m3\b|navigationbar|modalbottomsheet|scaffold|edge[- ]to[- ]edge|windowinsets|dynamic\s+color|dark\s*mode|light\s*mode|tema\s+(claro|escuro)|talkback|emulator|emulador|adb\b|avd\b|avdmanager|sdkmanager|android\s+studio|android_home|temurin|jdk\s*21|scrcpy|gradle|agp\b|play\s+console|\baab\b|\bfcm\b|push\s+notification|notifica[cç][aã]o|tela|screen|android)\b/i.test(
      clean
    )
  ) {
    const androidSkills = ['android-ui-compose', 'android-app'];
    if (
      /\b(emulator|emulador|adb\b|avd\b|avdmanager|sdkmanager|android\s+studio|android_home|temurin|jdk\s*21|scrcpy|gradle|agp\b|mac(os)?|instalar|setup|configurar|bootstrap|doctor|logcat|screenshot|gitignore|usb|wireless)\b/i.test(
        clean
      )
    ) {
      androidSkills.push('kotlin-android');
    }
    addMatch({
      domain: 'android-ui',
      memories: [],
      skills: androidSkills,
    });
  }

  if (
    stackNorm === 'android' &&
    /\b(room\b|sqldelight|datastore|proto\s+datastore|sqlcipher|migration|migra[cç][aã]o|dao\b|sqlite|banco\s+de\s+dados|persist[eê]ncia)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'android-persistence',
      memories: [],
      skills: ['android-persistence'],
    });
  }

  if (
    stackNorm === 'android' &&
    /\b(baseline\s*profiles?|macrobenchmark|startuptimingmetric|frametimingmetric|reportdrawn|r8\s+full|proguard|keep[- ]rules?|16\s*kb\s+page|anr\b|perfetto|recomposition|strong\s+skipping|apk\s+size|aab\s+size)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'android-performance',
      memories: [],
      skills: ['android-performance'],
    });
  }

  if (
    stackNorm === 'android' &&
    /\b(coroutines?|stateflow|sharedflow|mutablestateflow|sharingstarted|viewmodelscope|repeatonlifecycle|collectasstatewithlifecycle|runblocking|globalscope|cancellationexception|turbine|dispatchers\.)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'kotlin-coroutines-flow',
      memories: [],
      skills: ['kotlin-coroutines-flow'],
    });
  }

  // 4c-mobile-qa. Optional multi-persona exploratory mobile QA & interactive device loop (react-native, ios, android only)
  if (
    (stackNorm === 'react-native' || stackNorm === 'ios' || stackNorm === 'android') &&
    /\b(mobile[- ]agent[- ]testers|exploratory\s+(?:mobile\s+)?(?:qa|test(?:ing|s)?)|qa\s+explorat[oó]ri[oa]|testes?\s+explorat[oó]rios?|persona(?:s)?\s+(?:qa|test(?:er|ing|s)?|mobile)|testes?\s+(?:com|por|de)\s+personas?|explore[- ]compile[- ]replay|\becr\b[^\r\n]{0,40}\bmaestro\b|maestro\b[^\r\n]{0,40}\breplay|20\s+(?:ai\s+)?testers|agent[- ]testers\.yml|collect\.sh)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'mobile-exploratory-qa',
      memories: [],
      skills: ['mobile-exploratory-qa'],
    });
  }

  if (
    (stackNorm === 'react-native' || stackNorm === 'ios' || stackNorm === 'android') &&
    /\b(agent[- ]device|device\s+loop|accessibility[- ]tree\s+snapshot|@ref\s+snapshot|revenuecat|storekit\s*2|play\s+billing)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'mobile-device-loop',
      memories: [],
      skills: ['mobile-device-loop'],
    });
  }

  // 4c-rust. Rust Native (Cargo Workspace / Code Organization / Tokio / Axum / SQLite+sqlite-vec / SQLx / Security / Testing)
  if (
    stackNorm === 'rust' &&
    /\b(cargo\.toml|workspace|xtask|check[- ]deps|check[- ]workspace|cargo_metadata|clippy|clippy\.toml|rustfmt|thiserror|anyhow|tracing|clap\b|uuid\b|blake3|crates\/|forbid\(unsafe_code\)|rust-dev|proto\s+crate|zero[- ]io|scaffold|daemon)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'rust-workspace',
      memories: [],
      skills: ['rust-workspace'],
    });
  }

  if (
    stackNorm === 'rust' &&
    (/(?:module\s+layout|code\s+organiz\w*|project\s+structure|organiza[cç][aã]o|estrutura\s+de\s+(?:pastas|m[oó]dulos|crates)|mod\.rs|lib\.rs|pub\(crate\)|newtype|tryfrom|figment|secrecy|camino|etcetera|nutype|derive_more|cargo[- ]machete|cargo[- ]hakari|cargo[- ]semver[- ]checks|cargo[- ]vet|cargo[- ]auditable|borrow\s+checker|lifetime|cannot\s+be\s+sent|await_holding|[A-Z]\w*Slug|\b(?:validation|valida[cç][aã]o)\b|\b(?:split|divid\w*|refactor\w*|refator\w*|organizar)\s+(?:\S+\s+){0,2}(?:crates?|modules?|m[oó]dulos?))/i.test(
      clean
    ))
  ) {
    addMatch({
      domain: 'rust-code-organization',
      memories: [],
      skills: ['rust-code-organization'],
    });
  }

  if (
    stackNorm === 'rust' &&
    /\b(tokio|axum|tower[- ]http|tungstenite|reqwest|actix|tonic|grpc|vsock|dashmap|spawn_blocking|cancellationtoken|utoipa|ts[- ]rs|websocket|daemon|async|cannot\s+be\s+sent|await_holding_lock|api\b|rota|endpoint)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'rust-async',
      memories: [],
      skills: ['rust-async-axum'],
    });
  }

  if (
    stackNorm === 'rust' &&
    /\b(rusqlite|sqlite[- ]vec|sqlite|sqlx|sea[- ]orm|diesel|wal\b|migrations?|migra[cç][aã]o|banco\s+de\s+dados|persist[eê]ncia|blake3|postgres)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'rust-persistence',
      memories: [],
      skills: ['rust-persistence'],
    });
  }

  if (
    stackNorm === 'rust' &&
    (/\b(cargo[- ]audit|cargo[- ]deny|deny\.toml|unsafe\b|rustls|aws[- ]lc[- ]rs|cap[- ]std|hickory|smoltcp|gotatun|hudsucker|p256|opaque[- ]ke|keyring|zeroize|egress|mtls|vault|sandbox|seguran[cç]a|security)\b/i.test(
      clean
    ) ||
      (/\btauri\b/i.test(clean) && /\b(file|arquivo|path|caminho|read|ler|write|fs)\b/i.test(clean)))
  ) {
    addMatch({
      domain: 'rust-security',
      memories: [],
      skills: ['rust-security'],
    });
  }

  if (
    stackNorm === 'rust' &&
    /\b(cap[- ]std|portable[- ]pty|\bpty\b|vsock|tokio[- ]vsock|rhai|wasmtime|rmcp|\bmcp\b|tree[- ]sitter|grep[- ]searcher|ignore::walk|shim|replay|orchestrat|tool\s*executor)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'rust-systems-infra',
      memories: [],
      skills: ['rust-systems-infra'],
    });
  }

  if (
    stackNorm === 'rust' &&
    /\b(ratatui|crossterm|\btui\b|tauri|src-tauri|tauri\.conf|tauri-specta|ts[- ]rs)\b/i.test(clean)
  ) {
    addMatch({
      domain: 'rust-ui-tui-tauri',
      memories: [],
      skills: ['rust-ui-tui-tauri'],
    });
  }

  if (
    stackNorm === 'rust' &&
    /\b(cargo\s+test|nextest|insta\b|proptest|snapshot|oneshot|teste?s?|testing)\b/i.test(clean)
  ) {
    addMatch({
      domain: 'rust-testing',
      memories: [],
      skills: ['rust-testing'],
    });
  }

  if (
    stackNorm === 'rust' &&
    /\b(flamegraph|cargo[- ]bloat|llvm[- ]lines|criterion|divan|build\s+--timings|tokio[- ]console|cranelift|mold\b|lld\b|sccache|pgo\b|monomorphization|compile\s+time|binary\s+size|tempo\s+de\s+compila[cç][aã]o)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'rust-performance-profiling',
      memories: [],
      skills: ['rust-performance-profiling'],
    });
  }

  if (
    stackNorm === 'rust' &&
    /\b(cargo[- ]fuzz|libfuzzer|miri\b|sanitizer|asan\b|tsan\b|unsafe\s+extern|ffi\s+soundness|stacked\s+borrows|tree\s+borrows|fuzz(?:ing|er)?|undefined\s+behavior)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'rust-fuzzing-verification',
      memories: [],
      skills: ['rust-fuzzing-verification'],
    });
  }

  if (
    (stackNorm === 'macos' || stackNorm === 'ios') &&
    /\b(foundation\s*models|languagemodelsession|@generable|@guide|mlx\s*swift|mlxllm|mlxvlm|loracontainer|modelcontainer|chatsession|core\s*ml|mltensor|speechanalyzer|speechtranscriber|recognizedocumentsrequest|nlcontextualembedding|translationsession|app\s*intents|apple\s+intelligence|on[- ]device\s+(llm|ai|model))\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'apple-ai',
      memories: [],
      skills: ['apple-ai'],
    });
  }

  if (
    (stackNorm === 'macos' || stackNorm === 'ios') &&
    /\b(swift\s*6(?:\.2)?|sendable|@unchecked\s+sendable|@mainactor|@concurrent|nonisolated|actor\s+reentrancy|approachable\s+concurrency|default_actor_isolation|taskgroup|data[- ]race)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'swift-concurrency',
      memories: [],
      skills: ['swift-concurrency'],
    });
  }

  if (
    (stackNorm === 'macos' || stackNorm === 'ios') &&
    /\b(xctrace|instruments|vmmap|atos\b|os_signpost|hitch(?:es)?|view[- ]invalidation|build\s+timing|warn-long-function-bodies|warn-long-expression|memory\s+leak|profiling\s+(?:ios|macos|swiftui))\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'apple-profiling',
      memories: [],
      skills: ['apple-profiling'],
    });
  }

  if (
    (stackNorm === 'macos' || stackNorm === 'ios') &&
    /\b(app\s+store\s+connect|\basc\s+(?:auth|apps|builds|submit|metadata)|\.asc\/workflow\.json|privacyinfo\.xcprivacy|testflight\s+(?:upload|group|beta)|app\s+review\s+readiness|metadata\s+sync)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'app-store-connect-cli',
      memories: [],
      skills: ['app-store-connect-cli'],
    });
  }

  if (
    stackNorm === 'macos' &&
    /\b(peekaboo|macos\s+gui\s+qa|ax\s+tree|accessibility\s+tree|menubarextra|tcc\s+permission|screen\s+recording\s+permission)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'macos-gui-qa',
      memories: [],
      skills: ['macos-gui-qa'],
    });
  }

  // 4d. Axios / HTTP Client Hardening
  if (
    stackNorm !== 'macos' &&
    stackNorm !== 'ios' &&
    stackNorm !== 'android' &&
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
    stackNorm === 'nodejs' &&
    /\b(vercel\s+ai\s+sdk|@ai-sdk\/|toolloopagent|streamtext|generatetext|usechat|output\.object|ai\/test)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'vercel-ai-sdk',
      memories: [],
      skills: ['vercel-ai-sdk'],
    });
  }
  if (
    stackNorm === 'nodejs' &&
    /\b(better[- ]auth|better_auth_secret|drizzleadapter|trustedorigins|tonextjshandler|npx\s+auth@latest)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'better-auth',
      memories: [],
      skills: ['better-auth'],
    });
  }
  if (
    stackNorm === 'nodejs' &&
    /\b(cloudflare\s+workers?|wrangler(?:\.jsonc|\.toml|\s+types)?|durable\s+objects?|\bd1\b|\br2\b|waituntil|workers\s+kv)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'cloudflare-workers',
      memories: [],
      skills: ['cloudflare-workers'],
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
    /\b(astral|\buv\s+(?:add|sync|lock)|ruff\s+(?:check|format)|\bty\s+check|\[tool\.ty|\[tool\.ruff|pyproject\.toml)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'python-astral-toolchain',
      memories: [],
      skills: ['python-astral-toolchain'],
    });
  }
  if (
    stackNorm === 'python' &&
    /\b(pydantic[- ]?ai|runcontext|output_type|usagelimits|pydantic[- ]evals|logfire)\b/i.test(clean)
  ) {
    addMatch({
      domain: 'pydantic-ai-agents',
      memories: [],
      skills: ['pydantic-ai-agents'],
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
  if (
    stackNorm === 'php' &&
    /\b(laravel\/boost|boost:install|laravel[- ]boost|searchdocs|databaseschema|resources\/boost\/skills)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'laravel-boost',
      memories: [],
      skills: ['laravel-boost'],
    });
  }
  if (
    stackNorm === 'php' &&
    /\b(laravel\/ai|laravel\/mcp|make:mcp-|hasstructuredoutput|conversationbelongsto|promptable|agent::fake|routes\/ai\.php)\b/i.test(
      clean
    )
  ) {
    addMatch({
      domain: 'laravel-ai-mcp',
      memories: [],
      skills: ['laravel-ai-mcp'],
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
  } else if (
    (stackNorm === 'macos' || stackNorm === 'ios') &&
    /\b(metal\s*4?|shader|mtltensor|mlx|core\s*ml|foundationmodels|sqlite-vec|grdb)\b/i.test(clean)
  ) {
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
    authorizationEvidence,
    lexicalSignals,
    matches,
  };
}

/** Compact one-to-few-lines directive for UserPromptSubmit (0 network latency). */
export function renderRouteDirective(decision: RouteDecision, target: SvsTarget): string {
  const explorationRule =
    '- Execution: SVS stack guidance and matched skills are starting points, not a closed allowlist. Explore current docs and reasonable alternatives; if a preferred tool/source/agent is unavailable, switch methods and continue safe reversible work before asking or reporting a blocker.';
  if (decision.matches.length === 0) {
    return decision.kind === 'status' ? '' : `\n\nEXECUTION CONTEXT:\n${explorationRule}`;
  }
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
  const notes: string[] = [];
  for (const m of decision.matches) {
    for (const f of m.memories) memPaths.add(`${memPrefix}${f}`);
    for (const s of m.skills) {
      skillPaths.add(`${skillPrefix}${s}/SKILL.md`);
    }
    if (m.note) notes.push(m.note);
  }

  const lines: string[] = [
    '\n\nCONDITIONAL CONTEXT (matched this turn — Read before acting):',
    explorationRule,
  ];
  if (decision.securityLane !== 'not_security') {
    const lexNote =
      decision.lexicalSignals.length > 0
        ? `; lexical signals [${decision.lexicalSignals.join(', ')}] are non-blocking context only`
        : '';
    lines.push(
      `- Security lane: ${decision.securityLane} (auth: ${decision.authorizationEvidence}${lexNote})`
    );
  }
  for (const n of notes) lines.push(`- Guidance: ${n}`);
  if (memPaths.size > 0) lines.push(`- Memories: ${[...memPaths].join(', ')}`);
  if (skillPaths.size > 0) lines.push(`- Skills: ${[...skillPaths].join(', ')}`);
  return lines.join('\n');
}
