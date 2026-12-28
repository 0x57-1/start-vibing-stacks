#!/usr/bin/env node
// @sv-version: 1.42.0
/**
 * UserPromptSubmit Hook — Start Vibing Stacks
 *
 * Three responsibilities:
 *  1. Inject the per-stack workflow + project-standards context block.
 *  2. Multi-instance coordination: heartbeat the session, capture the title
 *     from the first prompt (matches `claude --resume`), drain the inbox so
 *     peer messages reach the user before this turn runs (unless the harness
 *     event cannot deliver context, e.g. Cursor `beforeSubmitPrompt`), and
 *     warn if active peers exist.
 *  3. Zero-latency local prompt router (`prompt-router.ts`) for negation-aware
 *     ship/status gating and on-demand conditional memory + skill loading.
 *
 * v1.42.0: Capture active wake-up endpoints (`CLAUDE_CODE_MESSAGING_SOCKET`, `leader.sock`)
 * opportunistically on UserPromptSubmit so already-running sessions gain live wake support.
 * v1.41.0: Preserve peer inbox & `needsPostCompactReinject` when `svs_can_deliver_context === false`
 * or `target === 'cursor'` (Cursor `beforeSubmitPrompt` cannot inject `additional_context`;
 * queued messages are now delivered losslessly on Cursor's next `postToolUse` / `sessionStart`).
 *
 * v1.29.0: Replaced remote jev-judge HTTP calls with deterministic zero-latency
 * `prompt-router.ts` (0 ms, no API key, no timeouts, routes conditional memories
 * on demand so Claude only loads ~10 critical memories at boot).
 * v1.28.0: Optional Jev judge (retired in 1.29.0).
 * v1.27.0: THEME APPLY — Common Button is variant/size, not a class-string API.
 * v1.26.0: Grok documenter same-pass Attention crumb (P&S if gotcha=).
 * v1.25.0: Grok ship = one documenter (why=/slug=). Stop-recovery Grok
 * does not demand domain-updater. Claude TASK WORKFLOW untouched.
 * v1.24.0: Grok-only light work turn (no TASK WORKFLOW essay). Dirty may
 * answer; claim-done still needs finalize. Claude/Kimi path unchanged.
 * v1.23.0: Grok natives tester/research-web/security-auditor/claude-md-compactor.
 * v1.22.0: Grok finalize — no svs-document first Read; background:true;
 * HEREDOC commit body; --push after C2 (not C1).
 * v1.21.0: Grok writer roles pin low (4.6 floor). Child Reads svs-document.
 * v1.20.0: Grok spawn — do not pass reasoning_effort (schema omit). Role pin + type hook.
 * v1.19.0: Grok spawn custom type + reasoning_effort low; richer native agents.
 * v1.18.0: Grok-native lean agents; no restamp spawn after docs commit.
 * v1.17.0: Grok spawn — short prompt, child Reads `.grok/agents/<name>.md`
 * (`general-purpose`, isolation none; no explore writer; do not paste the file).
 * v1.16.0: THEME APPLY (memory react-theme-parity 1.1 + skill react-theme-apply)
 * — CSS-first, check-theme-tokens, both modes; style-guide path if present.
 * v1.15.0: Historical WordPress plugin ops nudge (removed in later versions).
 * v1.14.0: Always refresh gitBranch from live HEAD; MAIN-ONLY ship nudge when
 * peers active or off main (memory multi-instance-main-only). SHIP NOW requires main.
 * v1.13.0: Historical content hygiene nudge (removed in later versions).
 * v1.12.0: SHIP NOW = SAFE SHIP (push+deploy) vs ATTENTION GATE (ask before
 * commit); workflow auth lasts until loop closes; full artifact inventory.
 * v1.11.0: STOP-RECOVERY nudges from lastStopKind (COMMIT-FIRST / FINALIZE-NOW /
 * COMPACT-NOW); CLAUDE.md soft-cap 36k warn; memories quality-gate-before-push,
 * cdn-asset-deploy-verify, oauth-integration-preflight.
 * v1.10.1: FINALIZE nudge only when in-project source was touched.
 * v1.10.0: Prompt kind `status`|`ship`|`work` + SHIP NOW.
 * v1.9.0: VERIFY-EVIDENCE + MULTI-PART EXECUTE nudges (memory verify-before-claim)
 * when prompt asks for review/security/audit or lists multiple || parts — block
 * memory-only answers and “which first?” evasion.
 * v1.8.2: FINALIZE order = scope commit → documenter → domain-updater → docs commit
 * (was inverted; matches Claude + skill svs-finalize).
 * v1.8.1: peer coordination points at /svs-peers (Claude native /peers = ListAgents).
 * v1.8.0: THEME PARITY nudge for React UI projects (memory react-theme-parity)
 * when prompt/session involves .jsx/.tsx — discover theme or sibling CSS; validate
 * before done (long-session design drift).
 * v1.7.0: when filesTouched includes source, inject FINALIZE CHAIN (svs-finalize)
 * so Kimi/Grok cannot “forget” documenter → domain-updater.
 * v1.6.0: re-tag `target` + native session paths on heartbeat (Kimi/Grok parity).
 * v1.5.0: Cursor Opened-changes / Save-file prompts = IDE buffer sync (memory
 * cursor-ide-edit-sync); optional settings.local.example for acceptEdits/bypass.
 * v1.4.0: after commit/push, verify GitHub Actions (gh run list/watch) before
 * claiming deploy success — memory post-push-ci-verification + commit-manager 5.5.
 * v1.3.0: workflow adds dead-code hygiene step (skill `dead-code-hygiene`) between
 * WORK and quality gates — remove inert legacy paths before commit.
 * v1.2.0: workflow guidance now points at `## Recent Changes` (append-only LIFO)
 * instead of `## Last Change` (overwritten). Aligned with `commit-manager` v3.0.0
 * and `domain-updater` v3.0.0 — multi-instance safe.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  ACTIVE_MS,
  ageMs,
  detectSvsTarget,
  drainInbox,
  ensureStateDirs,
  extractTitle,
  formatPeer,
  getGitBranch,
  getProjectDir,
  getStateDir,
  filterProjectPaths,
  heartbeat,
  listPeerSessions,
  readRecentHandoffs,
  readSession,
  readStdinJson,
  resolveNativeSessionMeta,
  shortId,
  truncate,
  type InboxMessage,
  type PromptKind,
  type SessionRecord,
  type StopKind,
  type SvsTarget,
} from './_state.js';
import {
  isSecurityPrompt,
  renderRouteDirective,
  routePrompt,
  type RouteDecision,
} from './prompt-router.js';
import { buildPostCompactRestore } from './_brain.js';
import { detectCurrentWakeMeta } from './_wake.js';
import {
  classifyWorkflowEligibility,
  promptExplicitlyRequestsWorkflow,
} from './workflow-guard.js';

const CLAUDE_MD_SOFT = 36000;

const PROJECT_DIR = getProjectDir();
const ACTIVE_PROJECT = join(PROJECT_DIR, '.claude', 'config', 'active-project.json');
const STANDARDS_REVIEW = join(PROJECT_DIR, '.claude', 'config', 'standards-review.json');

let stackName = 'Unknown';
let frontendName = '';
let qualityCmd = 'Run quality gates';
try {
  if (existsSync(ACTIVE_PROJECT)) {
    const config = JSON.parse(readFileSync(ACTIVE_PROJECT, 'utf8'));
    stackName = config.stack || 'Unknown';
    frontendName = config.frontend || '';
    const stackConfig = join(PROJECT_DIR, '.claude', 'config', 'quality-gates.json');
    if (existsSync(stackConfig)) {
      const gates = JSON.parse(readFileSync(stackConfig, 'utf8'));
      qualityCmd = gates.runAll || qualityCmd;
    }
  }
} catch {}

interface ReviewFile {
  status: string;
  sources?: string[];
  patterns?: { category: string; name: string }[];
}

let standardsContext = '';
try {
  if (!existsSync(STANDARDS_REVIEW)) {
    standardsContext =
      `\n\nSTANDARDS REVIEW NEEDED: No standards-review.json found. ` +
      `This project may have existing coding standards (.cursorrules, composer.json configs). ` +
      `Ask the user: "I noticed this project hasn't been scanned for existing standards. ` +
      `Would you like me to review your codebase patterns and adapt my behavior, ` +
      `or should I use the default standards?"`;
  } else {
    const review: ReviewFile = JSON.parse(readFileSync(STANDARDS_REVIEW, 'utf8'));
    if (review.status === 'adapted' && review.patterns && review.patterns.length > 0) {
      const patternList = review.patterns.map(p => `- [${p.category}] ${p.name}`).join('\n');
      standardsContext =
        `\n\nPROJECT STANDARDS (scanned from ${(review.sources || []).join(', ')}):\n${patternList}\n` +
        `Follow these project-specific patterns. They take priority over generic defaults.`;
    }
  }
} catch {}

function formatInbox(m: InboxMessage): string {
  const from = m.fromTitle ? `${shortId(m.fromSessionId)} "${m.fromTitle}"` : shortId(m.fromSessionId);
  return `  [${m.ts}] from ${from}: ${m.message}`;
}

function buildPeersBlock(
  stateDir: string,
  sessionId: string,
  prompt: string,
  promptKind: PromptKind,
  target: SvsTarget,
  canDeliverContext: boolean
): string {
  ensureStateDirs(stateDir);

  // Heartbeat + capture title on first prompt of the session.
  const existing = readSession(stateDir, sessionId);
  const native = resolveNativeSessionMeta(PROJECT_DIR, sessionId, target);
  const titleNeeded = !existing || !existing.title || existing.title === '(untitled)';
  const title = titleNeeded
    ? native.title || extractTitle(existing?.transcriptPath || native.transcriptPath, prompt)
    : existing!.title;

  // Always refresh from live HEAD — cached gitBranch goes stale after peer checkout -b.
  const branch = getGitBranch(PROJECT_DIR) || existing?.gitBranch;

  const needsCompactRestore = Boolean(existing?.needsPostCompactReinject);
  const wakeMeta = detectCurrentWakeMeta(existing?.target || target);
  heartbeat(stateDir, sessionId, 'UserPromptSubmit', {
    title,
    cwd: PROJECT_DIR,
    gitBranch: branch,
    target: existing?.target || target,
    nativeSessionDir: existing?.nativeSessionDir || native.nativeSessionDir,
    transcriptPath: existing?.transcriptPath || native.transcriptPath,
    ...wakeMeta,
    lastPromptKind: promptKind,
    lastPromptAllowsWorkflow: promptExplicitlyRequestsWorkflow(prompt),
    lastPromptWorkflowMode: classifyWorkflowEligibility(prompt),
    workflowCountThisTurn: 0,
    ...(needsCompactRestore && canDeliverContext ? { needsPostCompactReinject: false } : {}),
  });

  // When the harness event cannot inject context into the agent (e.g. Cursor `beforeSubmitPrompt`),
  // leave inbox messages and `needsPostCompactReinject` intact so `postToolUse` / `sessionStart`
  // delivers them losslessly instead of draining and dropping them.
  if (!canDeliverContext) {
    return '';
  }

  const peers: SessionRecord[] = listPeerSessions(stateDir, sessionId);
  const inbox = drainInbox(stateDir, sessionId);

  const parts: string[] = [];
  if (needsCompactRestore) {
    parts.push(
      buildPostCompactRestore(PROJECT_DIR, {
        branch,
        target: existing?.target || target,
        sessionShort: shortId(sessionId),
        filesTouched: filterProjectPaths(existing?.filesTouched || [], PROJECT_DIR),
        compactCount: existing?.compactCount,
      })
    );
  }
  if (peers.length > 0) {
    const activeCount = peers.filter(p => ageMs(p.lastSeenAt) < ACTIVE_MS).length;
    parts.push('');
    parts.push(`PEER INSTANCES IN THIS PROJECT (${peers.length}, ${activeCount} active):`);
    for (const p of peers) parts.push(`  - ${formatPeer(p)}`);
    if (activeCount > 0) {
      parts.push(
        '  ! Edit/Write of files an active peer just touched will be BLOCKED. ' +
          'Use `/svs-peers` → peers.ts notify (Claude native /peers is ListAgents/SendMessage).'
      );
      parts.push(
        '  ! SHARED CWD = ONE HEAD (memory: multi-instance-main-only): do NOT `git checkout -b` — ' +
          'it moves every peer. Stay on main; commit+push versioned deploys from main only. ' +
          'Parallel long features → `git worktree add` (separate cwd).'
      );
    }
  }

  // Live branch gate (Stop already blocks off-main; ship must not push feature branches).
  {
    const live = getGitBranch(PROJECT_DIR);
    if (live && live !== 'main' && live !== 'master') {
      parts.push('');
      parts.push(`MAIN-ONLY SHIP (memory: multi-instance-main-only) — HEAD is '${live}', not main:`);
      parts.push('  - FORBIDDEN: git push / scope --push / deploy / republish from this branch.');
      parts.push('  - Fix: git checkout main (merge feature first if yours), then ship from main.');
      parts.push('  - scope --push hard-refuses non-main unless --allow-non-main-push.');
    }
  }

  if (inbox.length > 0) {
    parts.push('');
    parts.push(`INBOX (${inbox.length} message${inbox.length === 1 ? '' : 's'} from peers — surface to the user):`);
    for (const m of inbox) parts.push(formatInbox(m));
  }

  // Surface very recent peer handoffs (last 10 min) so active cross-model turns see peer commits/skill syncs.
  const freshHandoffs = readRecentHandoffs(stateDir, 5).filter(
    (h) => h.sessionId !== sessionId && h.ts && ageMs(h.ts) <= 10 * 60 * 1000
  );
  if (freshHandoffs.length > 0) {
    parts.push('');
    parts.push(`RECENT PEER HANDOFFS (last 10m):`);
    for (const h of freshHandoffs.slice(0, 3)) {
      const tgt = h.target || 'session';
      const sha = h.sha ? ` (${h.sha})` : '';
      parts.push(`  - [${tgt}] ${h.kind}${sha}: ${h.summary}`);
    }
  }

  // Status checks must stay light — do not pile finalize onto "foi publicado?".
  if (promptKind === 'status') return parts.join('\n');

  const touched = filterProjectPaths(
    readSession(stateDir, sessionId)?.filesTouched || existing?.filesTouched || [],
    PROJECT_DIR
  );
  const hasSource = touched.some((f) =>
    /\.(ts|tsx|js|jsx|mjs|cjs|php|py|go|rs|vue|svelte)$/i.test(f)
  );
  if (hasSource && target !== 'grok') {
    parts.push('');
    parts.push('FINALIZE CHAIN REQUIRED (source edits — skill svs-finalize; same order as Claude):');
    parts.push('  1. commit-manager → scope.ts commit HEREDOC "<type>: <code>"  (never git add -A; no --push yet)');
    parts.push('  2. documenter → domains + _index.json');
    parts.push('  3. domain-updater → PREPEND CLAUDE.md ## Recent Changes');
    parts.push('  4. If docs dirty → scope.ts commit HEREDOC "docs: …" --push on main');
    parts.push('  Grok: spawn subagent_type documenter|domain-updater, capability_mode all, background true, isolation none. Do NOT pass reasoning_effort. Writer roles pin low. SHORT prompt (HEAD+files+what shipped). Do not paste. Do not tell child to Read svs-document/AGENTS.md first. Do not poll in the same turn if the user has a next question. Do not restamp after docs:. Not explore/plan as documenter.');
    parts.push('  Kimi: Read .claude/agents/<name>.md and execute inline.');
    parts.push('  FORBIDDEN: push C1 before documenter; subject-only git message when why is non-obvious; claim done while ahead of origin; skip domain-updater; trust child “done” without jq/rg verify. Stop BLOCKS if stale.');
  }

  return parts.join('\n');
}

const UI_PROMPT_RE =
  /\b(page|pages|layout|component|ui|ux|theme|tema|moon|tailwind|css|jsx|tsx|inertia|react|frontend|modal|sidebar|dashboard|STYLES|dark\s*mode|preline|shadcn|tabela|contraste|hover|style\s*guide)\b/i;
const REACT_UI_FILE_RE = /\.(jsx|tsx)$/i;
const THEME_CSS_FILE_RE = /(?:themes\/.+\.css|\.css)$/i;

function projectHasReactUi(projectDir: string): boolean {
  const markers = [
    join(projectDir, 'resources', 'js'),
    join(projectDir, 'resources', 'css', 'themes'),
    join(projectDir, 'resources', 'css', 'app.css'),
  ];
  if (markers.some((p) => existsSync(p))) return true;
  try {
    const pkgPath = join(projectDir, 'package.json');
    if (!existsSync(pkgPath)) return false;
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const hasReact = Boolean(deps['react']);
    const hasUiStack = Boolean(
      deps['@inertiajs/react'] ||
        deps['@inertiajs/vue3'] ||
        deps['vite'] ||
        deps['next'] ||
        deps['tailwindcss']
    );
    return hasReact && hasUiStack;
  } catch {
    return false;
  }
}

function buildThemeParityBlock(
  projectDir: string,
  prompt: string,
  touched: string[]
): string {
  if (!projectHasReactUi(projectDir)) return '';
  const touchedUi = touched.some((f) => REACT_UI_FILE_RE.test(f) || THEME_CSS_FILE_RE.test(f));
  const promptUi = UI_PROMPT_RE.test(prompt);
  if (!touchedUi && !promptUi) return '';

  const hasThemes = existsSync(join(projectDir, 'resources', 'css', 'themes'));
  const hasGuide = existsSync(join(projectDir, 'docs', 'design', 'style-guide'));
  const themeHint = hasThemes
    ? 'CSS-FIRST: patch theme.css + moon (or active theme) BOTH blocks + @theme inline before any JSX token migrate.'
    : 'No themes/ folder — copy class patterns from 1–2 sibling pages. Do not invent a palette.';
  const guideHint = hasGuide
    ? '\n  Style guide present: follow `docs/design/style-guide/` recipes (guide wins; grep wins on counts).'
    : '';

  return (
    `\n\nTHEME APPLY (memory: react-theme-parity 1.1 + skill react-theme-apply):\n` +
    `  1. ${themeHint}${guideHint}\n` +
    `  2. Order: CSS truth → Common/shell → <Button variant size> (jsx; recipes in uiStyles.js) → pages. Parents pass role, not style. No new UI lib.\n` +
    `  3. LAWS: no dark: on semantic tokens; no text-white on bg-primary; no invented tokens;\n` +
    `     hover must differ from parent surface; tables opaque; extract JS ⇒ rg every old ident.\n` +
    `  4. BEFORE done: \`node scripts/check-theme-tokens.mjs\` (and DesignSystemGuard if the project has it).\n` +
    `  5. Prove LIGHT and DARK (toggle or computed style). curl UA must be a browser (CF 520 ≠ down).`
  );
}

/** Review / audit / “is it correct?” — must re-open code this turn. */
const VERIFY_PROMPT_RE =
  /\b(revis[aã]o|revisar|review|audit|auditoria|verif(?:y|ique|icar)|adversarial|seguran[cç]a|security|owasp|deep\s*dive|an[aá]lise\s+profunda|est[aá]\s+tudo\s+correto|n[aã]o\s+passar\s+nada|confirme|validate)\b/i;

