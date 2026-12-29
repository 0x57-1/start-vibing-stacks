#!/usr/bin/env node
// @sv-version: 2.3.0
/**
 * SVS hook bridge — normalize Kimi / Grok / Codex CLI / Cursor stdin → Claude hook shape,
 * and translate stdout/exit-code back into each harness's native protocol.
 *
 * Usage (cwd = project root):
 *   node .claude/hooks/svs-bridge.mjs <kimi|grok|codex|cursor> <hook-base>
 *
 * hook-base: session-start | user-prompt-submit | pre-tool-use | plan-gate |
 *            post-tool-use | stop-validator | pre-compact | post-compact | grok-spawn-pin
 *
 * Sets SVS_TARGET=kimi|grok|codex|cursor so SessionStart writes
 * `.claude/state/sessions/<id>.json` with target tag; SessionEnd archives to `_archive/`
 * (same coordination bus as Claude).
 * Fail-open: any bridge/hook crash exits 0 (allow).
 *
 * v2.2.0 — Fix Cursor peer inbox & post-compact restore loss: mark Cursor `beforeSubmitPrompt`
 *          and `afterFileEdit` with `svs_can_deliver_context: false` (Cursor schema has no
 *          `additional_context` on those events) so hooks never drain & discard queued messages;
 *          deliver via Cursor `postToolUse` / `postToolUseFailure` (with O(1) pure-Node fast-path
 *          for non-edit tools when no inbox/compact restore is pending).
 * v2.1.0 — Use fast TS runner (`svs-run.mjs`: bun → direct tsx → npx tsx) to eliminate
 *          `npx` cold-start timeouts under load across all targets.
 * v2.0.0 — Add native Codex CLI (`.codex/hooks.json`) and Cursor (`.cursor/hooks.json`)
 *          protocol translation (camelCase events, conversation_id, afterFileEdit,
 *          apply_patch, permission: allow|deny, additional_context, Codex Stop rules).
 * v1.5.0 — PreToolUse: pass hookSpecificOutput.updatedInput (grok-spawn-pin).
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTsHookSync } from './svs-run.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Keep in sync with EDIT_TOOL_RE in `_state.ts`. */
const EDIT_TOOL_RE =
  /^(Edit|Write|MultiEdit|NotebookEdit|WriteFile|StrReplaceFile|StrReplace|EditFile|DeleteFile|Delete|ApplyPatch|apply_patch|search_replace|write_file|edit_file|create_file|write)$/i;

/** Keep in sync with safeSessionFileId in `_state.ts`. */
function safeSessionFileId(sessionId) {
  return String(sessionId || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200) || 'unknown';
}

function cursorHasPendingDelivery(projectDir, sessionId) {
  if (!sessionId) return false;
  const safeId = safeSessionFileId(sessionId);
  const stateDir = join(projectDir, '.claude', 'state');
  if (existsSync(join(stateDir, 'inbox', `${safeId}.jsonl`))) return true;
  const sessionPath = join(stateDir, 'sessions', `${safeId}.json`);
  if (existsSync(sessionPath)) {
    try {
      const parsed = JSON.parse(readFileSync(sessionPath, 'utf8'));
      if (parsed && parsed.needsPostCompactReinject === true) return true;
    } catch {
      /* ignore corrupt session file */
    }
  }
  return false;
}

const TOOL_ALIASES = {
  run_terminal_command: 'Bash',
  run_terminal_cmd: 'Bash',
  shell: 'Bash',
  bash: 'Bash',
  read_file: 'Read',
  read: 'Read',
  search_replace: 'Edit',
  strreplace: 'Edit',
  strreplacefile: 'Edit',
  edit_file: 'Edit',
  editfile: 'Edit',
  create_file: 'Write',
  write_file: 'Write',
  writefile: 'Write',
  write: 'Write',
  edit: 'Edit',
  delete: 'Delete',
  deletefile: 'Delete',
  apply_patch: 'apply_patch',
  applypatch: 'apply_patch',
  multiedit: 'MultiEdit',
  multi_edit: 'MultiEdit',
  notebookedit: 'NotebookEdit',
  edit_notebook: 'NotebookEdit',
};

