/**
 * Grok skills export — native `.grok/skills/` only (no project `[skills]` paths).
 *
 * Full Claude trees (esp. cybersecurity-suite) must NOT load via
 * `compat.claude.skills` (multi-minute session.create). Instead:
 * 1. Generated SVS skills (policy, dev-process, memory-index)
 * 2. Curated copies of project `.claude/skills/<name>/SKILL.md` (allowlist)
 *
 * Grok auto-discovers `./.grok/skills/`. Keep the set small for fast boot.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import * as semver from 'semver';
import { GROK_SPAWN_RECIPE_MD } from './grok-agents.js';
import { CORPUS_SKILL_NAMES, OPTIONAL_PRELINE_SKILLS, shouldSkipCorpusWrite } from './skill-corpus.js';
import { wantsPrelineMoon } from './project-ui.js';
import { detectTauriWebSkillsDir } from '../detector.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PACKAGE_ROOT = resolve(__dirname, '../..');
const POLICY_PACK = join(PACKAGE_ROOT, 'stacks', '_shared', 'targets', 'policy-pack.md');

export const GROK_SKILLS_VERSION = '2.11.0';
export const GROK_NATIVE_SKILL_REL = '.grok/skills/svs-policy/SKILL.md';
export const GROK_SKILLS_DIR_REL = '.grok/skills';
export const GROK_SKILLS_MANIFEST_REL = '.grok/skills/.svs-managed.json';

/** Universal curated skills safe across every stack (never cybersecurity-suite). */
export const GROK_UNIVERSAL_SKILL_NAMES = [
  'git-workflow',
  'multi-instance-coordination',
  'session-history',
  'kimi-grok-session-lookup',
  'svs-finalize',
  'spec-driven-flow',
  'mcp-server-builder',
  'codebase-knowledge',
  'docs-tracker',
  'decision-records',
  'security-baseline',
  'crypto-post-quantum',
  'secrets-management',
  'security-assessment-ops',
  'ai-llm-security',
  'quality-gate',
  'final-check',
  'research-cache',
  'debugging-patterns',
  'tool-resilience',
  'dead-code-hygiene',
  'performance-patterns',
  'database-migrations',
  'postgres-patterns',
  'openapi-design',
  'testing-patterns',
  'project-ui-standard',
  'playwright-automation',
  'podman-patterns',
  'ui-ux-audit',
  'accessibility-wcag22',
  'axios-http-client',
  // Project-owned (not in the npm tree). Allowlist keeps prune from deleting it.
  'design-system',
  // Thin pointer only — never mirror a 100 MB capture into .grok/skills
  'preline-moon',
  'preline-ui',
  'react-theme-apply',
] as const;

/** Stack-specific curated skill directories resolved dynamically from the active stack/frontend. */
const STACK_BUNDLED_EXTRA: Record<string, readonly string[]> = {
  nodejs: ['react-server-components'],
  php: [],
  python: [],
  rust: [],
  macos: [],
  ios: [
    'apple-security',
    'apple-persistence',
    'grdb-sqlite',
    'sqlite-vec',
    'apple-metal',
    'apple-ai',
    'apple-testing',
    'apple-distribution',
    'swift-concurrency',
    'apple-profiling',
    'app-store-connect-cli',
    'mobile-device-loop',
    'mobile-exploratory-qa',
  ],
  android: ['mobile-device-loop', 'mobile-exploratory-qa'],
  'react-native': ['typescript-strict'],
};

/** Back-compat export: universal + all bundled stack skills (used when no active-project.json). */
export const GROK_CURATED_SKILL_NAMES = [
  ...GROK_UNIVERSAL_SKILL_NAMES,
  'laravel-octane',
  'laravel-patterns',
  'laravel-api-architecture',
  'laravel-boost',
  'laravel-ai-mcp',
  'api-security',
  'external-api-patterns',
  'axios-laravel-api',
  'react-api-standards',
  'nextjs-app-router',
  'api-security-node',
  'fastify-api',
  'hono-api',
  'vercel-ai-sdk',
  'better-auth',
  'cloudflare-workers',
  'trpc-api',
  'drizzle-prisma-orm',
  'mongoose-patterns',
  'bun-runtime',
  'react-server-components',
  'react-patterns',
  'react-standards',
  'react-ui-patterns',
  'shadcn-ui',
  'tailwind-patterns',
  'frontend-design-craft',
  'zod-validation',
  'angular-standards',
  'angular-ui-patterns',
  'angular-testing',
  'vue-nuxt-standards',
  'svelte-kit-standards',
  'fastapi-patterns',
  'django-patterns',
  'sqlalchemy-alembic',
  'scripting-automation',
  'pydantic-validation',
  'api-security-python',
  'python-patterns',
  'python-astral-toolchain',
  'pydantic-ai-agents',
  'rust-workspace',
  'rust-code-organization',
  'rust-async-axum',
  'rust-systems-infra',
  'rust-persistence',
  'rust-security',
  'rust-ui-tui-tauri',
  'rust-testing',
  'rust-performance-profiling',
  'rust-fuzzing-verification',
  'expo-router',
  'expo-modules',
  'expo-testing',
  'expo-device',
  'expo-official',
  'mobile-device-loop',
  'mobile-exploratory-qa',
  'swift-macos',
  'macos-app',
  'macos-ui-hig',
  'macos-gui-qa',
  'ios-app',
  'ios-ui-hig',
  'ios-security-attest',
  'swift-ios',
  'android-app',
  'android-ui-compose',
  'android-security-integrity',
  'android-persistence',
  'android-testing',
  'android-performance',
  'kotlin-coroutines-flow',
  'kotlin-android',
  'apple-security',
  'apple-metal',
  'apple-persistence',
  'grdb-sqlite',
  'sqlite-vec',
  'apple-ai',
  'apple-testing',
  'apple-distribution',
  'swift-concurrency',
  'apple-profiling',
  'app-store-connect-cli',
  'react-native-security',
  'react-native-secure-coding',
  'react-native-http',
  'react-native-query',
  'react-native-zod',
  'react-native-theme',
  'react-native-a11y',
  'react-native-patterns',
  'react-native-performance',
  'eas-release',
  'typescript-strict',
] as const;

function listSkillDirsUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && existsSync(join(dir, e.name, 'SKILL.md')))
      .map((e) => e.name)
      .filter((n) => !isBlockedSkillName(n));
  } catch {
    return [];
  }
}

/**
 * Resolve the exact skill list for this project's active stack + frontend so
 * Grok and Kimi get 100% of PHP/Node/Python/RN/macOS stack skills WITHOUT
 * bloating boot with skills from unrelated stacks or cybersecurity-suite.
 */
export function resolveProjectCuratedSkills(projectDir: string): string[] {
  const activeCfgPath = join(projectDir, '.claude', 'config', 'active-project.json');
  let stack = '';
  let frontend = '';
  let frontendSkillsDir = '';
  if (existsSync(activeCfgPath)) {
    try {
      const cfg = JSON.parse(readFileSync(activeCfgPath, 'utf8')) as {
        stack?: string;
        frontend?: string;
        frontendSkillsDir?: string;
      };
      stack = cfg.stack || '';
      frontend = cfg.frontend || '';
      frontendSkillsDir = cfg.frontendSkillsDir || '';
    } catch {}
  }

  // No active-project.json → keep compact universal set + any safe skills already in .claude/skills
  const out = new Set<string>(GROK_UNIVERSAL_SKILL_NAMES);
  if (stack) {
    for (const s of listSkillDirsUnder(join(PACKAGE_ROOT, 'stacks', stack, 'skills'))) {
      out.add(s);
    }
    for (const s of STACK_BUNDLED_EXTRA[stack] || []) out.add(s);

    // Include frontend skills matching the project (shared web craft + react base + framework-specific)
    const isNativeStack =
      stack === 'macos' || stack === 'ios' || stack === 'android' || stack === 'react-native';
    const isTerminalUi = frontend === 'ratatui';
    const hasWebFrontend =
      !isNativeStack &&
      !isTerminalUi &&
      ((Boolean(frontend) && frontend !== 'none' && frontend !== 'native') ||
        (stack === 'nodejs' && frontend !== 'none'));
    if (hasWebFrontend) {
      for (const s of listSkillDirsUnder(join(PACKAGE_ROOT, 'stacks', 'frontend', '_shared', 'skills'))) {
        out.add(s);
      }
    }
    if (frontend && frontend !== 'none' && frontend !== 'native' && !isTerminalUi) {
      const resolvedFe =
        frontend === 'tauri-v2'
          ? frontendSkillsDir || detectTauriWebSkillsDir(projectDir)
          : frontendSkillsDir || frontend;
      for (const s of listSkillDirsUnder(join(PACKAGE_ROOT, 'stacks', 'frontend', resolvedFe, 'skills'))) {
        out.add(s);
      }
      if (
        resolvedFe === 'react-api' ||
        resolvedFe === 'react-inertia' ||
        resolvedFe === 'react-tailwind' ||
        resolvedFe === 'react'
      ) {
        for (const s of listSkillDirsUnder(join(PACKAGE_ROOT, 'stacks', 'frontend', 'react', 'skills'))) {
          out.add(s);
        }
      } else if (resolvedFe === 'angular' || resolvedFe === 'vue' || resolvedFe === 'svelte') {
        out.add('tailwind-patterns');
        out.delete('react-theme-apply');
        out.delete('preline-moon');
        out.delete('preline-ui');
      }
    } else if (stack === 'nodejs') {
      // Node/Next defaults to React UI skills unless explicitly frontend=none
      for (const s of listSkillDirsUnder(join(PACKAGE_ROOT, 'stacks', 'frontend', 'react', 'skills'))) {
        out.add(s);
      }
    }

    // Drop web-only UI skills on native, terminal TUI (ratatui), or API-only projects
    if (isNativeStack || isTerminalUi || frontend === 'none') {
      out.delete('frontend-design-craft');
      out.delete('react-theme-apply');
      out.delete('preline-moon');
      out.delete('preline-ui');
      out.delete('playwright-automation');
      if (
        (frontend === 'none' || isTerminalUi) &&
        stack !== 'macos' &&
        stack !== 'ios' &&
        stack !== 'android'
      ) {
        out.delete('project-ui-standard');
      }
      if (isTerminalUi) {
        out.delete('axios-http-client');
        out.delete('accessibility-wcag22');
      }
      if (stack === 'macos' || stack === 'ios' || stack === 'android') {
        out.delete('axios-http-client');
        out.delete('accessibility-wcag22');
      }
      if (stack === 'react-native') {
        // React Native uses its dedicated react-native-http & react-native-a11y skills
        out.delete('axios-http-client');
      }
    }
  } else {
    // Fallback when active-project.json is absent: include safe skills present in .claude/skills
    for (const s of listSkillDirsUnder(join(projectDir, '.claude', 'skills'))) {
      out.add(s);
    }
  }

  return [...out].filter((n) => !isBlockedSkillName(n));
}

