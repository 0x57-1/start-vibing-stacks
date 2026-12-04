#!/usr/bin/env node
// @sv-version: 2.1.0
/**
 * PreToolUse Hook — Multi-Instance Coordination (Claude / Grok / Kimi / Codex / Cursor)
 *
 * Wired with edit-class matchers across Claude, Grok Build 1.0, and Kimi Code.
 * Combines explicit per-file leases (`.claude/state/locks/`) with the append-only
 * `file-touches.jsonl` log and git dirty status:
 *
 *  - BLOCK if an ACTIVE peer (heartbeat < 180s) holds a live lease on the file
 *    (and the file is still dirty in git) OR touched the file MORE RECENTLY than
 *    this session within COLLISION_WINDOW_MS.
 *  - AUTO-RELEASE a peer's stale lease when git shows the file is already clean
 *    (committed), avoiding unnecessary 5-minute waits.
 *  - WARN (approve + systemMessage) if an IDLE peer touched the file recently.
 *  - APPROVE silently otherwise.
 *
 * v2.0.0: Unified EDIT_TOOL_RE (fixes Grok search_replace/write_file + Kimi
 * WriteFile/StrReplaceFile), per-file leases, auto-release on committed file,
 * and fix for selfClaimed blind spot when a peer edited more recently.
 */

import { realpathSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import {
  ACTIVE_MS,
  COLLISION_WINDOW_MS,
  EDIT_TOOL_RE,
  LEASE_TTL_MS,
  ageMs,
  classifyAge,
  ensureStateDirs,
  extractTargetFiles,
  getFileLease,
  getProjectDir,
  getStateDir,
  heartbeat,
  isFileDirtyInGit,
  listPeerSessions,
  readSession,
  readStdinJson,
  releaseFileLease,
  shortId,
  tailFileTouches,
  type FileLease,
  type FileTouch,
  type SessionRecord,
} from './_state.js';

export interface CollisionVerdict {
  block: boolean;
  reason?: string;
  warning?: string;
}

export interface EvaluateInput {
  targetFiles: string[];
  peers: SessionRecord[];
  touches: FileTouch[];
  selfSessionId: string;
  leases?: Map<string, FileLease>;
  isDirty?: (file: string) => boolean | null;
  onAutoRelease?: (file: string, ownerSessionId: string) => void;
}

export function evaluateCollision(input: EvaluateInput): CollisionVerdict {
  const { targetFiles, peers, touches, selfSessionId, leases, isDirty, onAutoRelease } = input;
  if (targetFiles.length === 0) return { block: false };

  const peerById = new Map<string, SessionRecord>();
  for (const p of peers) peerById.set(p.sessionId, p);

  // Track our own most-recent touch timestamp per file so a peer's NEWER edit still blocks.
  const selfLatestMs = new Map<string, number>();
  const peerLatest = new Map<string, FileTouch>();

  for (const t of touches) {
    if (!targetFiles.includes(t.file)) continue;
    const tMs = Date.parse(t.ts);
    if (Number.isNaN(tMs)) continue;
    if (t.sessionId === selfSessionId) {
      const prev = selfLatestMs.get(t.file) ?? -1;
      if (tMs > prev) selfLatestMs.set(t.file, tMs);
      continue;
    }
    if (ageMs(t.ts) > COLLISION_WINDOW_MS) continue;
    const prev = peerLatest.get(t.file);
    if (!prev || tMs > Date.parse(prev.ts)) peerLatest.set(t.file, t);
  }

  const blockers: string[] = [];
  const warns: string[] = [];

  for (const file of targetFiles) {
    // 1. Check explicit per-file lease first
    const lease = leases?.get(file);
    if (lease && lease.sessionId !== selfSessionId && ageMs(lease.refreshedAt) <= LEASE_TTL_MS) {
      const dirty = isDirty ? isDirty(file) : null;
      if (dirty === false) {
        // Peer already committed this file — auto-release the lease immediately.
        onAutoRelease?.(file, lease.sessionId);
      } else {
        const peer = peerById.get(lease.sessionId);
        const peerActive = peer ? ageMs(peer.lastSeenAt) < ACTIVE_MS : ageMs(lease.refreshedAt) < ACTIVE_MS;
        const leaseAgeSec = Math.round(ageMs(lease.refreshedAt) / 1000);
        const tgt = peer?.target || lease.target || 'session';
        const peerLabel = peer
          ? `${shortId(peer.sessionId)} [${tgt}] "${peer.title}"${peer.gitBranch ? ` @${peer.gitBranch}` : ''}`
          : `${shortId(lease.sessionId)} [${tgt}]${lease.title ? ` "${lease.title}"` : ''}`;
        if (peerActive) {
          blockers.push(
            `  - ${file}\n    active lease held by ${peerLabel} (refreshed ${leaseAgeSec}s ago)`
          );
          continue;
        }
        const klass = peer ? classifyAge(ageMs(peer.lastSeenAt)) : 'idle';
        warns.push(`  - ${file}: peer ${peerLabel} (${klass}) holds lease (${leaseAgeSec}s ago)`);
        continue;
      }
    }

    // 2. Fallback / complement: recent peer touch newer than our own last touch
    const touch = peerLatest.get(file);
    if (!touch) continue;
    const ourLast = selfLatestMs.get(file) ?? -1;
    if (ourLast >= Date.parse(touch.ts)) continue;

    // If git confirms the file is clean (already committed), skip collision block.
    const dirty = isDirty ? isDirty(file) : null;
    if (dirty === false) continue;

    const peer = peerById.get(touch.sessionId);
    const peerActive = peer && ageMs(peer.lastSeenAt) < ACTIVE_MS;
    const touchAgeSec = Math.round(ageMs(touch.ts) / 1000);
    const tgt = peer?.target || 'session';
    const peerLabel = peer
      ? `${shortId(peer.sessionId)} [${tgt}] "${peer.title}"${peer.gitBranch ? ` @${peer.gitBranch}` : ''}`
      : `${shortId(touch.sessionId)} (session record gone)`;

    if (peerActive) {
      blockers.push(
        `  - ${file}\n    last touched ${touchAgeSec}s ago by peer ${peerLabel} (HEARTBEAT ACTIVE)`
      );
    } else {
      const klass = peer ? classifyAge(ageMs(peer.lastSeenAt)) : 'stale';
      warns.push(`  - ${file}: peer ${peerLabel} (${klass}) touched it ${touchAgeSec}s ago`);
    }
  }

  if (blockers.length > 0) {
    const reason =
      `BLOCKED by multi-instance coordination — another active session (Claude/Grok/Kimi/Codex/Cursor) is editing the same file.\n` +
      `Active collision(s):\n${blockers.join('\n')}\n\n` +
      `Recommended actions:\n` +
      `  1. Inspect peers & leases: \`npx tsx .claude/hooks/peers.ts locks\`\n` +
      `  2. Notify them (delivered mid-turn): \`npx tsx .claude/hooks/peers.ts notify <id-prefix> "Need <file>, please commit or release"\`\n` +
      `  3. Once they commit via \`scope.ts commit\` (or run \`peers.ts release <file>\`), the lease clears immediately.\n` +
      `  4. If the peer crashed/stopped: after 180s of inactivity it auto-downgrades to a warning, or run \`peers.ts release <file>\`.`;
    return { block: true, reason };
  }

  if (warns.length > 0) {
    const warning =
      `MULTI-INSTANCE WARNING — files you are about to edit were recently touched by an idle peer:\n${warns.join('\n')}\n` +
      `Edit is allowed (peer is not actively typing). Re-read the file from disk before editing.`;
    return { block: false, warning };
  }

  return { block: false };
}

async function main(): Promise<void> {
  const input = await readStdinJson(1500);
  const sessionId: string | undefined = input.session_id || input.sessionId;
  const toolName: string = input.tool_name || input.toolName || '';
  const toolInput: any = input.tool_input || input.toolInput || {};

  if (!EDIT_TOOL_RE.test(toolName)) {
    console.log(JSON.stringify({ continue: true }));
    return;
  }

  const projectDir = getProjectDir();
  const stateDir = getStateDir(projectDir);
  ensureStateDirs(stateDir);

  if (sessionId) {
    heartbeat(stateDir, sessionId, `PreToolUse:${toolName}`);
  }

  const targetFiles = extractTargetFiles(toolName, toolInput, projectDir);
  if (targetFiles.length === 0) {
    console.log(JSON.stringify({ continue: true }));
    return;
  }

  const peers = listPeerSessions(stateDir, sessionId || null);
  const touches = tailFileTouches(stateDir, 1000);
  const leases = new Map<string, FileLease>();
  for (const f of targetFiles) {
    const l = getFileLease(stateDir, f);
    if (l) leases.set(f, l);
  }

  const verdict = evaluateCollision({
    targetFiles,
    peers,
    touches,
    selfSessionId: sessionId || '',
    leases,
    isDirty: (f) => isFileDirtyInGit(projectDir, f),
    onAutoRelease: (f, owner) => releaseFileLease(stateDir, f, owner),
  });

  if (verdict.block) {
    console.log(
      JSON.stringify({
        continue: true,
        decision: 'block',
        reason: verdict.reason,
      })
    );
    return;
  }

  if (verdict.warning) {
    console.log(
      JSON.stringify({
        continue: true,
        systemMessage: verdict.warning,
      })
    );
    return;
  }

  console.log(JSON.stringify({ continue: true }));
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  }
})();
if (isMain) {
  main().catch(() => {
    console.log(JSON.stringify({ continue: true }));
    process.exit(0);
  });
}