const EVENT_ALIASES = {
  pre_tool_use: 'PreToolUse',
  pretooluse: 'PreToolUse',
  post_tool_use: 'PostToolUse',
  posttooluse: 'PostToolUse',
  afterfileedit: 'PostToolUse',
  after_file_edit: 'PostToolUse',
  post_tool_use_failure: 'PostToolUseFailure',
  posttoolusefailure: 'PostToolUseFailure',
  user_prompt_submit: 'UserPromptSubmit',
  userpromptsubmit: 'UserPromptSubmit',
  beforesubmitprompt: 'UserPromptSubmit',
  before_submit_prompt: 'UserPromptSubmit',
  session_start: 'SessionStart',
  sessionstart: 'SessionStart',
  session_end: 'SessionEnd',
  sessionend: 'SessionEnd',
  stop: 'Stop',
  stop_failure: 'StopFailure',
  notification: 'Notification',
  subagent_start: 'SubagentStart',
  subagentstart: 'SubagentStart',
  subagent_stop: 'SubagentStop',
  subagentstop: 'SubagentStop',
  pre_compact: 'PreCompact',
  precompact: 'PreCompact',
  post_compact: 'PostCompact',
  postcompact: 'PostCompact',
};

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    const t = setTimeout(() => {
      try {
        process.stdin.destroy();
      } catch {
        /* ignore */
      }
      resolve(data || '{}');
    }, 2000);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => {
      data += c;
    });
    process.stdin.on('end', () => {
      clearTimeout(t);
      resolve(data || '{}');
    });
    process.stdin.on('error', () => {
      clearTimeout(t);
      resolve(data || '{}');
    });
    if (process.stdin.readableEnded) {
      clearTimeout(t);
      resolve(data || '{}');
    }
  });
}

function normalizeToolName(name) {
  if (!name || typeof name !== 'string') return '';
  const mapped = TOOL_ALIASES[name] || TOOL_ALIASES[name.toLowerCase()];
  if (mapped) return mapped;
  // Already Claude-style (Edit, Write, Bash, …)
  if (/^[A-Z]/.test(name)) return name;
  return name;
}

function normalizeEventName(name) {
  if (!name || typeof name !== 'string') return '';
  if (EVENT_ALIASES[name]) return EVENT_ALIASES[name];
  if (EVENT_ALIASES[name.toLowerCase()]) return EVENT_ALIASES[name.toLowerCase()];
  // PascalCase already
  if (/^[A-Z]/.test(name)) return name;
  return name;
}

function normalizeToolInput(input) {
  if (!input || typeof input !== 'object') return input || {};
  const out = { ...input };
  if (!out.file_path && (out.path || out.target_file || out.filePath || out.targetFile)) {
    out.file_path = out.path || out.target_file || out.filePath || out.targetFile;
  }
  if (!out.notebook_path && (out.target_notebook || out.notebookPath)) {
    out.notebook_path = out.target_notebook || out.notebookPath;
  }
  return out;
}

function pickSessionId(raw) {
  return (
    raw.session_id ||
    raw.sessionId ||
    raw.conversation_id ||
    raw.conversationId ||
    raw.id ||
    (raw.session && (raw.session.id || raw.session.sessionId || raw.session.session_id)) ||
    ''
  );
}

function toClaudePayload(raw, forcedEvent) {
  const rawEvent = String(raw.hook_event_name || raw.hookEventName || '');
  const isCursorAfterEdit = /^after_?file_?edit$/i.test(rawEvent);
  const rawToolName = raw.tool_name || raw.toolName || (isCursorAfterEdit ? 'Edit' : '');
  const toolName = normalizeToolName(rawToolName);
  const event = normalizeEventName(rawEvent) || forcedEvent || '';
  const workspaceRoot =
    Array.isArray(raw.workspace_roots) && typeof raw.workspace_roots[0] === 'string'
      ? raw.workspace_roots[0]
      : '';
  const cwd =
    raw.cwd ||
    raw.workspaceRoot ||
    raw.workspace_root ||
    workspaceRoot ||
    process.env.CURSOR_PROJECT_DIR ||
    process.cwd();
  const sessionId = pickSessionId(raw);
  const baseToolInput =
    raw.tool_input ||
    raw.toolInput ||
    (raw.file_path ? { file_path: raw.file_path } : {});
  const normInput = normalizeToolInput(baseToolInput);
  return {
    ...raw,
    session_id: sessionId,
    sessionId,
    cwd,
    hook_event_name: event,
    hookEventName: event,
    tool_name: toolName,
    toolName,
    tool_input: normInput,
    toolInput: normInput,
    transcript_path: raw.transcript_path || raw.transcriptPath,
    prompt: raw.prompt || raw.user_prompt || raw.userPrompt,
    stop_hook_active:
      raw.stop_hook_active ?? raw.stopHookActive ?? (typeof raw.loop_count === 'number' && raw.loop_count > 0),
    stopHookActive:
      raw.stop_hook_active ?? raw.stopHookActive ?? (typeof raw.loop_count === 'number' && raw.loop_count > 0),
    // Keep Grok Stop `reason` (end_turn | channel_closed | shutdown) distinct from SessionStart source.
    reason: raw.reason,
    source: raw.source || raw.trigger,
  };
}