const GENERATED_SKILL_NAMES = [
  'svs-policy',
  'svs-dev-process',
  'svs-memory-index',
  'svs-document',
] as const;

const SKILLS_BLOCK_RE = /# SVS:SKILLS:START[\s\S]*?# SVS:SKILLS:END\n?/;

/**
 * Offensive / third-party cybersecurity pack denylist.
 * Intentionally targets offensive packs and exploit kits rather than blocking
 * defensive SVS or user skills that mention "phishing-detection" or "exploit-mitigation".
 */
const BLOCKED_SKILL_RE =
  /(?:^|[-_])(cybersecurity-suite|malware|ransomware|rootkit|bootkit|cobalt-?strike|c2-|kill-chain|exploit-pack|phishing-kit|credential-harvest|metasploit|sqlmap|impacket|mimikatz|havoc|sliver|bloodhound|eternalblue|zerologon|dcsync|spearphishing|kerberoasting|evilginx)(?:$|[-_])|^(?:analyzing-(?:malware|ransomware|cobalt|rootkit|bootkit)|building-(?:c2|red-team|ransomware|phishing)|exploiting-|bypassing-|(?:conducting|performing|executing)-[^/\n]{0,80}(?:attack|penetration|red-team|spearphishing|pretext|persistence|pass-the|man-in-the-middle|dcsync|kerberoast|initial-access))/i;

export interface GrokSkillsManagedManifest {
  version: string;
  skills: string[];
}

export interface GrokSkillsResult {
  /** True when illegal SVS:SKILLS block was stripped from project config.toml */
  configUpdated: boolean;
  nativeSkillWritten: boolean;
  curatedCopied: number;
  generatedWritten: number;
  version: string;
  skippedReason?: string;
}

function skillsRoot(projectDir: string): string {
  return join(projectDir, GROK_SKILLS_DIR_REL);
}

function managedPath(projectDir: string): string {
  return join(projectDir, GROK_SKILLS_MANIFEST_REL);
}

function readManaged(projectDir: string): GrokSkillsManagedManifest | null {
  const p = managedPath(projectDir);
  if (!existsSync(p)) return null;
  try {
    const j = JSON.parse(readFileSync(p, 'utf8')) as GrokSkillsManagedManifest;
    if (!j || typeof j.version !== 'string' || !Array.isArray(j.skills)) return null;
    return j;
  } catch {
    return null;
  }
}

function isBlockedSkillName(name: string): boolean {
  return BLOCKED_SKILL_RE.test(name);
}

export function readPolicyPackBody(): string {
  if (!existsSync(POLICY_PACK)) return '';
  return readFileSync(POLICY_PACK, 'utf8').replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '').trim();
}

/** Drop cybersecurity-class skill dirs. Never mirror that tree into a target. */
export function pruneBlockedSkillDirs(root: string): void {
  if (!existsSync(root)) return;
  for (const ent of readdirSync(root, { withFileTypes: true })) {
    if (ent.isDirectory() && isBlockedSkillName(ent.name)) {
      rmSync(join(root, ent.name), { recursive: true, force: true });
    }
  }
}

export function writeSkillMd(dir: string, name: string, body: string): void {
  const dest = join(dir, name, 'SKILL.md');
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, body);
}

function policySkillBody(): string {
  const policy = readPolicyPackBody();
  return [
    '---',
    'name: svs-policy',
    'description: >',
    '  start-vibing-stacks core engineering policy, hard limits, stack UI/API rules,',
    '  custom skill auto-sync, and MCP migration guidance.',
    'metadata:',
    `  svs-version: "${GROK_SKILLS_VERSION}"`,
    '---',
    '',
    '# start-vibing-stacks policy (Grok skill)',
    '',
    '> Also see root `AGENTS.md` and `CLAUDE.md`. Full memories: `.claude/memories/`.',
    '> Claude skill trees are NOT auto-loaded (`compat.claude.skills=false`).',
    '> Curated skills live under `.grok/skills/`; see `svs-dev-process` + `svs-memory-index`.',
    '',
    policy.trim(),
    '',
  ].join('\n');
}