/** Multi-part user asks — execute all; do not pick one and ask which first. */
const MULTI_PART_RE =
  /\|\||outra\s+coisa|e\s+tamb[eé]m|fa[cç]a\s+o\s+que\s+pedi|voc[eê]\s+(s[oó]\s+)?ignorou|al[eé]m\s+diss[oa]/i;

const CHANGE_VERB_RE =
  /\b(renomear|rename|mudar|alterar|implementar|ligar|ativar|criar|remover|fix|deploy)\b/i;

/** Status / CI / “was it published?” — keep UPS light. */
const STATUS_PROMPT_RE =
  /\b(veja\s+se|foi\s+publicado|was\s+it\s+(published|deployed)|check\s+(if|whether|deploy|ci|prod|status)|est[aá]\s+(no|em|na)\s+(prod|produção|cdn|origin)|acompanhe|watch\s+(ci|deploy|actions)|gh\s+run|j[aá]\s+(subi|publicou|deploy)|ainda\s+n[aã]o\s+(subiu|publicou)|local\s+vs\s+origin)\b/i;

/** Urgent ship / push / republish — execute, do not wait. */
const SHIP_PROMPT_RE =
  /\b(git\s+push|push\s+origin|publique|publicar|urgente|produ[cç][aã]o|republish|republique|deploy\s+agora|ship\s+it|mande\s+(pro|para)\s+(prod|main)|commite,?\s+acompanhe|problema\s+urgente)\b/i;

