#!/usr/bin/env node
// @sv-version: 1.8.0
/**
 * PreToolUse Hook — Plan Gate (Claude Code only)
 *
 * Wired with matcher `Edit|Write|MultiEdit|NotebookEdit`, alongside pre-tool-use.ts.
 * When a SINGLE Claude session is about to touch MORE THAN the threshold (default 4)
 * DISTINCT **in-project** files, it emits a ONE-SHOT non-blocking `systemMessage`
 * reminding the model about direct-first execution + hybrid Workflow & Sonnet-first split.
 *
 * v1.8.0: Align with hybrid workflow-guard v1.1 (direct-first for simple/docs; lean
 *         ≤2-phase Sonnet 5.5 Workflow allowed automatically on genuinely large code tasks).
 * v1.7.0: Direct-first reminder — keep editing directly unless genuinely parallel;
 *         never start an unrequested Workflow (ultracode is false by default).
 * v1.6.0: Sonnet 5.5 is now default for straightforward-to-complex coding agents
 *         (effort medium/high, backed by inherited Opus 5.5 advisor); reserve
 *         Opus 5.5 (effort high, no advisor) for frontier/security/architecture edits.
 * v1.5.0: NEVER return `permissionDecision: "ask"`. Returning `ask` from PreToolUse
 *         overrides `--dangerously-skip-permissions` in Claude Code 2.1.x AND hangs
 *         background Workflow/Agent subagents indefinitely waiting for UI confirmation.
 * v1.4.0: Skip non-Claude targets; non-blocking systemMessage in BypassMode.
 *
 * v1.3.0: a read-only agent is Sonnet. Opus is the agent that edits.
 *          Every agent() call passes model. The advisor stays off.
 * v1.2.0: the prompt no longer asks the user to turn ultracode on.
 * v1.1.0: count only project-relative paths (scratchpads under /tmp/claude-* and
 * ~/.claude edits no longer inflate the distinct-file counter).
 *
 * Hooks cannot spawn agents or set their model. Memory `model-split` is what
 * the session follows. This nudge only makes the split visible once.
 *
 * Distinct-file count = union(session.filesTouched, files this Edit will touch).
 * The one-shot marker (`SessionRecord.planGateNotifiedAt`) prevents re-prompting on
 * every subsequent edit in the same large task.
 *
 * Config (env):
 *   PLAN_GATE_DISABLED=1        — turn the gate off entirely
 *   PLAN_GATE_THRESHOLD=<n>     — fire when distinct files exceed <n> (default 4)
 *
 * Hook input:
 *   { session_id, tool_name, tool_input, hook_event_name, ... }
 *
 * Output schema (JSON):
 *   { continue: true, hookSpecificOutput?: { hookEventName, permissionDecision, permissionDecisionReason } }
 *
 * Fail-open: any error → approve silently. A nudge must NEVER break editing.
 */

import {
  detectSvsTarget,
  extractTargetFiles,
  filterProjectPaths,
  getProjectDir,
  getStateDir,
  nowIso,
  readSession,
  readStdinJson,
  writeSession,
} from './_state.js';

const DEFAULT_THRESHOLD = 4;

function approve(): void {
  console.log(JSON.stringify({ continue: true }));
}

function parseThreshold(raw: string | undefined): number {
  if (!raw) return DEFAULT_THRESHOLD;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? n : DEFAULT_THRESHOLD;
}

async function main(): Promise<void> {
  if (process.env['PLAN_GATE_DISABLED'] === '1') {
    approve();
    return;
  }

  const input = await readStdinJson(1500);
  // Plan-gate guidance is Claude-specific (Opus/Sonnet model split) — skip Kimi/Grok/Codex/Cursor.
  if (detectSvsTarget(input) !== 'claude') {
    approve();
    return;
  }

  const sessionId: string | undefined = input.session_id || input.sessionId;
  const toolName: string = input.tool_name || input.toolName || '';
  const toolInput: any = input.tool_input || input.toolInput || {};

  if (!/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(toolName)) {
    approve();
    return;
  }

  // Without a session we can neither count distinct files reliably nor record the
  // one-shot marker — stay out of the way.
  if (!sessionId) {
    approve();
    return;
  }

  const projectDir = getProjectDir();
  const stateDir = getStateDir(projectDir);
  const session = readSession(stateDir, sessionId);

  // session-start.ts hasn't registered yet (or state is unavailable): do nothing.
  if (!session) {
    approve();
    return;
  }

  // Already nudged this session — never nag again.
  if (session.planGateNotifiedAt) {
    approve();
    return;
  }

  const threshold = parseThreshold(process.env['PLAN_GATE_THRESHOLD']);
  const distinct = new Set(filterProjectPaths(session.filesTouched, projectDir));
  for (const f of extractTargetFiles(toolName, toolInput, projectDir)) distinct.add(f);

  if (distinct.size <= threshold) {
    approve();
    return;
  }

  // Fire once: set the marker BEFORE returning so it never re-prompts.
  try {
    writeSession(stateDir, { ...session, planGateNotifiedAt: nowIso() });
  } catch {}

  // Always non-blocking: `permissionDecision: "ask"` overrides --dangerously-skip-permissions
  // in Claude Code 2.1.x and permanently hangs background Workflow/Agent subagents.
  console.log(
    JSON.stringify({
      continue: true,
      systemMessage:
        `[SVS plan-gate] ${distinct.size} distinct files touched (> ${threshold}). ` +
        `Hybrid model split reminder: keep editing directly unless parallel delegation genuinely speeds this up; ` +
        `if using Agent or a lean ≤2-phase Workflow on this multi-file coding task, pass model explicitly: ` +
        `read-only → claude-sonnet-5-5 (effort low); routine-to-complex coding → claude-sonnet-5-5 (effort medium/high, ` +
        `backed by inherited claude-opus-5-5 advisor); reserve claude-opus-5-5 (effort high, no advisor) for frontier architecture, security VETO, or high-risk edits.`,
    })
  );
}

main().catch(() => {
  // A high-reasoning nudge must never block Claude on its own bug.
  console.log(JSON.stringify({ continue: true }));
  process.exit(0);
});