function devProcessSkillBody(): string {
  return [
    '---',
    'name: svs-dev-process',
    'description: >',
    '  Development workflow for Kimi/Grok when Claude Task/Subagent orchestration is',
    '  unavailable. Load specialized agents from .grok/agents/ or .claude/agents/,',
    '  mandatory svs-finalize after source edits, scope.ts commits, stop-validator.',
    '  Use at task start, before commit, or when unsure which agent to run.',
    'metadata:',
    `  svs-version: "${GROK_SKILLS_VERSION}"`,
    '---',
    '',
    '# Development process (Kimi / Grok)',
    '',
    'Claude Code may auto-invoke agents via Task. **Grok:** one `documenter`',
    'spawn (`why=` `slug=` `gotcha=` if any — domains + RC + Attention crumb).',
    'Do **not** spawn `domain-updater` after unless a leftover gotcha remains.',
    '`capability_mode: all`.',
    'Do **not** pass `reasoning_effort` (schema omit → inherit `xhigh`). Writer',
    'roles pin `low`. Short prompt. `background: true`. Never “Read first:',
    'svs-document”. Fallback: parent Reads the Grok-native agent.',
    '**Kimi:** Read + execute documenter then domain-updater.',
    'Stop blocks via `svs-bridge` until finalize completes (`decision:block` / exit 2).',
    '',
    '## Grok Build 1.0.4 (Aug 2026) — features SVS uses',
    '',
    '- Launch: `grok --always-approve --trust` (SVS menu; `--trust` hidden in `--help` but valid).',
    '- Folder trust: `/hooks-trust` or `--trust` → `~/.grok/trusted_folders.toml` (hooks + project MCP/LSP).',
    '- Subagents **on by default** (`GROK_SUBAGENTS=1`; `--no-subagents` disables). Ask the user to enable if off.',
    '- Built-in types: `general-purpose` (writes), `explore` / `plan` (read+shell, **no edits**).',
    '- Prefer custom type `documenter` (agent + role apply). `domain-updater` only if a leftover gotcha remains.',
    '- Do **not** pass `reasoning_effort` on spawn (schema omit → inherit `xhigh`). Writer roles pin `low`.',
    '- Native agent **is** the protocol — do not Read `svs-document` / `AGENTS.md` first.',
    '- Never paste the agent body into the parent prompt.',
    '- Spawn: `capability_mode` (`read-only`|`read-write`|`execute`|`all`), `isolation` (`none`|`worktree`), `background`, `resume_from` (same type only).',
    '- Stop gate: `{"decision":"block","reason"}`; **max 8 continuations/turn** — finish finalize in that window.',
    '- Remote resume restores **chat only** unless `--restore-code` (do not pass by default).',
    '- MCP: `grok mcp enable|disable <name>` / `grok mcp doctor` when OAuth hang (e.g. vercel).',
    '- SessionEnd archives `.claude/state/sessions/<id>.json`; SessionStart **rehydrates** `filesTouched`.',
    '- Do **not** use Plan Mode / design writer-reviewer as a finalize substitute.',
    '',
    GROK_SPAWN_RECIPE_MD,
    '',
    '## Flow (do not reorder / skip)',
    '',
    '1. **Research** — a short lookup stays on the parent. Spawn `research-web`',
    '   only when the search is wide and independent.',
    '2. **Branch** — `feature/` | `fix/` | `refactor/` (avoid committing straight to `main`)',
    '3. **Implement** — keep edits scoped; hooks may run plan-gate + multi-instance locks',
    '4. **Security-sensitive** → `security-auditor` + `security-baseline` (named CVEs: `cve-watchlist.md` on lockfile hit)',
    '5. **Commit code** → `commit-manager` → `scope.ts commit` HEREDOC (never `git add -A`; no `--push` yet)',
    '6. **Document** → one `documenter` (`why=` `slug=` `gotcha=` if any — stamps + RC + Attention crumb)',
    '7. **Wisdom** → same spawn (P&S if `gotcha=`). `domain-updater` only if leftover (Kimi: always)',
    '8. **Docs commit + push** if dirty → HEREDOC `"docs: …"` + `--push` on main',
    '9. **Stop** — bridge + stop-validator: clean tree + CLAUDE this session + index ≈ HEAD + not ahead of origin',
    '',
    'Skill `svs-finalize` is the checklist + verify block. Do not reorder 5→8.',
    '',
    '## FORBIDDEN',
    '',
    '| Skip | Why |',
    '|------|-----|',
    '| documenter after source edits (Grok: include why=/slug=) | Next session loses memory; Stop BLOCKS |',
    '| documenter **before** code commit | Index stamps wrong SHA; gates confuse |',
    '| Push C1 before documenter | Index stamps wrong SHA; or “done” while unpushed |',
    '| Subject-only commit when why is non-obvious | Next agent cannot recover from `git show` |',
    '| `git add -A` | Bundles peer files |',
    '',
    '## Agents (spawn_subagent or Read — do not invent a shorter path)',
    '',
    '| Agent | When |',
    '|-------|------|',
    '| `research-web` | Wide search only. A short lookup stays on the parent |',
    '| `security-auditor` | Auth/API — CWE veto; `cve-watchlist.md` on lockfile hit |',
    '| `tester` | New logic — Grok native (PHPUnit / Vitest / pytest / Jest+RNTL via expo-testing) |',
    '| `commit-manager` | Scoped HEREDOC commit / push after C2 |',
    '| `documenter` | **After** code commit — domains + RC + Attention crumb (P&S if gotcha=) |',
    '| `domain-updater` | Optional — gotcha / RC skipped (Kimi: after documenter) |',
    '| `claude-md-compactor` | CLAUDE.md over ~20 KB — Grok native |',
    '',
    'Paths: `.grok/agents/<name>.md` (Grok) and/or `.claude/agents/<name>.md` (Kimi).',
    '',
    '## Commit safely (multi-instance)',
    '',
    '```bash',
    'npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" status',
    'npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" commit "$(cat <<\'EOF\'',
    '<type>(<scope>): <subject>',
    '',
    '<why>',
    '<contract>',
    'EOF',
    ')"',
    '# C2 on main: add --push. never git add -A / git add .',
    '```',
    '',
    'Claude `/commit-mine` ≡ above. Kimi/Grok: run the command or Read `.claude/commands/commit-mine.md`.',
    '',
    '## Verify before claiming done',
    '',
    '```bash',
    'jq -r ".last_commit // \\"MISSING\\"" .claude/skills/codebase-knowledge/_index.json',
    'git rev-parse --short HEAD',
    'rg -m1 -A3 "^## Recent Changes" CLAUDE.md',
    '```',
    '',
    '## Commands (Claude slash → file)',
    '',
    '| Claude | Do this on Kimi/Grok |',
    '|--------|----------------------|',
    '| `/commit-mine` | `scope.ts commit` (above) or read `.claude/commands/commit-mine.md` |',
    '| `/feature` | Read `.claude/commands/feature.md` |',
    '| `/fix` | Read `.claude/commands/fix.md` |',
    '| `/research` | Read `.claude/commands/research.md` + agent `research-web` |',
    '| `/validate` | Read `.claude/commands/validate.md`; run project quality gates |',
    '| `/svs-peers` | SVS bus (`peers.ts`); Claude native `/peers` = ListAgents |',
    '',
    '## Skills on Grok',
    '',
    'Only curated + SVS skills under `.grok/skills/` (boot-safe). Load `svs-finalize`',
    'before claiming done after source edits. Native writer agents already carry the',
    'protocol — `svs-document` is optional if a rule is missing. For ads/infra detail,',
    'read `svs-memory-index` then open the linked `.claude/memories/*.md` file.',
    '',
  ].join('\n');
}