function classifyPrompt(prompt: string): PromptKind {
  if (SHIP_PROMPT_RE.test(prompt)) return 'ship';
  if (STATUS_PROMPT_RE.test(prompt) && !CHANGE_VERB_RE.test(prompt)) return 'status';
  if (STATUS_PROMPT_RE.test(prompt) && prompt.trim().length < 100) return 'status';
  return 'work';
}

function shipNowBody(): string {
  return (
    `\n\nSHIP NOW (memory: execute-ship-ops v1.3) — classify then act:\n` +
    `  SAFE SHIP (on main/master, scoped, no secrets, tests OK, deploy targets known, matches user ask):\n` +
    `    1. Commit via scope.ts → \`git push origin main\` immediately — FORBIDDEN: “push is your job” / re-asking.\n` +
    `    2. \`gh run list/watch\` (post-push-ci-verification).\n` +
    `    3. Run EVERY republish op for touched/named artifacts.\n` +
    `    4. Live curl/marker proof (cdn-asset-deploy-verify). Workflow auth lasts until this loop closes.\n` +
    `  ATTENTION GATE (off main, secrets, destructive migration, peer file conflict, tests red, unclear blast, incomplete deploy inventory):\n` +
    `    Do NOT commit/push. Ask the user with: Risk / Evidence / Options (proceed | fix first | abort).\n` +
    `    Off main / peer created a feature branch in shared cwd → checkout main first (memory multi-instance-main-only).\n` +
    `    FORBIDDEN: fake Attention for generic caution or multi-instance lore without a real conflict.`
  );
}