function parseHookJson(stdout) {
  const text = (stdout || '').trim();
  if (!text) return null;
  // Prefer last JSON object on stdout (hooks may print logs)
  const lines = text.split(/\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(lines[i]);
    } catch {
      /* try whole */
    }
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isBlock(result) {
  if (!result || typeof result !== 'object') return false;
  if (result.decision === 'block' || result.decision === 'deny') return true;
  const hso = result.hookSpecificOutput;
  if (hso && (hso.permissionDecision === 'deny' || hso.permissionDecision === 'block')) {
    return true;
  }
  return false;
}

function blockReason(result) {
  if (!result) return 'Blocked by SVS hook';
  return (
    result.reason ||
    result.permissionDecisionReason ||
    result.hookSpecificOutput?.permissionDecisionReason ||
    result.systemMessage ||
    'Blocked by SVS hook'
  );
}

function contextText(result) {
  if (!result || typeof result !== 'object') return '';
  if (typeof result.systemMessage === 'string' && result.systemMessage.trim()) {
    return result.systemMessage.trim();
  }
  const ctx = result.hookSpecificOutput?.additionalContext;
  if (typeof ctx === 'string' && ctx.trim()) return ctx.trim();
  return '';
}

function emitForTarget(target, result, eventName, opts = {}) {
  const event = normalizeEventName(eventName) || '';
  const isCursorAfterEdit = Boolean(opts.isCursorAfterEdit);

  if (target === 'grok') {
    if (event === 'PreToolUse') {
      if (isBlock(result)) {
        process.stdout.write(
          JSON.stringify({ decision: 'deny', reason: blockReason(result) }) + '\n'
        );
        process.exit(2);
      }
      const updated = result?.hookSpecificOutput?.updatedInput;
      if (updated && typeof updated === 'object' && !Array.isArray(updated)) {
        process.stdout.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              updatedInput: updated,
            },
          }) + '\n'
        );
        process.exit(0);
      }
      process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
      process.exit(0);
    }

    // Stop / SubagentStop — native gate (do NOT emit Claude continue:false approve JSON;
    // that can look like force-stop. Allow = empty stdout. Block = decision:block.)
    if (event === 'Stop' || event === 'SubagentStop') {
      if (isBlock(result)) {
        const reason = blockReason(result);
        process.stdout.write(JSON.stringify({ decision: 'block', reason }) + '\n');
        process.exit(0);
      }
      // Allow stop: exit 0, no JSON (Grok docs)
      process.exit(0);
    }

    // UserPromptSubmit — inject workflow text as additionalContext when present
    if (event === 'UserPromptSubmit') {
      const ctx = contextText(result);
      if (ctx) {
        process.stdout.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: 'UserPromptSubmit',
              additionalContext: ctx,
            },
          }) + '\n'
        );
      }
      process.exit(0);
    }

    // SessionStart / PostToolUse / PreCompact / SessionEnd — pass through useful JSON
    if (result) {
      const ctx = contextText(result);
      if (ctx && (event === 'SessionStart' || event === 'PreCompact')) {
        process.stdout.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: event,
              additionalContext: ctx,
            },
          }) + '\n'
        );
      } else if (!result.decision || result.decision === 'approve') {
        // Avoid dumping Claude stop-style approve blobs on observe events
        if (ctx) process.stdout.write(ctx + '\n');
        else if (result.hookSpecificOutput) {
          process.stdout.write(JSON.stringify(result) + '\n');
        }
      } else {
        process.stdout.write(JSON.stringify(result) + '\n');
      }
    }
    process.exit(0);
  }

  if (target === 'cursor') {
    if (event === 'PreToolUse') {
      if (isBlock(result)) {
        const reason = blockReason(result);
        process.stdout.write(
          JSON.stringify({
            permission: 'deny',
            user_message: reason,
            agent_message: reason,
          }) + '\n'
        );
        process.exit(2);
      }
      const updated = result?.hookSpecificOutput?.updatedInput;
      if (updated && typeof updated === 'object' && !Array.isArray(updated)) {
        process.stdout.write(
          JSON.stringify({ permission: 'allow', updated_input: updated }) + '\n'
        );
        process.exit(0);
      }
      process.stdout.write(JSON.stringify({ permission: 'allow' }) + '\n');
      process.exit(0);
    }

    if (event === 'SessionStart') {
      const ctx = contextText(result);
      process.stdout.write(
        JSON.stringify(ctx ? { additional_context: ctx } : {}) + '\n'
      );
      process.exit(0);
    }

    if (event === 'PostToolUse' || event === 'PostToolUseFailure') {
      if (isCursorAfterEdit) {
        // Cursor afterFileEdit is observe-only (no additional_context in schema).
        process.stdout.write('{}\n');
        process.exit(0);
      }
      const ctx = contextText(result);
      process.stdout.write(
        JSON.stringify(ctx ? { additional_context: ctx } : {}) + '\n'
      );
      process.exit(0);
    }

    if (event === 'UserPromptSubmit') {
      if (isBlock(result)) {
        process.stdout.write(
          JSON.stringify({ continue: false, user_message: blockReason(result) }) + '\n'
        );
        process.exit(2);
      }
      // Cursor beforeSubmitPrompt only supports { continue, user_message }; never block normal prompts.
      process.stdout.write(JSON.stringify({ continue: true }) + '\n');
      process.exit(0);
    }

    if (event === 'PreCompact') {
      const ctx = contextText(result);
      process.stdout.write(JSON.stringify(ctx ? { user_message: ctx } : {}) + '\n');
      process.exit(0);
    }

    // Stop / SessionEnd: Cursor IDE sessions are interactive across many turns — observe only.
    process.stdout.write('{}\n');
    process.exit(0);
  }

  if (target === 'codex') {
    if (event === 'PreToolUse') {
      if (isBlock(result)) {
        const reason = blockReason(result);
        process.stdout.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              permissionDecision: 'deny',
              permissionDecisionReason: reason,
            },
          }) + '\n'
        );
        process.exit(2);
      }
      const ctx = contextText(result);
      if (ctx) {
        process.stdout.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              additionalContext: ctx,
            },
          }) + '\n'
        );
      }
      process.exit(0);
    }

    if (event === 'Stop' || event === 'SubagentStop') {
      if (isBlock(result)) {
        process.stdout.write(
          JSON.stringify({ decision: 'block', reason: blockReason(result) }) + '\n'
        );
        process.exit(0);
      }
      // Codex docs: do NOT emit legacy decision:"approve" or continue:false (unsupported).
      process.exit(0);
    }

    if (event === 'SessionStart' || event === 'UserPromptSubmit' || event === 'PostToolUse') {
      if (event === 'UserPromptSubmit' && isBlock(result)) {
        process.stdout.write(
          JSON.stringify({ decision: 'block', reason: blockReason(result) }) + '\n'
        );
        process.exit(0);
      }
      const ctx = contextText(result);
      if (ctx) {
        process.stdout.write(
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: event,
              additionalContext: ctx,
            },
          }) + '\n'
        );
      }
      process.exit(0);
    }

    // PreCompact / PostCompact / SessionEnd — silent exit 0
    process.exit(0);
  }

  // kimi — PreToolUse / Stop / UserPromptSubmit are blockable (exit 2 + stderr)
  if (event === 'PreToolUse' || event === 'Stop' || event === 'UserPromptSubmit') {
    if (isBlock(result)) {
      const reason = blockReason(result);
      process.stderr.write(reason + '\n');
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: event,
            permissionDecision: 'deny',
            permissionDecisionReason: reason,
          },
        }) + '\n'
      );
      process.exit(2);
    }
  }

  // Kimi Stop allow: silent exit 0 (do not dump Claude approve JSON into context)
  if (event === 'Stop' || event === 'SubagentStop') {
    process.exit(0);
  }

  if (result) {
    // Surface context appends (UserPromptSubmit / SessionStart systemMessage)
    const ctx = contextText(result);
    if (ctx && (!result.decision || result.decision === 'approve')) {
      process.stdout.write(ctx + '\n');
    } else if (result.hookSpecificOutput || result.decision) {
      process.stdout.write(JSON.stringify(result) + '\n');
    }
  }
  process.exit(0);
}