function documentSkillBody(): string {
  return [
    '---',
    'name: svs-document',
    'description: >',
    '  Write protocol for Grok documenter and domain-updater. File-to-domain mapping,',
    '  action matrix, _index.json stamp, CLAUDE.md Recent Changes prepend, wisdom',
    '  entries. Use when stamping domains, last_commit, or Recent Changes after a',
    '  code commit. Optional — Grok-native agents already include the protocol.',
    'metadata:',
    `  svs-version: "${GROK_SKILLS_VERSION}"`,
    '---',
    '',
    '# SVS document (Grok write protocol)',
    '',
    'Claude agents declare `skills: docs-tracker, codebase-knowledge`. Grok custom',
    'types do **not**. The native `.grok/agents/documenter.md` / `domain-updater.md`',
    'already carry the write rules — do **not** Read this skill first. Open it only',
    'when a rule in the agent is missing.',
    '',
    'Companions: `.claude/skills/docs-tracker/SKILL.md` (full matrix),',
    '`.claude/skills/codebase-knowledge/TEMPLATE.md` (new domain).',
    '',
    '## Detect',
    '',
    '```bash',
    'git diff-tree --no-commit-id --name-status -r HEAD',
    '```',
    '',
    'Skip if every path is `.claude/**`, `docs/**`, or `.github/**`.',
    'Map via `.claude/config/domain-mapping.json` (else `general`).',
    '',
    '## Action matrix (documenter)',
    '',
    '| Git | Domain file | Action |',
    '|-----|-------------|--------|',
    '| A | exists | Add Files row + commit row; bump `files_count` |',
    '| A | missing | Write TEMPLATE.md; fill TL;DR from parent "what shipped" |',
    '| M | exists | Prepend commit row; update Files role if it changed |',
    '| M | missing | Treat as A |',
    '| D | exists | Strike `~~path~~`; decrement `files_count` |',
    '| R src→dst | exists | Replace src row; note rename in Attention |',
    '',
    'Edit known anchors on existing files. Do not overwrite a domain with Write.',
    '',
    '## Caps',
    '',
    '- Live domain ≤ 8 KB / ~200 lines. Recent Commits 20. Attention 10. P&S 5.',
    '- Overflow → `<slug>.archive.md` (oldest rows).',
    '- Connections bidirectional (A→B and B←A) or neither.',
    '',
    '## Index',
    '',
    'After every pass set `_index.json` `last_commit` + `generated_at`. Upsert the',
    'touched domain record. Update `_INDEX.md` row if that file exists.',
    '',
    '## Recent Changes (documenter when why=/slug=; else domain-updater)',
    '',
    'Read CLAUDE.md first ~80 lines only. PREPEND. No HOW rewrite. No AGENTS.md. No wc:',
    '',
    '```markdown',
    '### YYYY-MM-DD · <branch> · <slug>',
    '<1–3 lines. WHY. No bullets. Do not edit a peer entry. Cap 10 — drop oldest.>',
    '```',
    '',
    '## Wisdom (domain-updater, only if parent named a gotcha)',
    '',
    '```markdown',
    '### [resolved YYYY-MM-DD] <title ≤ 10 words>',
    '',
    '- **Symptom:** <what broke>',
    '- **Cause:** <file / config / assumption>',
    '- **Fix:** <what we changed>',
    '- **Prevention:** <check / skill / test>',
    '```',
    '',
    'Grep first — no duplicates.',
    '',
    '## Do not',
    '',
    '- Git commit.',
    '- Restamp after a docs-only follow-up.',
    '- Invent domain prose.',
    '- Quote secrets.',
    '',
  ].join('\n');
}