function attentionShipBody(): string {
  return (
    `\n\nSHIP ATTENTION (JEV): the prompt asked to ship and said tests, typecheck, or the build are failing.\n` +
    `  Do NOT commit/push. Ask the user with: Risk / Evidence / Options (proceed | fix first | abort).\n` +
    `  Off main / peer feature branch in a shared cwd → checkout main first.`
  );
}

function buildShipNowBlock(prompt: string): string {
  if (!SHIP_PROMPT_RE.test(prompt)) return '';
  return shipNowBody();
}

function buildStatusOnlyMessage(peersBlock: string, recoveryBlock: string): string {
  return (
    `STATUS CHECK (memory: execute-ship-ops) — light turn:\n` +
    `  - Answer with git/gh/curl only. Do NOT start finalize, CLAUDE.md updates, UI agents, or Playwright.\n` +
    `  - If local is ahead of origin, say so with SHAs — do not invent “waiting for you” when the user asked to ship.\n` +
    `  - Stop soft-passes finalize debt on status turns; finish documenter later on a work/ship turn.` +
    recoveryBlock +
    peersBlock
  );
}

function buildStopRecoveryBlock(
  lastStopKind: StopKind | undefined,
  claudeChars: number,
  target: string = 'claude'
): string {
  const parts: string[] = [];
  if (lastStopKind === 'dirty') {
    if (target === 'grok') {
      parts.push(
        '',
        'STOP-RECOVERY — dirty session files (Grok):',
        '  You MAY answer the user while dirty. Do not claim done / ship / Stop-approve yet.',
        '  When shipping: scope.ts status → commit HEREDOC (never git add -A).'
      );
    } else {
      parts.push(
        '',
        'STOP-RECOVERY — COMMIT-FIRST (memory: execute-ship-ops):',
        '  Last Stop BLOCKED on uncommitted session files. BEFORE anything else:',
        '  1. npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" status',
        '  2. npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" commit "<type>: <summary>"',
        '  3. Re-Stop. FORBIDDEN: answering the user while session files stay dirty.'
      );
    }
  } else if (lastStopKind === 'finalize') {
    if (target === 'grok') {
      parts.push(
        '',
        'STOP-RECOVERY — docs debt (Grok):',
        '  Source edits still need ONE documenter (why= slug= gotcha= if any; domains + RC + Attention).',
        '  Do not spawn domain-updater unless a leftover gotcha remains. Ship-time, not mid-chat.'
      );
    } else {
      parts.push(
        '',
        'STOP-RECOVERY — FINALIZE-NOW (skill: svs-finalize):',
        '  Last Stop found source edits without documenter → domain-updater.',
        '  Run that chain THIS turn (or after commit if still dirty). Do not re-Stop hoping it passes.'
      );
    }
  } else if (lastStopKind === 'size' || claudeChars > CLAUDE_MD_SOFT) {
    parts.push(
      '',
      `STOP-RECOVERY — COMPACT-NOW: CLAUDE.md is ${claudeChars || '?'} chars (soft ${CLAUDE_MD_SOFT} / hard 40000).`,
      '  Run claude-md-compactor BEFORE domain-updater prepends another Recent Changes entry.'
    );
  } else if (lastStopKind === 'branch') {
    parts.push(
      '',
      'STOP-RECOVERY — merge feature branch to main, then push (never leave Stop blocked on branch).'
    );
  }
  return parts.join('\n');
}