async function main() {
  const target = (process.argv[2] || '').toLowerCase();
  const hookBase = process.argv[3] || '';
  if (!['kimi', 'grok', 'codex', 'cursor'].includes(target) || !hookBase) {
    process.stderr.write('Usage: svs-bridge.mjs <kimi|grok|codex|cursor> <hook-base>\n');
    process.exit(0);
  }

  // Prefer workspace from stdin after parse — set below once raw is known.
  let projectDir =
    process.env.CLAUDE_PROJECT_DIR ||
    process.env.CURSOR_PROJECT_DIR ||
    process.env.GROK_WORKSPACE_ROOT ||
    process.cwd();
  process.env.CLAUDE_PROJECT_DIR = projectDir;

  const hookPath = join(__dirname, `${hookBase}.ts`);
  if (!existsSync(hookPath)) {
    // Fail-open if project missing this hook
    if (target === 'grok' && /pre-tool-use/i.test(hookBase)) {
      process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
    } else if (target === 'cursor' && /pre-tool-use/i.test(hookBase)) {
      process.stdout.write(JSON.stringify({ permission: 'allow' }) + '\n');
    }
    process.exit(0);
  }

  const stdinRaw = await readStdin();
  let raw = {};
  try {
    raw = JSON.parse(stdinRaw || '{}');
  } catch {
    raw = {};
  }

  const forcedEvent =
    {
      'session-start': 'SessionStart',
      'user-prompt-submit': 'UserPromptSubmit',
      'pre-tool-use': 'PreToolUse',
      'plan-gate': 'PreToolUse',
      'grok-spawn-pin': 'PreToolUse',
      'post-tool-use': 'PostToolUse',
      'pre-compact': 'PreCompact',
      'post-compact': 'PostCompact',
      'stop-validator': raw.hook_event_name || raw.hookEventName || 'Stop',
    }[hookBase] || '';

  const payload = toClaudePayload(raw, forcedEvent);
  const rawEvent = String(raw.hook_event_name || raw.hookEventName || '');
  const isCursorAfterEdit = target === 'cursor' && /^after_?file_?edit$/i.test(rawEvent);
  // Cursor `beforeSubmitPrompt` only supports { continue, user_message } and `afterFileEdit`
  // is observe-only — neither injects `additional_context` into the agent conversation.
  // Tell downstream hooks not to drain inbox messages or clear one-shot compact restore flags.
  const canDeliverContext = !(
    target === 'cursor' &&
    (payload.hook_event_name === 'UserPromptSubmit' || isCursorAfterEdit)
  );
  payload.svs_target = target;
  payload.svs_can_deliver_context = canDeliverContext;
  if (payload.cwd && typeof payload.cwd === 'string') {
    projectDir = payload.cwd;
    process.env.CLAUDE_PROJECT_DIR = projectDir;
  }

  // O(1) pure-Node fast-path for Cursor non-edit postToolUse / postToolUseFailure:
  // skip spawning the TS runtime when no inbox message or post-compact restore is pending.
  if (
    target === 'cursor' &&
    hookBase === 'post-tool-use' &&
    !isCursorAfterEdit &&
    !EDIT_TOOL_RE.test(payload.tool_name || '') &&
    !cursorHasPendingDelivery(projectDir, payload.session_id)
  ) {
    process.stdout.write('{}\n');
    process.exit(0);
  }

  // stop-validator uses SessionEnd when that event fires (archive only).
  if (hookBase === 'stop-validator') {
    const ev = normalizeEventName(raw.hook_event_name || raw.hookEventName || '');
    if (ev === 'SessionEnd') {
      payload.hook_event_name = 'SessionEnd';
      payload.hookEventName = 'SessionEnd';
    } else if (!payload.hook_event_name) {
      payload.hook_event_name = 'Stop';
      payload.hookEventName = 'Stop';
    }
  }

  const input = JSON.stringify(payload);
  // Grok Build 1.0 defaults Stop gates to 600s; keep bridge under that but
  // above our exported hook timeout (90s) so the child can finish.
  const spawnTimeout = /stop-validator/i.test(hookBase) ? 100_000 : 55_000;
  const spawnOpts = {
    cwd: projectDir,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDir,
      SVS_TARGET: target,
      SVS_HOST_PPID: process.env.SVS_HOST_PPID || String(process.ppid),
    },
    input,
    encoding: 'utf8',
    timeout: spawnTimeout,
    maxBuffer: 4 * 1024 * 1024,
  };
  const result = runTsHookSync(hookPath, [], spawnOpts);

  if (result.error || (result.status !== 0 && result.status !== null && !result.stdout)) {
    // Fail-open
    if (target === 'grok' && payload.hook_event_name === 'PreToolUse') {
      process.stdout.write(JSON.stringify({ decision: 'allow' }) + '\n');
    } else if (target === 'cursor' && payload.hook_event_name === 'PreToolUse') {
      process.stdout.write(JSON.stringify({ permission: 'allow' }) + '\n');
    }
    process.exit(0);
  }

  const parsed = parseHookJson(result.stdout);
  emitForTarget(target, parsed, payload.hook_event_name, { isCursorAfterEdit });
}

main().catch(() => process.exit(0));
