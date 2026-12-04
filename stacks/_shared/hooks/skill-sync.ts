// @sv-version: 1.0.0
/**
 * Bidirectional Cross-CLI Custom Skill Sync (Claude ↔ Grok ↔ Kimi).
 *
 * Whenever any CLI creates or edits a custom project skill inside:
 *   - `.claude/skills/<slug>/...`
 *   - `.grok/skills/<slug>/...`
 *   - `.kimi-code/skills/<slug>/...`
 *
 * This helper mirrors the skill folder (real file copies — never symlinks)
 * to every other CLI target present in the project, and writes a lightweight
 * entry to `.claude/state/handoffs.jsonl` so parallel sessions on other CLIs
 * see the newly authored or updated skill immediately.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { appendHandoff, getStateDir, type SvsTarget } from './_state.js';

export interface CustomSkillEdit {
  sourceTarget: SvsTarget;
  slug: string;
  relInsideSkill: string;
  sourceSkillDir: string;
}

export interface SkillSyncResult {
  synced: boolean;
  slug?: string;
  sourceTarget?: SvsTarget;
  mirroredTo: SvsTarget[];
  filesCopied: number;
}

const TARGET_SKILL_ROOTS: Record<SvsTarget, string> = {
  claude: '.claude/skills',
  grok: '.grok/skills',
  kimi: '.kimi-code/skills',
};

const TARGET_MARKER_DIRS: Record<SvsTarget, string> = {
  claude: '.claude',
  grok: '.grok',
  kimi: '.kimi-code',
};

/** Reserved / runtime skill directories that must NOT be mirrored bidirectionally. */
const SKIP_SLUGS = new Set<string>([
  'codebase-knowledge',
  'research-cache',
  'preline-moon',
]);

/** Skip runtime/cache subpaths inside any skill folder. */
const SKIP_ENTRY_NAMES = new Set<string>([
  '.git',
  'node_modules',
  '.DS_Store',
  'cache',
  'domains',
  '_index.json',
]);

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

/**
 * Inspect a file path touched by an edit tool and return custom skill metadata
 * if it belongs to a user/project skill under `.claude/skills/`, `.grok/skills/`,
 * or `.kimi-code/skills/`.
 */
export function detectCustomSkillEdit(projectDir: string, filePath: string): CustomSkillEdit | null {
  if (!filePath || !projectDir) return null;
  const absProject = resolve(projectDir);
  const absFile = resolve(absProject, filePath);
  const rel = toPosix(relative(absProject, absFile));
  if (!rel || rel.startsWith('..')) return null;

  for (const target of ['claude', 'grok', 'kimi'] as SvsTarget[]) {
    const prefix = `${TARGET_SKILL_ROOTS[target]}/`;
    if (!rel.startsWith(prefix)) continue;

    const rest = rel.slice(prefix.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx <= 0) return null; // must be inside <slug>/<file>

    const slug = rest.slice(0, slashIdx);
    const relInsideSkill = rest.slice(slashIdx + 1);
    if (!slug || slug.startsWith('.') || slug.startsWith('svs-')) return null;
    if (SKIP_SLUGS.has(slug)) return null;
    if (!relInsideSkill) return null;

    return {
      sourceTarget: target,
      slug,
      relInsideSkill,
      sourceSkillDir: join(absProject, TARGET_SKILL_ROOTS[target], slug),
    };
  }

  return null;
}

/** Copy changed files from srcDir → destDir (real copies, skipping unchanged files). */
function copySkillDirChanged(srcDir: string, destDir: string): number {
  if (!existsSync(srcDir)) return 0;
  let copied = 0;

  const walk = (curSrc: string, curDest: string) => {
    let entries;
    try {
      entries = readdirSync(curSrc, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      if (SKIP_ENTRY_NAMES.has(ent.name)) continue;
      const srcPath = join(curSrc, ent.name);
      const destPath = join(curDest, ent.name);

      if (ent.isDirectory()) {
        walk(srcPath, destPath);
      } else if (ent.isFile()) {
        try {
          const srcBuf = readFileSync(srcPath);
          if (existsSync(destPath)) {
            const destStat = statSync(destPath);
            if (destStat.isFile() && destStat.size === srcBuf.length) {
              const destBuf = readFileSync(destPath);
              if (destBuf.equals(srcBuf)) continue;
            }
          }
          mkdirSync(dirname(destPath), { recursive: true });
          writeFileSync(destPath, srcBuf);
          copied += 1;
        } catch {
          // Best-effort — never break the host tool call.
        }
      }
    }
  };

  walk(srcDir, destDir);
  return copied;
}

/**
 * Mirror a custom skill edited in one CLI target to every other CLI target
 * installed in `projectDir`, and record a cross-model handoff.
 */
export function syncCustomSkillAcrossTargets(
  projectDir: string,
  filePath: string,
  opts?: { sessionId?: string }
): SkillSyncResult {
  const edit = detectCustomSkillEdit(projectDir, filePath);
  if (!edit || !existsSync(edit.sourceSkillDir)) {
    return { synced: false, mirroredTo: [], filesCopied: 0 };
  }

  const absProject = resolve(projectDir);
  const mirroredTo: SvsTarget[] = [];
  let totalCopied = 0;

  for (const target of ['claude', 'grok', 'kimi'] as SvsTarget[]) {
    if (target === edit.sourceTarget) continue;

    const markerDir = join(absProject, TARGET_MARKER_DIRS[target]);
    const targetSkillsRoot = join(absProject, TARGET_SKILL_ROOTS[target]);
    // Mirror to any target that is installed in this project (marker dir exists).
    if (!existsSync(markerDir) && !existsSync(targetSkillsRoot)) continue;

    const destSkillDir = join(targetSkillsRoot, edit.slug);
    const copied = copySkillDirChanged(edit.sourceSkillDir, destSkillDir);
    if (copied > 0) {
      mirroredTo.push(target);
      totalCopied += copied;
    }
  }

  if (mirroredTo.length > 0) {
    try {
      const stateDir = getStateDir(absProject);
      appendHandoff(stateDir, {
        fromTarget: edit.sourceTarget,
        fromSessionId: opts?.sessionId || 'skill-sync',
        summary: `Synced custom skill "${edit.slug}" (${edit.sourceTarget} → ${mirroredTo.join(', ')})`,
        files: mirroredTo.map((t) => `${TARGET_SKILL_ROOTS[t]}/${edit.slug}/SKILL.md`),
      });
    } catch {
      // Non-fatal: state dir may not be initialized in standalone test setups.
    }
  }

  return {
    synced: mirroredTo.length > 0,
    slug: edit.slug,
    sourceTarget: edit.sourceTarget,
    mirroredTo,
    filesCopied: totalCopied,
  };
}