function extractMemorySummary(filePath: string): string {
  try {
    const txt = readFileSync(filePath, 'utf8').slice(0, 1200);
    const title = (txt.match(/^#\s+(.+)$/m)?.[1] || '').replace(/^Memory:\s*/i, '').trim();
    const clean = title.replace(/\|/g, '/').slice(0, 110);
    return clean || 'Project memory';
  } catch {
    return 'Project memory';
  }
}

export function memoryIndexSkillBody(
  version: string = GROK_SKILLS_VERSION,
  projectDir?: string
): string {
  const dynamicRows: string[] = [];
  if (projectDir) {
    const memDir = join(projectDir, '.claude', 'memories');
    if (existsSync(memDir)) {
      try {
        const files = readdirSync(memDir).filter((f) => f.endsWith('.md')).sort();
        for (const f of files) {
          dynamicRows.push(`| \`${f}\` | ${extractMemorySummary(join(memDir, f))} |`);
        }
      } catch {}
    }
  }

  const staticFallbackRows = [
    '| `skill-authoring-sync.md` | Create reusable project skills & auto-sync Claude ↔ Grok ↔ Kimi |',
    '| `multi-target-mcp-discovery.md` | Find/migrate MCP Claude → Kimi/Grok/Cursor |',
    '| `defensive-security-review.md` | OWASP/source review of owned code |',
    '| `verify-before-claim.md` | Review/security: fresh tools; no memory-only; execute all || parts |',
    '| `execute-ship-ops.md` | SAFE SHIP vs ATTENTION GATE; push+deploy; COMMIT-FIRST |',
    '| `quality-gate-before-push.md` | Tests red → veto push |',
    '| `cdn-asset-deploy-verify.md` | Curl CDN/launcher markers (browser UA for HTML) |',
    '| `oauth-integration-preflight.md` | redirect_uri + secret check before OAuth plan |',
    '| `multi-instance-main-only.md` | Same cwd = one HEAD; ship only from main |',
    '| `authorized-security-assessment.md` | Active assessment only with ownership/scope |',
    '| `passive-public-security-posture.md` | Passive public OSINT only |',
    '| `post-push-ci-verification.md` | After `git push` — verify Actions for the SHA |',
    '| `cursor-ide-edit-sync.md` | Cursor buffer sync / Save file to continue |',
    '| `react-theme-parity.md` | Web React UI theme parity (on-demand via prompt-router) |',
    '| `laravel-page-layout.md` | Prefer precompiled React SPA + async Axios API (no Inertia SSR); optional client Inertia (PHP only) |',
    '| `macos-native.md` | SwiftUI + AppKit/UIKit, SwiftData/GRDB + sqlite-vec, Metal 4, MLX/CoreML (macOS only) |',
    '| `ios-native.md` | SwiftUI + UIKit, iPhone Simulator, App Attest, Secure Enclave, APNs, TestFlight (iOS only) |',
    '| `android-native.md` | Kotlin + Jetpack Compose M3, Room/SQLDelight/DataStore, Play Integrity, StrongBox, FCM, Emulator (Android only) |',
    '| `rust-native.md` | Cargo Workspace, xtask graph checks, Tokio/Axum async hygiene, rusqlite+sqlite-vec/SQLx, rustls/AEAD/cargo-deny (Rust only) |',
    '| `react-native-authorization.md` | Owned Expo app rules (react-native stack only) |',
    '| `expo-router-modules.md` | Expo Router and native modules (react-native stack only) |',
    '| `mobile-secure-coding.md` | SecureStore; no tokens in EXPO_PUBLIC (react-native stack only) |',
  ];

  return [
    '---',
    'name: svs-memory-index',
    'description: >',
    '  Dynamic index of project memories under .claude/memories/. Use when Kimi/Grok',
    '  (or Claude on conditional domains) need stack layout, theme parity, MCP migration,',
    '  skill authoring, or security-assessment detail not in AGENTS.md policy pack.',
    'metadata:',
    `  svs-version: "${version}"`,
    '---',
    '',
    '# Memory index (on-demand across Claude / Kimi / Grok)',
    '',
    'Claude auto-loads only critical memories (~10 files) at boot; conditional',
    'memories are routed by `prompt-router.ts`. Kimi/Grok: **Read** the path below',
    'whenever the task matches.',
    '',
    '| Memory | Summary |',
    '|--------|---------|',
    ...(dynamicRows.length > 0 ? dynamicRows : staticFallbackRows),
    '',
    'Live sessions share `.claude/state/sessions/`, `.claude/state/locks/`, and',
    '`.claude/state/handoffs.jsonl`. Run `peers.ts handoff` / `peers.ts locks`',
    'before editing a file another model may be touching.',
    '',
    'All memory bodies live under `.claude/memories/`.',
    '',
  ].join('\n');
}

export function curatedSkillAvailable(projectDir: string, name: string): boolean {
  return curatedSkillSource(projectDir, name) !== null;
}

function curatedSkillSource(projectDir: string, name: string): string | null {
  if (isBlockedSkillName(name)) return null;
  const projectSrc = join(projectDir, '.claude', 'skills', name, 'SKILL.md');
  if (existsSync(projectSrc)) return projectSrc;
  // Fallback: bundled _shared / frontend / stack skills
  return bundledSkillMd(name);
}

/** Skip project-owned runtime dirs when mirroring a skill tree into .grok/skills. */
const SKILL_RUNTIME_DIRS = new Set(['domains', 'cache', 'node_modules', '.git']);
const SKILL_RUNTIME_FILES = new Set(['_index.json']);

function copySkillTree(srcSkillMd: string, destDir: string): void {
  const srcDir = dirname(srcSkillMd);
  const walk = (dir: string, prefix: string) => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.startsWith('.') || ent.endsWith('.bak')) continue;
      const from = join(dir, ent);
      const rel = prefix ? `${prefix}/${ent}` : ent;
      let st;
      try {
        st = statSync(from);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (SKILL_RUNTIME_DIRS.has(ent)) continue;
        walk(from, rel);
      } else if (st.isFile()) {
        if (SKILL_RUNTIME_FILES.has(ent)) continue;
        const to = join(destDir, rel);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to);
      }
    }
  };
  mkdirSync(destDir, { recursive: true });
  walk(srcDir, '');
}

