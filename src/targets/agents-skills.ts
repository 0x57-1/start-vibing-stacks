/**
 * Portable `.agents/skills/` export (agentskills.io open standard).
 *
 * Auto-discovered natively by:
 *   - Cursor (`.agents/skills/` + `.cursor/skills/`)
 *   - OpenAI Codex CLI (`.agents/skills/` from cwd up to repo root)
 *   - OpenCode, Gemini CLI, Windsurf, Goose, Junie
 *
 * Mirrors the project's stack-aware curated SVS skills + portable SVS policy/process
 * skills using real file copies (never symlinks) and never deletes user-created or
 * `npx skills add` skills.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import {
  copyCuratedSkillInto,
  curatedSkillAvailable,
  memoryIndexSkillBody,
  pruneBlockedSkillDirs,
  readPolicyPackBody,
  resolveProjectCuratedSkills,
  writeSkillMd,
} from './grok-skills.js';
import { OPTIONAL_PRELINE_SKILLS } from './skill-corpus.js';
import { wantsPrelineMoon } from './project-ui.js';

export const AGENTS_SKILLS_VERSION = '1.7.0';
export const AGENTS_SKILLS_DIR_REL = '.agents/skills';
export const AGENTS_SKILLS_NATIVE_REL = '.agents/skills/svs-policy/SKILL.md';
export const AGENTS_SKILLS_MANIFEST_REL = '.agents/skills/.svs-managed.json';

const GENERATED_SKILL_NAMES = ['svs-policy', 'svs-dev-process', 'svs-memory-index'] as const;

interface AgentsSkillsManagedManifest {
  version: string;
  skills: string[];
}

export interface AgentsSkillsResult {
  nativeSkillWritten: boolean;
  curatedCopied: number;
  generatedWritten: number;
  version: string;
  skippedReason?: string;
}

function skillsRoot(projectDir: string): string {
  return join(projectDir, AGENTS_SKILLS_DIR_REL);
}

function managedPath(projectDir: string): string {
  return join(projectDir, AGENTS_SKILLS_MANIFEST_REL);
}

function readManaged(projectDir: string): AgentsSkillsManagedManifest | null {
  const p = managedPath(projectDir);
  if (!existsSync(p)) return null;
  try {
    const j = JSON.parse(readFileSync(p, 'utf8')) as AgentsSkillsManagedManifest;
    if (!j || typeof j.version !== 'string' || !Array.isArray(j.skills)) return null;
    return j;
  } catch {
    return null;
  }
}

function portablePolicySkillBody(): string {
  const policy = readPolicyPackBody();
  return [
    '---',
    'name: svs-policy',
    'description: >',
    '  start-vibing-stacks core engineering policy, hard limits, stack UI/API rules,',
    '  post-quantum cryptography defaults, custom skill sync, and MCP guidance for',
    '  Cursor, Codex CLI, OpenCode, and Gemini CLI.',
    'metadata:',
    `  svs-version: "${AGENTS_SKILLS_VERSION}"`,
    '---',
    '',
    '# start-vibing-stacks policy (.agents/skills)',
    '',
    '> Shared with root `AGENTS.md` and `CLAUDE.md`. Full Claude memories live under `.claude/memories/`.',
    '> Auto-discovered natively by Cursor, Codex CLI, OpenCode, and Gemini CLI.',
    '',
    policy.trim(),
    '',
  ].join('\n');
}

function portableDevProcessSkillBody(): string {
  return [
    '---',
    'name: svs-dev-process',
    'description: >',
    '  Portable start-vibing-stacks workflow for Codex CLI, Cursor, OpenCode, and Gemini CLI:',
    '  spec-driven-flow, multi-instance file leases, scoped commits via scope.ts,',
    '  security VETO, codebase-knowledge docs, and CLAUDE.md Recent Changes prepend.',
    'metadata:',
    `  svs-version: "${AGENTS_SKILLS_VERSION}"`,
    '---',
    '',
    '# Development process (Codex CLI / Cursor / Portable Agents)',
    '',
    '## Flow (keep in order)',
    '',
    '1. **Read-first / Ground** — read `CLAUDE.md`, `.claude/skills/codebase-knowledge/_index.json` (never `domains/_index.json`), the affected `domains/<slug>.md` + connected `## Connections` domains, and active `docs/plans/` traps before editing. For non-trivial features, follow `spec-driven-flow` (`docs/specs/<slug>.md` ≤ 80 lines).',
    '2. **Coordinate** — check peers & leases if parallel sessions are active:',
    '   `npx tsx .claude/hooks/peers.ts list` · `peers.ts locks` · `peers.ts handoff`',
    '3. **Implement + TDD** — follow the stack skill(s) in `.agents/skills/` and clean dead code (`dead-code-hygiene`).',
    '4. **Security & Quality** — on auth/API/crypto/data, apply `security-baseline` + `crypto-post-quantum` + `cve-watchlist.md`. Run stack quality gates and `npx start-vibing-stacks doctor`.',
    '5. **Scoped code commit (`C1`, no `--push` yet; never `git add -A`)**:',
    '   ```bash',
    '   npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" status',
    '   npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" commit "<type>: <summary>"',
    '   ```',
    '6. **Docs & Recent Changes (`svs-finalize`)** — run `documenter` + `domain-updater` (subagent or inline following `.claude/agents/{documenter,domain-updater}.md`) to stamp `.claude/skills/codebase-knowledge/domains/<slug>.md`, regenerate `.claude/skills/codebase-knowledge/_index.json` (`last_commit` = C1) + `_INDEX.md`, and PREPEND `### YYYY-MM-DD · main · <tag>` to `CLAUDE.md` `## Recent Changes` (append-only LIFO, cap 10, keeping `wc -m CLAUDE.md` under budget). Then commit docs (`C2`) with `--push` on `main` and verify CI. Never hand-edit `.claude/state/sessions/*.json` to bypass `stop-validator`.',
    '',
    '## Cross-Model Bus',
    '',
    '- State dir (gitignored): `.claude/state/sessions/`, `.claude/state/locks/`, `.claude/state/handoffs.jsonl`.',
    '- Hooks: `.codex/hooks.json` (Codex CLI) and `.cursor/hooks.json` (Cursor) bridge into `.claude/hooks/svs-bridge.mjs`.',
    '- Custom skills written under `.agents/skills/<slug>/SKILL.md` auto-mirror to `.claude/skills/`, `.grok/skills/`, and `.kimi-code/skills/`.',
    '',
  ].join('\n');
}

export function agentsSkillsNeedsUpdate(projectDir: string): {
  nativeMissing: boolean;
  outdated: boolean;
  curatedMissing: number;
} {
  const nativeMissing = !existsSync(join(projectDir, AGENTS_SKILLS_NATIVE_REL));
  const managed = readManaged(projectDir);
  let outdated = !managed || managed.version !== AGENTS_SKILLS_VERSION;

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
    if (curatedSkillAvailable(projectDir, name) && !existsSync(dest)) {
      curatedMissing += 1;
    }
  }

  return {
    nativeMissing,
    outdated: outdated || curatedMissing > 0,
    curatedMissing,
  };
}

export function exportAgentsSkills(
  projectDir: string,
  opts: { force?: boolean } = {}
): AgentsSkillsResult {
  const need = agentsSkillsNeedsUpdate(projectDir);
  const shouldWrite = opts.force || need.nativeMissing || need.outdated || need.curatedMissing > 0;
  if (!shouldWrite) {
    return {
      nativeSkillWritten: false,
      curatedCopied: 0,
      generatedWritten: 0,
      version: AGENTS_SKILLS_VERSION,
      skippedReason: '.agents/skills current',
    };
  }

  const root = skillsRoot(projectDir);
  mkdirSync(root, { recursive: true });
  const skillList = resolveProjectCuratedSkills(projectDir);

  const prev = readManaged(projectDir);
  const nextSet = new Set<string>([...GENERATED_SKILL_NAMES, ...skillList]);
  if (prev) {
    const generatedSet = new Set<string>(GENERATED_SKILL_NAMES);
    const stale = prev.skills.filter((s) => generatedSet.has(s) && !nextSet.has(s));
    for (const s of stale) {
      const dir = join(root, s);
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    }
  }

  pruneBlockedSkillDirs(root);

  writeSkillMd(root, 'svs-policy', portablePolicySkillBody());
  writeSkillMd(root, 'svs-dev-process', portableDevProcessSkillBody());
  writeSkillMd(root, 'svs-memory-index', memoryIndexSkillBody(AGENTS_SKILLS_VERSION, projectDir));

  const managedNames: string[] = [...GENERATED_SKILL_NAMES];
  let curatedCopied = 0;

  for (const name of skillList) {
    const destMd = join(root, name, 'SKILL.md');
    const existed = existsSync(destMd);
    if (copyCuratedSkillInto(projectDir, name, root)) {
      if (!existed && existsSync(destMd)) curatedCopied += 1;
      managedNames.push(name);
    }
  }

  const manifest: AgentsSkillsManagedManifest = {
    version: AGENTS_SKILLS_VERSION,
    skills: managedNames,
  };
  writeFileSync(managedPath(projectDir), JSON.stringify(manifest, null, 2) + '\n');

  return {
    nativeSkillWritten: true,
    curatedCopied,
    generatedWritten: GENERATED_SKILL_NAMES.length,
    version: AGENTS_SKILLS_VERSION,
  };
}