function claudeMdCharCount(projectDir: string): number {
  try {
    const p = join(projectDir, 'CLAUDE.md');
    if (!existsSync(p)) return 0;
    return readFileSync(p, 'utf8').length;
  } catch {
    return 0;
  }
}

function buildVerifyEvidenceBlock(prompt: string): string {
  const securityAsked =
    isSecurityPrompt(prompt) ||
    /\b(seguran[cç]a|security|adversarial|owasp|n[aã]o\s+passar\s+nada)\b/i.test(prompt);
  if (!VERIFY_PROMPT_RE.test(prompt) && !securityAsked) return '';

  const lines = [
    '',
    'VERIFY-EVIDENCE REQUIRED (memory: verify-before-claim) — do NOT answer from prior-turn memory:',
    '  1. BEFORE any ✅/❌ table: fresh Read/Grep/Bash on the LIVE tree for each claim.',
    '  2. Cite file paths (line ranges when useful). No open this turn → no ✅ for that step.',
    '  3. FORBIDDEN: memory-only reviews, “sólido” without paths, skipping tools to save tokens.',
  ];
  if (securityAsked) {
    lines.push(
      '  4. SECURITY/ADVERSARIAL: walk trust boundaries (tenant, authz, artifact create/update/DELETE/orphan,',
      '     injection, secret exposure). Severity + fix. Read .claude/memories/security-contextual-calibration.md,',
      '     .claude/memories/defensive-security-review.md, and .claude/skills/security-assessment-ops/SKILL.md.',
      '     Evaluate the concrete action and scope — never refuse based on isolated lexical terms alone.'
    );
  }
  return lines.join('\n');
}

