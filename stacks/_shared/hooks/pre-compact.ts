#!/usr/bin/env node
// @sv-version: 2.1.0
/**
 * PreCompact — Dec-2026 cross-CLI compaction optimizer.
 *
 * - Claude Code: stdout (plain text, ≤ 10k chars) is used by Claude's compactor
 *   as instructions for what to preserve in the summary (systemMessage/continue
 *   are discarded by Claude on PreCompact).
 * - Grok Build & Kimi Code: PreCompact is observation-only (stdout ignored).
 *   We stamp `.claude/brain/tasks/<branch>.md` + mark `needsPostCompactReinject`
 *   in `.claude/state/sessions/<id>.json` so the very next UserPromptSubmit
 *   injects a one-shot POST-COMPACT CONTEXT RESTORE block.
 *
 * Fail-open: never block compaction.
 */

import {
  detectSvsTarget,
  ensureStateDirs,
  filterProjectPaths,
  getGitBranch,
  getProjectDir,
  getStateDir,
  heartbeat,
  readSession,
  readStdinJson,
} from './_state.js';
import { readTaskNextStep, stampTaskBeforeCompact } from './_brain.js';

async function main(): Promise<void> {
  const input = await readStdinJson(1500);
  const sessionId: string | undefined = input.session_id || input.sessionId;
  const projectDir = getProjectDir();
  const target = detectSvsTarget(input);

  let filesTouched: string[] = [];
  let branch = 'unknown';

  try {
    branch = getGitBranch(projectDir) || 'unknown';
    const stateDir = getStateDir(projectDir);
    if (sessionId) {
      ensureStateDirs(stateDir);
      const existing = readSession(stateDir, sessionId);
      filesTouched = filterProjectPaths(existing?.filesTouched || [], projectDir);
      heartbeat(stateDir, sessionId, 'PreCompact', {
        gitBranch: branch,
        target,
        needsPostCompactReinject: true,
        lastCompactedAt: new Date().toISOString(),
      });
    }

    stampTaskBeforeCompact(projectDir, {
      branch,
      target,
      sessionId,
      filesTouched,
      note: 'Post-compact: re-read Next step + Active Files + domain index; use them as leads and verify live source where stale or incomplete.',
    });
  } catch {
    /* fail-open */
  }

  // Claude Code reads PreCompact plain-text stdout as compaction focus guidance (≤ 10k chars).
  if (target === 'claude') {
    const nextStep = readTaskNextStep(projectDir, branch);
    const lines = [
      'SVS COMPACTION PRESERVATION CHECKLIST:',
      `- Preserve exact git branch (${branch}), pending user requests, architectural decisions, and open errors/test results.`,
      filesTouched.length > 0
        ? `- Preserve this session's edited files for scoped commit (/commit-mine): ${filesTouched.slice(-15).join(', ')}`
        : '- Preserve exact file paths modified or under investigation.',
      nextStep ? `- Preserve Next step from project brain: ${nextStep}` : '',
      '- Drop raw tool stdout, verbose file dumps, and superseded exploration dead-ends.',
      '- After compaction, rely on .claude/skills/codebase-knowledge/domains/ and .claude/brain/ instead of re-reading the codebase.',
    ].filter(Boolean);
    process.stdout.write(lines.join('\n') + '\n');
  }
}

main().catch(() => {
  /* fail-open */
});
