#!/usr/bin/env node
// @sv-version: 1.6.0
/**
 * SessionStart Hook — Multi-Instance Coordination + project brain brief
 *
 * Runs once per session start (startup | resume | compact). Responsibilities:
 *  1. Register this session in `.claude/state/sessions/<id>.json` (Claude/Kimi/Grok/Codex/Cursor),
 *     including active wake-up endpoints (`CLAUDE_CODE_MESSAGING_SOCKET`, `leader.sock`).
 *  2. Tag `target` + resolve native session dir / transcript when available.
 *  3. Inject a capped PROJECT BRAIN brief (branch, Recent Change, Next step).
 *  4. Extract title from transcript / product state when present.
 *  5. Scan peers, drain inbox, and surface recent cross-model handoffs (last 24h).
 *  6. Rehydrate filesTouched/startedAt after SessionEnd archive (Grok 1.0 resume).
 */

import {
  ACTIVE_MS,
  STALE_MS,
  ageMs,
  detectSvsTarget,
  drainInbox,
  ensureStateDirs,
  extractTitle,
  formatPeer,
  getGitBranch,
  getProjectDir,
  getStateDir,
  heartbeat,
  listPeerSessions,
  readRecentHandoffs,
  readSession,
  readStdinJson,
  rehydrateSessionTouches,
  resolveNativeSessionMeta,
  shortId,
  unarchiveSession,
  type InboxMessage,
} from './_state.js';
import { buildResumeBrief } from './_brain.js';
import { detectCurrentWakeMeta } from './_wake.js';

async function main(): Promise<void> {
  const input = await readStdinJson(1500);
  const sessionId: string | undefined =
    input.session_id || input.sessionId || input.id || input.session?.id;
  const transcriptPathIn: string | undefined = input.transcript_path || input.transcriptPath;
  const source: string =
    (typeof input.source === 'string' && input.source) ||
    (typeof input.hook_event_name === 'string' ? 'startup' : 'startup');
  const projectDir = getProjectDir();
  const stateDir = getStateDir(projectDir);
  const target = detectSvsTarget(input);

  if (!sessionId) {
    console.log(JSON.stringify({ continue: true }));
    return;
  }

  ensureStateDirs(stateDir);

  // Grok Build 1.0 / idle archive: SessionEnd moves the JSON to _archive before
  // resume SessionStart — restore it so scope.ts + stop-validator keep touches.
  if (!readSession(stateDir, sessionId)) {
    unarchiveSession(stateDir, sessionId);
  }

  const native = resolveNativeSessionMeta(projectDir, sessionId, target);
  const transcriptPath = transcriptPathIn || native.transcriptPath;

  const existing = readSession(stateDir, sessionId);
  const hydrated = rehydrateSessionTouches(stateDir, sessionId, existing);
  const title =
    (existing?.title && existing.title !== '(untitled)'
      ? existing.title
      : hydrated.title && hydrated.title !== '(untitled)'
        ? hydrated.title
        : native.title || extractTitle(transcriptPath)) || '(untitled)';

  const branch = getGitBranch(projectDir);

  const wakeMeta = detectCurrentWakeMeta(target);
  const hbPatch: Parameters<typeof heartbeat>[3] = {
    transcriptPath,
    nativeSessionDir: native.nativeSessionDir,
    title,
    cwd: projectDir,
    gitBranch: branch,
    target: target || hydrated.target,
    ...wakeMeta,
  };
  if (hydrated.filesTouched.length > 0) {
    hbPatch.filesTouched = hydrated.filesTouched;
  }
  if (hydrated.startedAt) {
    hbPatch.startedAt = hydrated.startedAt;
  }

  const src = String(source).toLowerCase();
  if (src === 'compact') {
    hbPatch.needsPostCompactReinject = false;
  }

  const savedSession = heartbeat(stateDir, sessionId, 'SessionStart', hbPatch);

  const peers = listPeerSessions(stateDir, sessionId);
  const inbox = drainInbox(stateDir, sessionId);

  const messageParts: string[] = [];

  // Brain brief first on resume/compact (what was lost is task context, not peers).
  try {
    messageParts.push(
      buildResumeBrief(projectDir, {
        source: src,
        branch,
        target,
        sessionShort: shortId(sessionId),
        filesTouched: savedSession.filesTouched,
      })
    );
    messageParts.push('');
  } catch {
    /* fail-open */
  }

  messageParts.push(
    `MULTI-INSTANCE COORDINATION ACTIVE — session ${shortId(sessionId)} ("${title}")` +
      ` · target=${target}` +
      `. State at .claude/state/sessions/ (archive on SessionEnd or >30min idle).`
  );
  if (hydrated.source === 'archive' || hydrated.source === 'log') {
    messageParts.push(
      `REHYDRATED filesTouched=${hydrated.filesTouched.length} from ${hydrated.source}` +
        (hydrated.startedAt ? ` · startedAt=${hydrated.startedAt}` : '') +
        ' (resume after SessionEnd/idle — scope.ts + finalize stay scoped).'
    );
  }

  if (peers.length > 0) {
    messageParts.push('');
    messageParts.push(`PEERS DETECTED in this project (${peers.length}):`);
    for (const p of peers) messageParts.push(`  - ${formatPeer(p)}`);
    const anyActive = peers.some((p) => ageMs(p.lastSeenAt) < ACTIVE_MS);
    if (anyActive) {
      messageParts.push('');
      messageParts.push(
        'WARNING: at least one peer is ACTIVE. Edit/Write of a file a peer just ' +
          'touched will be BLOCKED. Coordinate via /svs-peers (peers.ts notify) before shared files.'
      );
    } else {
      messageParts.push('');
      messageParts.push(
        'Peers are idle (>3min). Edits allowed; you may see a notice on recent peer files.'
      );
    }
  }

  if (inbox.length > 0) {
    messageParts.push('');
    messageParts.push(`INBOX (${inbox.length} message${inbox.length === 1 ? '' : 's'} from peers):`);
    for (const m of inbox) messageParts.push(formatInbox(m));
  }

  const recentHandoffs = readRecentHandoffs(stateDir, 6).filter(
    (h) => h.sessionId !== sessionId && h.ts && ageMs(h.ts) <= STALE_MS
  );
  if (recentHandoffs.length > 0) {
    messageParts.push('');
    messageParts.push(`RECENT CROSS-MODEL HANDOFFS (last 24h — ${recentHandoffs.length}):`);
    for (const h of recentHandoffs.slice(0, 5)) {
      const tgt = h.target || 'session';
      const sha = h.sha ? ` (${h.sha})` : '';
      const files = h.files?.length ? ` [${h.files.slice(0, 4).join(', ')}${h.files.length > 4 ? ', …' : ''}]` : '';
      messageParts.push(`  - [${tgt}] ${h.kind}${sha}: ${h.summary}${files}`);
    }
  }

  console.log(JSON.stringify({ continue: true, systemMessage: messageParts.join('\n') }));
}

function formatInbox(m: InboxMessage): string {
  const from = m.fromTitle
    ? `${shortId(m.fromSessionId)} "${m.fromTitle}"`
    : shortId(m.fromSessionId);
  return `  [${m.ts}] from ${from}: ${m.message}`;
}

main().catch(() => {
  console.log(JSON.stringify({ continue: true }));
});
