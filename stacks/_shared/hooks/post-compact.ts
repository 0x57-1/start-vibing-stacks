#!/usr/bin/env node
// @sv-version: 1.0.0
/**
 * PostCompact — capture compaction summary + arm one-shot restore for Grok/Kimi.
 *
 * - Claude Code passes `trigger` ("manual"|"auto") and `compact_summary`.
 * - Kimi Code passes `trigger` and `estimated_token_count`.
 * - Grok Build fires passive PostCompact after auto/manual compaction.
 *
 * Fail-open: never error or emit noise on stdout.
 */

import {
  detectSvsTarget,
  ensureStateDirs,
  getGitBranch,
  getProjectDir,
  getStateDir,
  heartbeat,
  readSession,
  readStdinJson,
} from './_state.js';
import { recordPostCompactSummary } from './_brain.js';

async function main(): Promise<void> {
  const input = await readStdinJson(1500);
  const sessionId: string | undefined = input.session_id || input.sessionId;
  const projectDir = getProjectDir();
  const target = detectSvsTarget(input);
  const trigger =
    typeof input.trigger === 'string'
      ? input.trigger
      : typeof input.source === 'string'
        ? input.source
        : 'auto';
  const summary =
    typeof input.compact_summary === 'string'
      ? input.compact_summary
      : typeof input.summary === 'string'
        ? input.summary
        : '';
  const tokensAfter =
    typeof input.estimated_token_count === 'number'
      ? input.estimated_token_count
      : typeof input.estimatedTokenCount === 'number'
        ? input.estimatedTokenCount
        : undefined;

  try {
    const branch = getGitBranch(projectDir) || 'unknown';
    if (sessionId) {
      const stateDir = getStateDir(projectDir);
      ensureStateDirs(stateDir);
      const existing = readSession(stateDir, sessionId);
      heartbeat(stateDir, sessionId, 'PostCompact', {
        gitBranch: branch,
        target,
        needsPostCompactReinject: true,
        lastCompactedAt: new Date().toISOString(),
        compactCount: (existing?.compactCount || 0) + 1,
      });
    }

    recordPostCompactSummary(projectDir, {
      branch,
      target,
      sessionId,
      trigger,
      summary,
      tokensAfter,
    });
  } catch {
    /* fail-open */
  }
}

main().catch(() => {
  /* fail-open */
});