const SKILL_VERSION_RE = /^version:\s*['"]?([0-9][^'"\s]*)/m;

function readSkillVersion(skillMd: string): string | null {
  if (!existsSync(skillMd)) return null;
  try {
    const m = SKILL_VERSION_RE.exec(readFileSync(skillMd, 'utf8').slice(0, 2048));
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

function bundledSkillMd(name: string): string | null {
  if (isBlockedSkillName(name)) return null;
  const shared = join(PACKAGE_ROOT, 'stacks', '_shared', 'skills', name, 'SKILL.md');
  if (existsSync(shared)) return shared;
  for (const fe of ['react', 'react-api', 'react-inertia', 'angular', 'vue', 'svelte'] as const) {
    const p = join(PACKAGE_ROOT, 'stacks', 'frontend', fe, 'skills', name, 'SKILL.md');
    if (existsSync(p)) return p;
  }
  for (const stack of ['nodejs', 'python', 'rust', 'php', 'react-native', 'macos', 'ios', 'android'] as const) {
    const p = join(PACKAGE_ROOT, 'stacks', stack, 'skills', name, 'SKILL.md');
    if (existsSync(p)) return p;
  }
  return null;
}

/** Dest already has this skill at bundled version or newer — do not recopy. */
function destSkillCurrentOrAhead(destMd: string, srcMd: string): boolean {
  if (!existsSync(destMd)) return false;
  const srcV = readSkillVersion(srcMd);
  const destV = readSkillVersion(destMd);
  if (!srcV) return true;
  if (!destV) return false;
  try {
    return semver.compare(destV, srcV) >= 0;
  } catch {
    return destV === srcV;
  }
}

export function copyCuratedSkillInto(projectDir: string, name: string, root: string): boolean {
  const destDir = join(root, name);
  const destMd = join(destDir, 'SKILL.md');
  const destExists = existsSync(destMd);
  if (OPTIONAL_PRELINE_SKILLS.has(name) && !wantsPrelineMoon(projectDir) && !destExists) {
    return false;
  }

  // Never write through a symlink or smash a local Preline (etc.) capture.
  if (CORPUS_SKILL_NAMES.has(name) && shouldSkipCorpusWrite(destDir)) {
    return true;
  }

  const bundled = bundledSkillMd(name);
  const projectSrc = join(projectDir, '.claude', 'skills', name, 'SKILL.md');

  let src: string | null;
  if (CORPUS_SKILL_NAMES.has(name)) {
    // Thin package pointer only — never copy a 100 MB project/global capture.
    const pointer = join(PACKAGE_ROOT, 'stacks', 'frontend', 'react', 'skills', name, 'SKILL.md');
    src = existsSync(pointer) ? pointer : bundled;
  } else if (bundled) {
    src = bundled;
  } else {
    src = curatedSkillSource(projectDir, name);
  }

  if (!src) return destExists;

  // Project-owned (not in the npm tree): never overwrite. A Grok-bridge
  // version bump must not smash design-system (etc.) the operator placed.
  if (destExists && !bundled) {
    return true;
  }

  // Bundled: skip when dest SKILL.md is already current/ahead. Do not recopy
  // the whole .grok/skills tree on every GROK_SKILLS_VERSION bump.
  if (destExists && destSkillCurrentOrAhead(destMd, src)) {
    return true;
  }

  copySkillTree(src, destDir);
  if (bundled && src === bundled && existsSync(projectSrc) && !CORPUS_SKILL_NAMES.has(name)) {
    copyFileSync(projectSrc, join(destDir, 'SKILL.md'));
  }
  return true;
}

function removeManagedSkillDirs(projectDir: string, names: string[]): void {
  const root = skillsRoot(projectDir);
  for (const name of names) {
    if (!name || name.startsWith('.')) continue;
    const dir = join(root, name);
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

export function grokSkillsNeedsUpdate(projectDir: string): {
  /** Project config still has illegal [skills] SVS block (needs strip). */
  blockMissing: boolean;
  nativeMissing: boolean;
  outdated: boolean;
  curatedMissing: number;
} {
  const configPath = join(projectDir, '.grok', 'config.toml');
  const nativePath = join(projectDir, GROK_NATIVE_SKILL_REL);
  const nativeMissing = !existsSync(nativePath);
  let configPolluted = false;
  if (existsSync(configPath)) {
    configPolluted = SKILLS_BLOCK_RE.test(readFileSync(configPath, 'utf8'));
  }

  const managed = readManaged(projectDir);
  let outdated = !managed || managed.version !== GROK_SKILLS_VERSION;
  if (!outdated) {
    for (const g of GENERATED_SKILL_NAMES) {
      if (!existsSync(join(skillsRoot(projectDir), g, 'SKILL.md'))) {
        outdated = true;
        break;
      }
    }
  }

  const skillList = resolveProjectCuratedSkills(projectDir);
  let curatedMissing = 0;
  for (const name of skillList) {
    const dest = join(skillsRoot(projectDir), name, 'SKILL.md');
    if (OPTIONAL_PRELINE_SKILLS.has(name) && !wantsPrelineMoon(projectDir) && !existsSync(dest)) {
      continue;
    }
    const src = curatedSkillSource(projectDir, name);
    if (src && !existsSync(dest)) curatedMissing += 1;
  }

  return {
    blockMissing: configPolluted,
    nativeMissing,
    outdated: outdated || curatedMissing > 0,
    curatedMissing,
  };
}

export function exportGrokSkills(
  projectDir: string,
  opts: { force?: boolean } = {}
): GrokSkillsResult {
  const need = grokSkillsNeedsUpdate(projectDir);
  const shouldClean = opts.force || need.blockMissing;
  const shouldWrite =
    opts.force || need.nativeMissing || need.outdated || need.curatedMissing > 0;

  if (!shouldClean && !shouldWrite) {
    return {
      configUpdated: false,
      nativeSkillWritten: false,
      curatedCopied: 0,
      generatedWritten: 0,
      version: GROK_SKILLS_VERSION,
      skippedReason: 'Grok skills bridge current',
    };
  }

  let configUpdated = false;
  if (shouldClean) {
    const configPath = join(projectDir, '.grok', 'config.toml');
    if (existsSync(configPath)) {
      const existing = readFileSync(configPath, 'utf8');
      if (SKILLS_BLOCK_RE.test(existing)) {
        const cleaned = existing.replace(SKILLS_BLOCK_RE, '').replace(/\n{3,}/g, '\n\n');
        writeFileSync(configPath, cleaned);
        configUpdated = true;
      }
    }
  }

  let nativeSkillWritten = false;
  let curatedCopied = 0;
  let generatedWritten = 0;
  const managedNames: string[] = [];

  if (shouldWrite) {
    const root = skillsRoot(projectDir);
    mkdirSync(root, { recursive: true });
    const skillList = resolveProjectCuratedSkills(projectDir);

    const prev = readManaged(projectDir);
    const nextSet = new Set<string>([
      ...GENERATED_SKILL_NAMES,
      ...skillList,
    ]);
    if (prev) {
      // Only drop generated svs-* that left GENERATED_SKILL_NAMES.
      // Never rm a curated / project skill (design-system) just because the
      // published allowlist does not list it — that was deleting operator work.
      const generatedSet = new Set<string>(GENERATED_SKILL_NAMES);
      const stale = prev.skills.filter((s) => generatedSet.has(s) && !nextSet.has(s));
      if (stale.length > 0) removeManagedSkillDirs(projectDir, stale);
    }

    pruneBlockedSkillDirs(root);

    writeSkillMd(root, 'svs-policy', policySkillBody());
    writeSkillMd(root, 'svs-dev-process', devProcessSkillBody());
    writeSkillMd(root, 'svs-memory-index', memoryIndexSkillBody(GROK_SKILLS_VERSION, projectDir));
    writeSkillMd(root, 'svs-document', documentSkillBody());
    generatedWritten = GENERATED_SKILL_NAMES.length;
    nativeSkillWritten = true;
    managedNames.push(...GENERATED_SKILL_NAMES);

    for (const name of skillList) {
      const destMd = join(root, name, 'SKILL.md');
      const existed = existsSync(destMd);
      if (copyCuratedSkillInto(projectDir, name, root)) {
        if (!existed && existsSync(destMd)) curatedCopied += 1;
        managedNames.push(name);
      }
    }

    const manifest: GrokSkillsManagedManifest = {
      version: GROK_SKILLS_VERSION,
      skills: managedNames,
    };
    writeFileSync(managedPath(projectDir), JSON.stringify(manifest, null, 2) + '\n');
  }

  return {
    configUpdated,
    nativeSkillWritten,
    curatedCopied,
    generatedWritten,
    version: GROK_SKILLS_VERSION,
  };
}
