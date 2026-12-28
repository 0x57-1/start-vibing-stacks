#!/usr/bin/env node
// @sv-version: 2.2.0
/**
 * PostToolUse Hook — Multi-Instance Coordination & Skill Sync (Claude / Grok / Kimi / Codex / Cursor)
 *
 * Runs AFTER tool calls across Claude, Grok, Kimi, Codex CLI, and Cursor:
 *  1. For edit-class tools (when successful): appends a `FileTouch` record to
 *     `.claude/state/file-touches.jsonl`, acquires/refreshes a per-file lease in
 *     `.claude/state/locks/`, updates `filesTouched`, and auto-mirrors custom project skills
 *     bidirectionally across `.claude/skills/`, `.agents/skills/`, `.grok/skills/`, and
 *     `.kimi-code/skills/` (via `skill-sync.ts`).
 *  2. For ANY tool (edit or non-edit, including `PostToolUseFailure`), whenever the harness
 *     event can inject context (`svs_can_deliver_context !== false`): drains pending peer
 *     inbox messages and delivers any armed `needsPostCompactReinject` restore mid-turn.
 *     When `svs_can_deliver_context === false` (e.g. Cursor observe-only `afterFileEdit`),
 *     leaves the inbox and compact-restore flag intact so `postToolUse` / `sessionStart`
 *     delivers them via `additional_context` without data loss.
 *
 * v2.2.0: Lossless Cursor delivery — skip inbox drain when `svs_can_deliver_context === false`
 * (Cursor `afterFileEdit`), and drain pending inbox + `needsPostCompactReinject` on non-edit
 * `PostToolUse` / `PostToolUseFailure` calls without recording file touches or leases.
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
  getGitBranch,
  getProjectDir,
  getStateDir,
  heartbeat,
  nowIso,
  readSession,
  readStdinJson,
  recordFileTouch,
  shortId,
} from './_state.js';
import { buildPostCompactRestore } from './_brain.js';
import { syncCustomSkillAcrossTargets } from './skill-sync.js';

async function main(): Promise<void> {
  const input = await readStdinJson(1500);
  const sessionId: string | undefined = input.session_id || input.sessionId;
  const toolName: string = input.tool_name || input.toolName || '';
  const toolInput: any = input.tool_input || input.toolInput || {};
  const toolResponse: any = input.tool_response || input.toolResponse;
  const canDeliverContext = input.svs_can_deliver_context !== false;
  const isEditTool = EDIT_TOOL_RE.test(toolName);
  const toolFailed =
    (toolResponse && typeof toolResponse === 'object' && toolResponse.success === false) ||
    input.hook_event_name === 'PostToolUseFailure';

  if (!sessionId) {
    console.log(JSON.stringify({ continue: true }));
    return;
  }

  // Non-edit tool on an observe-only event (cannot deliver context) has nothing to record or surface.
  if (!isEditTool && !canDeliverContext) {
    console.log(JSON.stringify({ continue: true }));
    return;
  }

  const projectDir = getProjectDir();
  const stateDir = getStateDir(projectDir);
  ensureStateDirs(stateDir);

  const session = readSession(stateDir, sessionId);
  const target = session?.target || detectSvsTarget(input);
  const needsCompactRestore = Boolean(session?.needsPostCompactReinject);
  const skillSyncNotices: string[] = [];

  if (isEditTool && !toolFailed) {
    const targets = extractTargetFiles(toolName, toolInput, projectDir);
    const ts = nowIso();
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
    heartbeat(stateDir, sessionId, `PostToolUse:${toolName}`, {
      filesTouched: merged,
      target,
      ...(needsCompactRestore && canDeliverContext ? { needsPostCompactReinject: false } : {}),
    });
  } else if (needsCompactRestore && canDeliverContext) {
    heartbeat(stateDir, sessionId, `PostToolUse:${toolName || 'tool'}`, {
      target,
      needsPostCompactReinject: false,
    });
  }

  // Observe-only events (e.g. Cursor `afterFileEdit`) cannot inject context into the agent;
  // keep queued inbox messages and compact-restore flags intact for a context-capable event.
  if (!canDeliverContext) {
    console.log(JSON.stringify({ continue: true }));
    return;
  }

  // Mid-turn inbox delivery + post-compact restore + skill sync confirmation.
  const messages: string[] = [];
  if (needsCompactRestore) {
    const branch = getGitBranch(projectDir) || session?.gitBranch;
    messages.push(
      buildPostCompactRestore(projectDir, {
        branch,
        target,
        sessionShort: shortId(sessionId),
        filesTouched: filterProjectPaths(session?.filesTouched || [], projectDir),
        compactCount: session?.compactCount,
      })
    );
  }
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
