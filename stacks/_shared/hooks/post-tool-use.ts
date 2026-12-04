#!/usr/bin/env node
// @sv-version: 2.1.0
/**
 * PostToolUse Hook — Multi-Instance Coordination & Skill Sync (Claude / Grok / Kimi)
 *
 * Runs AFTER any edit-class write succeeds across Claude, Grok Build 1.0, and Kimi:
 *  1. Appends a `FileTouch` record to `.claude/state/file-touches.jsonl`.
 *  2. Acquires / refreshes an explicit per-file lease in `.claude/state/locks/`.
 *  3. Updates the session's heartbeat + `filesTouched` (capped, deduped, in-project only).
 *  4. Auto-mirrors custom project skills bidirectionally across `.claude/skills/`,
 *     `.grok/skills/`, and `.kimi-code/skills/` (via `skill-sync.ts`).
 *  5. Drains any pending peer inbox messages mid-turn so coordination requests
 *     reach active loops immediately (not only on the next user prompt).
 *
 * v2.1.0: Bidirectional custom skill auto-sync across Claude, Grok, and Kimi.
 * v2.0.0: Unified EDIT_TOOL_RE (fixes Grok/Kimi edits never being recorded),
 * per-file lease acquisition, and mid-turn peer inbox delivery.
 */

import {
  EDIT_TOOL_RE,
  FILES_TOUCHED_CAP,
  acquireFileLease,
  detectSvsTarget,
  drainInbox,
  ensureStateDirs,
  extractTargetFiles,
  filterProjectPaths,
  getProjectDir,
  getStateDir,
  heartbeat,
  nowIso,
  readSession,
  readStdinJson,
  recordFileTouch,
  shortId,
} from './_state.js';
import { syncCustomSkillAcrossTargets } from './skill-sync.js';

async function main(): Promise<void> {
  const input = await readStdinJson(1500);
  const sessionId: string | undefined = input.session_id || input.sessionId;
  const toolName: string = input.tool_name || input.toolName || '';
  const toolInput: any = input.tool_input || input.toolInput || {};
  const toolResponse: any = input.tool_response || input.toolResponse;

  if (!sessionId || !EDIT_TOOL_RE.test(toolName)) {
    console.log(JSON.stringify({ continue: true }));
    return;
  }

  // Some tool responses surface a `success: false` — do not record those.
  if (toolResponse && typeof toolResponse === 'object' && toolResponse.success === false) {
    console.log(JSON.stringify({ continue: true }));
    return;
  }

  const projectDir = getProjectDir();
  const stateDir = getStateDir(projectDir);
  ensureStateDirs(stateDir);

  const targets = extractTargetFiles(toolName, toolInput, projectDir);
  const ts = nowIso();
  const session = readSession(stateDir, sessionId);
  const target = session?.target || detectSvsTarget(input);

  const skillSyncNotices: string[] = [];
  for (const file of targets) {
    recordFileTouch(stateDir, { ts, sessionId, tool: toolName, file });
    acquireFileLease(stateDir, file, {
      sessionId,
      target,
      title: session?.title,
      gitBranch: session?.gitBranch,
    });
    try {
      const res = syncCustomSkillAcrossTargets(projectDir, file, { sessionId });
      if (res.synced && res.slug) {
        skillSyncNotices.push(
          `Synced custom skill "${res.slug}" (${res.sourceTarget} → ${res.mirroredTo.join(', ')})`
        );
      }
    } catch {
      // Never block an edit on skill sync failure.
    }
  }

  // Always prune outsides even when this Write was a scratchpad (targets=[]).
  const previous = filterProjectPaths(session?.filesTouched, projectDir);
  const merged = dedupeKeepLast([...previous, ...targets], FILES_TOUCHED_CAP);
  heartbeat(stateDir, sessionId, `PostToolUse:${toolName}`, { filesTouched: merged, target });

  // Mid-turn inbox delivery + skill sync confirmation.
  const messages: string[] = [];
  if (skillSyncNotices.length > 0) {
    messages.push(`CROSS-CLI SKILL SYNC:\n${[...new Set(skillSyncNotices)].map((s) => `  • ${s}`).join('\n')}`);
  }
  const inbox = drainInbox(stateDir, sessionId);
  if (inbox.length > 0) {
    const lines = inbox.map((m) => {
      const from = m.fromTitle ? `${shortId(m.fromSessionId)} "${m.fromTitle}"` : shortId(m.fromSessionId);
      return `  [${m.ts}] from ${from}: ${m.message}`;
    });
    messages.push(`PEER MESSAGE RECEIVED MID-TURN:\n${lines.join('\n')}`);
  }
  if (messages.length > 0) {
    console.log(
      JSON.stringify({
        continue: true,
        systemMessage: messages.join('\n\n'),
      })
    );
    return;
  }

  console.log(JSON.stringify({ continue: true }));
}

function dedupeKeepLast(items: string[], cap: number): string[] {
  const seen = new Set<string>();
  const reversed: string[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const x = items[i]!;
    if (seen.has(x)) continue;
    seen.add(x);
    reversed.push(x);
    if (reversed.length >= cap) break;
  }
  return reversed.reverse();
}

main().catch(() => {
  console.log(JSON.stringify({ continue: true }));
  process.exit(0);
});