function buildMultiPartExecuteBlock(prompt: string): string {
  const hasPipeParts = /\|\|/.test(prompt);
  const hasMultiSignal = MULTI_PART_RE.test(prompt);
  if (!hasPipeParts && !hasMultiSignal) return '';

  const changeHint = CHANGE_VERB_RE.test(prompt)
    ? `\n  - Analysis-only is incomplete when the user also asked to rename/change/implement.`
    : '';

  return (
    `\n\nMULTI-PART EXECUTE (memory: verify-before-claim):\n` +
    `  - Parse EVERY part of this prompt into todos (analysis AND change verbs).\n` +
    `  - Execute all parts this session — FORBIDDEN: “renderer first or rename?” when both were ordered.` +
    changeHint
  );
}

async function main(): Promise<void> {
  const hookInput = await readStdinJson(1500);
  const prompt: string =
    hookInput.user_prompt || hookInput.prompt || hookInput.userPrompt || '';
  if (!prompt.trim()) {
    console.log(JSON.stringify({ continue: true }));
    process.exit(0);
  }

  const today = new Date().toISOString().split('T')[0];
  const promptKind = classifyPrompt(prompt);
  const claudeChars = claudeMdCharCount(PROJECT_DIR);

  const target = detectSvsTarget(hookInput);
  const canDeliverContext = hookInput.svs_can_deliver_context !== false && target !== 'cursor';

  let peersBlock = '';
  let touchedFiles: string[] = [];
  let lastStopKind: StopKind | undefined;
  const sessionId: string | undefined = hookInput.session_id || hookInput.sessionId;
  if (sessionId) {
    const stateDir = getStateDir(PROJECT_DIR);
    try {
      peersBlock = buildPeersBlock(
        stateDir,
        sessionId,
        prompt,
        promptKind,
        target,
        canDeliverContext
      );
      const sess = readSession(stateDir, sessionId);
      touchedFiles = sess?.filesTouched || [];
      lastStopKind = sess?.lastStopKind;
    } catch {
      peersBlock = '';
    }
  }

  const recoveryBlock = buildStopRecoveryBlock(lastStopKind, claudeChars, target);

  // Dirty recovery wins even on status prompts — commit before CI narration.
  // Grok: status stays light even when dirty (answering is allowed).
  if (promptKind === 'status' && (target === 'grok' || lastStopKind !== 'dirty')) {
    console.log(
      JSON.stringify({
        continue: true,
        systemMessage: buildStatusOnlyMessage(peersBlock, recoveryBlock),
      })
    );
    process.exit(0);
  }

  let themeParityBlock = '';
  try {
    themeParityBlock = buildThemeParityBlock(PROJECT_DIR, prompt, touchedFiles);
  } catch {
    themeParityBlock = '';
  }

  let verifyBlock = '';
  let multiPartBlock = '';
  let shipBlock = '';
  try {
    verifyBlock = buildVerifyEvidenceBlock(prompt);
    multiPartBlock = buildMultiPartExecuteBlock(prompt);
    shipBlock = buildShipNowBlock(prompt);
  } catch {
    verifyBlock = '';
    multiPartBlock = '';
    shipBlock = '';
  }

  // Zero-latency local prompt router: negation-aware ship/status + conditional memories/skills.
  let decision: RouteDecision | null = null;
  try {
    decision = routePrompt(prompt, stackName, frontendName);
  } catch {
    decision = null;
  }
  if (decision && !decision.visualUi) themeParityBlock = '';
  if (decision?.gate === 'do_not_ship') shipBlock = '';
  else if (decision?.gate === 'attention') shipBlock = attentionShipBody();
  else if (decision?.gate === 'safe_ship' && !shipBlock) shipBlock = shipNowBody();

  const routeBlock = decision ? renderRouteDirective(decision, target) : '';

  if (decision?.kind === 'status' && (target === 'grok' || lastStopKind !== 'dirty')) {
    console.log(
      JSON.stringify({
        continue: true,
        systemMessage: buildStatusOnlyMessage(peersBlock, recoveryBlock) + routeBlock,
      })
    );
    process.exit(0);
  }

  // Codex CLI & Cursor — concise native workflow (AGENTS.md + .agents/skills/ + scoped commits).
  if (target === 'codex' || target === 'cursor') {
    const label = target === 'codex' ? 'CODEX' : 'CURSOR';
    const systemMessage =
      `${label} WORKFLOW (Stack: ${stackName}): Follow AGENTS.md + .agents/skills/. ` +
      `Planning + exploration: SVS defaults are not a closed stack; compare reasonable alternatives and switch tools/sources when needed. Research and local reversible prototypes need no approval. Ask ONE confirmation ONLY before high-impact/destructive execution or a genuine decision-changing ambiguity; otherwise replan, self-validate, and keep moving. ` +
      `Quality gates: ${qualityCmd}. ` +
      `Multi-instance safe: NEVER \`git add -A\` — commit only this session's files via ` +
      `\`npx tsx .claude/hooks/scope.ts commit "<type>: <summary>"\` and PREPEND a \`### ${today} · <branch> · <ver>\` entry under \`CLAUDE.md ## Recent Changes\` after source edits.` +
      recoveryBlock +
      peersBlock +
      themeParityBlock +
      verifyBlock +
      multiPartBlock +
      shipBlock +
      routeBlock;
    console.log(JSON.stringify({ continue: true, systemMessage }));
    process.exit(0);
  }

  // Grok only — Claude/Kimi keep the TASK WORKFLOW essay below unchanged.
  if (target === 'grok') {
    const grokMode =
      decision?.gate === 'attention'
        ? 'attention'
        : decision?.gate === 'do_not_ship'
          ? 'work'
          : decision?.gate === 'safe_ship'
            ? 'ship'
            : promptKind === 'ship'
              ? 'ship'
              : 'work';
    const head =
      grokMode === 'ship'
        ? `GROK SHIP (Stack: ${stackName}): C1 HEREDOC (no --push) → ONE documenter (why= slug= gotcha= if any; stamps codebase-knowledge + RC + one Attention crumb). Do not spawn domain-updater. Do not say Read svs-document. Parent-inline if ≤5 files. C2 --push on main. Never git add -A.`
        : grokMode === 'attention'
          ? `GROK ATTENTION (Stack: ${stackName}): do NOT commit or push. Tests, typecheck, or the build were described as failing. Ask Risk / Evidence / Options (proceed | fix first | abort). Dirty tree is OK — answer the user.`
          : `GROK WORK (Stack: ${stackName}): do the asked work. Keep tracking lightweight. Read only the context needed, then explore beyond SVS defaults when useful; missing tools/sources/agents mean switch methods, not stop. Research and local reversible prototypes need no approval. Ask confirmation ONLY before high-impact/destructive execution or a genuine decision-changing ambiguity; otherwise replan and self-validate autonomously. Do not finalize unless asked to commit/ship. Dirty tree is OK — answer the user. Claim-done / Stop still need svs-finalize.`;
    const systemMessage =
      head +
      recoveryBlock +
      peersBlock +
      themeParityBlock +
      verifyBlock +
      multiPartBlock +
      shipBlock +
      routeBlock;
    console.log(JSON.stringify({ continue: true, systemMessage }));
    process.exit(0);
  }

  const systemMessage = `TASK WORKFLOW (Stack: ${stackName}):

0. READ both CLAUDE.md and .claude/config/active-project.json before changes.

1. PLAN + EXPLORE, CALIBRATED TO IMPACT (memory: autonomous-planning):
   - SVS stacks, skills, and preferred tools are defaults, not a closed allowlist. Compare reasonable alternatives using the real repo and current docs.
   - Research, read-only investigation, local reversible prototypes, and clear small/medium tasks need no confirmation.
   - Ask ONE upfront confirmation only before high-impact/destructive execution or a genuine decision-changing ambiguity; then execute end-to-end.
   - Missing tools/sources/agents, stale caches, and tactical errors trigger a method change or local fallback, not abandonment. Replan and continue autonomously while contract and risk stay unchanged.

2. WORK DIRECTLY BY DEFAULT — answer questions/guides directly (0 subagents, 0 Workflow) and edit 1–5 files / docs / plans inline with Read/Edit/Bash. Include "Update CLAUDE.md" as final task on source edits.
   - Hybrid Workflow (\`ultracode: false\`, enforced by workflow-guard v1.1): NEVER launch \`Workflow\` for Q&A, guides, short replies, or \`.md\`/plan-only updates. For genuinely large multi-module coding, post-plan execution, explicit user opt-in, or \`/effort ultracode\`, you MAY use 1 lean \`Workflow\`/turn with ≤ 2 phases and explicit \`model\` + \`effort\` on every \`agent()\` (memory: model-split v2.2 — default \`claude-sonnet-5-5\`: \`low\` for reads/ops; \`medium\`/\`high\` + inherited \`claude-opus-5-5\` advisor for simple-to-complex implementation; reserve \`claude-opus-5-5\` \`high\` without advisor for frontier architecture, security VETO, or high-risk edits).

3. DEAD-CODE HYGIENE — after replacements/refactors, delete unused legacy/inert paths
   in the same change (skill: dead-code-hygiene). Evidence via grep + typecheck/tests;
   do not leave // LEGACY stubs. On /fix: only code made unreachable by this fix.

4. Run quality gates: ${qualityCmd}

5. COMMIT via commit-manager (v3.4.0+: scope.ts; tests before push — veto if red). Classify SAFE SHIP vs ATTENTION GATE (execute-ship-ops v1.3 + multi-instance-main-only): SAFE only on main/master → push+watch+every deploy artifact; ATTENTION if off main / peer checkout risk / other risks. scope --push refuses non-main. After push: post-push-ci-verification + cdn-asset-deploy-verify.

5b. IDE SYNC — if Cursor shows "Opened changes / Save file to continue" during edits, that is buffer sync (not Bypass failure). Ask user to save or allow-all once; re-Read; see memory cursor-ide-edit-sync + .claude/settings.local.example.json.

5c. OAuth / third-party redirect setup — verify redirect_uri + client secrets against the live console BEFORE claiming the plan is ready (memory: oauth-integration-preflight).

6. UPDATE CLAUDE.md:
   a. PREPEND a new entry under "## Recent Changes" — heading exactly:
      "### ${today} · <branch> · <version-or-tag>" followed by 1-4 plain-text lines.
      Append-only LIFO; cap 10 (drop ONLY the oldest if exceeded). Multi-instance safe.
      If CLAUDE.md > ${CLAUDE_MD_SOFT} chars, run claude-md-compactor FIRST.
   b. Update ALL affected rule/flow sections (Critical Rules, FORBIDDEN, NRY) when the change
      modifies how the project works.

7. Run stop-validator before finishing.${recoveryBlock}${standardsContext}${peersBlock}${themeParityBlock}${verifyBlock}${multiPartBlock}${shipBlock}${routeBlock}`;

  console.log(JSON.stringify({ continue: true, systemMessage }));
  process.exit(0);
}

main().catch(() => {
  console.log(JSON.stringify({ continue: true }));
  process.exit(0);
});

void truncate;
