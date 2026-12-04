#!/usr/bin/env node
// @sv-version: 1.5.0
/**
 * `scope` — Per-Instance Commit Scoping CLI
 *
 * Solves: in multi-instance Claude/Grok/Kimi sessions, `git add .` / `git add -A` pulls
 * in changes from peer sessions, producing tangled commits where instance N
 * unintentionally ships instance M's uncommitted work.
 *
 * Source of truth for "what did THIS session edit?":
 *   `.claude/state/sessions/<id>.json#filesTouched`
 * which is maintained by `post-tool-use.ts` (capped at 200, dedup-keep-last).
 *
 * v1.5.0: Release per-file leases immediately on commit, stamp `lastCommitSha`
 * on the session record (used by stop-validator to avoid multi-instance _index
 * thrash), and append a compact cross-model entry to `.claude/state/handoffs.jsonl`.
 * v1.4.0: `--push` refuses unless HEAD is main/master (shared-cwd multi-instance
 * deploy trap). Override: `--allow-non-main-push`. Memory: multi-instance-main-only.
 * v1.3.0: prune out-of-project paths from filesTouched (Claude scratchpads).
 * v1.2.0: if filesTouched is empty (Grok resume after SessionEnd archive),
 * rehydrate from `_archive/` + `file-touches.jsonl` before status/stage/commit.
 *
 * Concurrency model (v1.1.0): two instances in the SAME working directory share
 * ONE `.git/index`. A `git reset` + `git add` + `git commit` sequence is therefore
 * NOT atomic across peers — peer B's `git add` between our reset and commit would
 * be folded into our commit. To be genuinely safe we commit by pathspec:
 *   `git add -- <ours>` (additive, never disturbs a peer's staged entries) then
 *   `git commit -o -- <ours>` (--only: commits EXACTLY these paths regardless of
 *   what else is staged). No global `git reset`.
 * For true isolation across concurrent commits, prefer one git worktree per
 * instance (`git worktree add`); this CLI is the best-effort same-worktree path.
 *
 * Usage:
 *   scope status                        Show this session's files vs peers' files vs untracked.
 *   scope stage [--include-conflicted]  `git add` only this session's dirty files (additive;
 *                                       resets the index only when no peer is active). Prefer
 *                                       `scope commit` for the safe atomic path.
 *   scope diff                          `git diff` for files this session touched.
 *   scope commit "<msg>" [--push]       commit ONLY this session's files via `git commit -o`.
 *
 * Session discovery: --session <id>, else $CLAUDE_SESSION_ID, else single active session.
 * NOTE: with ≥2 active sessions and CLAUDE_SESSION_ID unset, discovery fails by
 * design (we will not guess) — pass --session <id> or export CLAUDE_SESSION_ID.
 *
 * Exit codes:
 *   0  ok
 *   1  argument / state error
 *   2  refused (collision detected; pass --include-conflicted to override)
 *
 * Run: npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" <command>
 */

import { existsSync } from 'fs';
import { spawnSync } from 'child_process';
import { join } from 'path';
import {
  ACTIVE_MS,
  COLLISION_WINDOW_MS,
  ageMs,
  appendHandoff,
  filterProjectPaths,
  getGitBranch,
  getProjectDir,
  getStateDir,
  heartbeat,
  isDefaultShipBranch,
  listSessionFiles,
  nowIso,
  readJsonSafe,
  readSession,
  rehydrateSessionTouches,
  releaseFileLease,
  shortId,
  tailFileTouches,
  unarchiveSession,
  type FileTouch,
  type SessionRecord,
} from './_state.js';

/** Restore + prune filesTouched (Grok resume wipe; drop /tmp/claude-* scratchpads). */
function ensureSessionTouches(stateDir: string, sessionId: string): SessionRecord | null {
  const projectDir = getProjectDir();
  if (!readSession(stateDir, sessionId)) {
    unarchiveSession(stateDir, sessionId);
  }
  let session = readSession(stateDir, sessionId);
  if (!session) return null;
  if (!session.filesTouched?.length) {
    const hydrated = rehydrateSessionTouches(stateDir, sessionId, session);
    if (hydrated.filesTouched.length === 0) return session;
    session = heartbeat(stateDir, sessionId, 'scope:rehydrate', {
      filesTouched: hydrated.filesTouched,
      startedAt: hydrated.startedAt,
    });
  }
  const pruned = filterProjectPaths(session.filesTouched, projectDir);
  if (pruned.length !== (session.filesTouched || []).length) {
    return heartbeat(stateDir, sessionId, 'scope:prune-outside', { filesTouched: pruned });
  }
  return session;
}

interface GitStatus {
  modified: Set<string>;
  staged: Set<string>;
  untracked: Set<string>;
}

interface ScopeReport {
  mine: string[];
  conflicted: { file: string; peer: SessionRecord | null; ageSec: number }[];
  otherDirty: string[];
}

function parseFlag(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  if (i === -1) return undefined;
  return args[i + 1];
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function loadAllSessions(stateDir: string): SessionRecord[] {
  const out: SessionRecord[] = [];
  for (const file of listSessionFiles(stateDir)) {
    const rec = readJsonSafe<SessionRecord>(file);
    if (rec) out.push(rec);
  }
  return out;
}

function resolveSessionId(stateDir: string, explicit?: string): string | null {
  if (explicit) return explicit;
  const fromEnv = process.env['CLAUDE_SESSION_ID'];
  if (fromEnv) return fromEnv;
  const active = loadAllSessions(stateDir).filter(s => ageMs(s.lastSeenAt) < ACTIVE_MS);
  if (active.length === 1) return active[0]!.sessionId;
  return null;
}

function git(args: string[], cwd: string): { code: number; stdout: string; stderr: string } {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function gitDirty(projectDir: string): GitStatus {
  const r = git(['status', '--porcelain=v1', '-z'], projectDir);
  const out: GitStatus = {
    modified: new Set<string>(),
    staged: new Set<string>(),
    untracked: new Set<string>(),
  };
  if (r.code !== 0) return out;
  // -z = NUL-terminated. Format: `XY<space>path\0` (renames add a second `\0orig`)
  // We deliberately treat the rename path as the new name only; orig is consumed.
  const parts = r.stdout.split('\0').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]!;
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const path = entry.slice(3);
    const X = xy[0]!;
    const Y = xy[1]!;
    if (X === 'R' || Y === 'R') {
      // Next NUL-token is the original path; skip it for our purposes.
      i++;
    }
    if (X !== ' ' && X !== '?') out.staged.add(path);
    if (Y !== ' ' && Y !== '?') out.modified.add(path);
    if (X === '?' && Y === '?') out.untracked.add(path);
  }
  return out;
}

function classify(stateDir: string, sessionId: string, projectDir: string): ScopeReport {
  const session = ensureSessionTouches(stateDir, sessionId) || readSession(stateDir, sessionId);
  const tracked = new Set(session?.filesTouched || []);
  const status = gitDirty(projectDir);
  const dirty = new Set<string>([...status.modified, ...status.untracked]);

  const touches = tailFileTouches(stateDir, 1000);
  const peerById = new Map(loadAllSessions(stateDir).map(p => [p.sessionId, p]));
  const peerTouches = new Map<string, FileTouch>();
  for (const t of touches) {
    if (t.sessionId === sessionId) continue;
    if (ageMs(t.ts) > COLLISION_WINDOW_MS) continue;
    const prev = peerTouches.get(t.file);
    if (!prev || Date.parse(t.ts) > Date.parse(prev.ts)) peerTouches.set(t.file, t);
  }

  const mine: string[] = [];
  const conflicted: ScopeReport['conflicted'] = [];
  for (const file of tracked) {
    if (!dirty.has(file)) continue;
    const conflict = peerTouches.get(file);
    if (conflict) {
      conflicted.push({
        file,
        peer: peerById.get(conflict.sessionId) || null,
        ageSec: Math.round(ageMs(conflict.ts) / 1000),
      });
    } else {
      mine.push(file);
    }
  }

  const otherDirty: string[] = [];
  for (const f of dirty) {
    if (!tracked.has(f)) otherDirty.push(f);
  }

  return { mine, conflicted, otherDirty };
}

function cmdStatus(stateDir: string, projectDir: string, args: string[]): number {
  const sessionId = resolveSessionId(stateDir, parseFlag(args, '--session'));
  if (!sessionId) {
    console.error('Cannot resolve session ID. Set CLAUDE_SESSION_ID or pass --session <id>.');
    console.error('Tip: run `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" list`.');
    return 1;
  }
  const session = ensureSessionTouches(stateDir, sessionId);
  if (!session) {
    console.error(`Session ${shortId(sessionId)} not registered. Has the SessionStart hook run?`);
    return 1;
  }

  const { mine, conflicted, otherDirty } = classify(stateDir, sessionId, projectDir);
  const status = gitDirty(projectDir);

  console.log(
    `Session ${shortId(sessionId)} "${session.title}" (branch ${session.gitBranch || '?'})`
  );
  console.log(`Files in session.filesTouched: ${session.filesTouched.length} (cap 200, dedup)`);
  console.log();
  console.log(`SAFE TO STAGE (${mine.length}):`);
  if (mine.length === 0) {
    console.log('  (none)');
  } else {
    for (const f of mine) console.log(`  + ${f}`);
  }

  if (conflicted.length > 0) {
    console.log();
    console.log(`CONFLICTED — peer also touched in last 5 min (${conflicted.length}):`);
    for (const c of conflicted) {
      const who = c.peer
        ? `${shortId(c.peer.sessionId)} "${c.peer.title}"`
        : '(unknown peer)';
      console.log(`  ! ${c.file}  ←  ${who}, ${c.ageSec}s ago`);
    }
    console.log('  Coordinate via `/svs-peers` → peers.ts notify, OR re-run with --include-conflicted.');
  }

  if (otherDirty.length > 0) {
    console.log();
    console.log(`NOT YOURS — dirty but not in filesTouched (${otherDirty.length}):`);
    for (const f of otherDirty) console.log(`  · ${f}`);
    console.log('  `scope stage` will LEAVE these alone (this is the whole point).');
  }

  if (status.staged.size > 0) {
    console.log();
    console.log(`CURRENTLY STAGED (${status.staged.size}):`);
    for (const f of status.staged) console.log(`  ✓ ${f}`);
    console.log('  `scope stage` runs `git reset` first — this state will be replaced.');
  }

  return 0;
}

function cmdStage(stateDir: string, projectDir: string, args: string[]): number {
  const sessionId = resolveSessionId(stateDir, parseFlag(args, '--session'));
  if (!sessionId) {
    console.error('Cannot resolve session ID. Set CLAUDE_SESSION_ID or pass --session <id>.');
    return 1;
  }
  const session = ensureSessionTouches(stateDir, sessionId);
  if (!session) {
    console.error(`Session ${shortId(sessionId)} not registered.`);
    return 1;
  }

  const { mine, conflicted } = classify(stateDir, sessionId, projectDir);
  const includeConflicted = hasFlag(args, '--include-conflicted');
  const conflictedFiles = conflicted.map(c => c.file);
  const toStage = includeConflicted ? [...mine, ...conflictedFiles] : mine;

  if (toStage.length === 0) {
    if (conflicted.length > 0) {
      console.error(
        `No safe files to stage. ${conflicted.length} conflicted file(s) — pass --include-conflicted to override.`
      );
      for (const c of conflicted) {
        const who = c.peer
          ? `${shortId(c.peer.sessionId)} "${c.peer.title}"`
          : '(unknown)';
        console.error(`  ! ${c.file}  ←  ${who}, ${c.ageSec}s ago`);
      }
      return 2;
    }
    console.error(
      'No files to stage (this session has no dirty files in filesTouched).'
    );
    return 1;
  }

  // Index hygiene: a shared `.git/index` means a global `git reset` would wipe a
  // peer's staged work. Only reset when NO peer is active (solo / safe). When a
  // peer is active we stage ADDITIVELY and rely on `scope commit` (git commit -o)
  // to commit exactly our paths regardless of what else is staged.
  const activePeers = loadAllSessions(stateDir).filter(
    s => s.sessionId !== sessionId && ageMs(s.lastSeenAt) < ACTIVE_MS
  );
  if (activePeers.length === 0) {
    const resetR = git(['reset'], projectDir);
    if (resetR.code !== 0) {
      console.error(`git reset failed: ${resetR.stderr.trim()}`);
      return 1;
    }
  } else {
    console.log(
      `${activePeers.length} active peer(s) — staging additively (no \`git reset\`) to protect their index.`
    );
  }
  const addR = git(['add', '--', ...toStage], projectDir);
  if (addR.code !== 0) {
    console.error(`git add failed: ${addR.stderr.trim()}`);
    return 1;
  }

  console.log(`Staged ${toStage.length} file(s) from session ${shortId(sessionId)}:`);
  for (const f of toStage) console.log(`  + ${f}`);
  console.log();
  console.log('SAFEST commit path (never bundles peers): scope commit "<message>"');

  if (conflicted.length > 0 && !includeConflicted) {
    console.log();
    console.log(`Skipped ${conflicted.length} conflicted file(s):`);
    for (const c of conflicted) {
      const who = c.peer
        ? `${shortId(c.peer.sessionId)} "${c.peer.title}"`
        : '(unknown)';
      console.log(`  ! ${c.file}  ←  ${who}, ${c.ageSec}s ago`);
    }
    console.log('  Pass --include-conflicted to stage them anyway.');
    console.log('  Review with: git diff --cached --stat');
    return 2;
  }

  console.log('Review with: git diff --cached --stat');
  return 0;
}

function cmdDiff(stateDir: string, projectDir: string, args: string[]): number {
  const sessionId = resolveSessionId(stateDir, parseFlag(args, '--session'));
  if (!sessionId) {
    console.error('Cannot resolve session ID. Set CLAUDE_SESSION_ID or pass --session <id>.');
    return 1;
  }
  const session = ensureSessionTouches(stateDir, sessionId);
  if (!session) {
    console.error(`Session ${shortId(sessionId)} not registered.`);
    return 1;
  }

  const files = filterProjectPaths(session.filesTouched, projectDir).filter(f =>
    existsSync(join(projectDir, f))
  );
  if (files.length === 0) {
    console.error('This session has no tracked files (or none exist on disk).');
    return 1;
  }
  const r = spawnSync('git', ['diff', '--', ...files], {
    cwd: projectDir,
    stdio: 'inherit',
  });
  return r.status ?? 1;
}

// Flags that take a value (the next token is consumed as the value, not as a positional).
const VALUE_FLAGS = new Set(['--session']);

function firstPositional(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith('--')) continue;
    const prev = i > 0 ? args[i - 1]! : '';
    if (VALUE_FLAGS.has(prev)) continue;
    return a;
  }
  return undefined;
}

function cmdCommit(stateDir: string, projectDir: string, args: string[]): number {
  const message = firstPositional(args);
  if (!message) {
    console.error('Usage: scope commit "<message>" [--push] [--include-conflicted] [--session <id>]');
    return 1;
  }

  const sessionId = resolveSessionId(stateDir, parseFlag(args, '--session'));
  if (!sessionId) {
    console.error('Cannot resolve session ID. Set CLAUDE_SESSION_ID or pass --session <id>.');
    console.error('Tip: run `npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" list`.');
    return 1;
  }
  const session = ensureSessionTouches(stateDir, sessionId);
  if (!session) {
    console.error(`Session ${shortId(sessionId)} not registered.`);
    return 1;
  }

  const { mine, conflicted } = classify(stateDir, sessionId, projectDir);
  const includeConflicted = hasFlag(args, '--include-conflicted');
  const conflictedFiles = conflicted.map(c => c.file);
  const toCommit = includeConflicted ? [...mine, ...conflictedFiles] : mine;

  if (toCommit.length === 0) {
    if (conflicted.length > 0) {
      console.error(
        `No safe files to commit. ${conflicted.length} conflicted file(s) — pass --include-conflicted to override.`
      );
      for (const c of conflicted) {
        const who = c.peer ? `${shortId(c.peer.sessionId)} "${c.peer.title}"` : '(unknown)';
        console.error(`  ! ${c.file}  ←  ${who}, ${c.ageSec}s ago`);
      }
      return 2;
    }
    console.error('No files to commit (this session has no dirty files in filesTouched).');
    return 1;
  }

  if (conflicted.length > 0 && !includeConflicted) {
    console.error(
      `Refusing to commit: ${conflicted.length} of your files were also touched by an active peer in the last 5 min.`
    );
    for (const c of conflicted) {
      const who = c.peer ? `${shortId(c.peer.sessionId)} "${c.peer.title}"` : '(unknown)';
      console.error(`  ! ${c.file}  ←  ${who}, ${c.ageSec}s ago`);
    }
    console.error('Coordinate via `peers.ts notify <id> "..."`, OR re-run with --include-conflicted.');
    return 2;
  }

  // Atomic, shared-index-safe commit. `git add` is additive (never touches a
  // peer's staged entries); `git commit -o -- <paths>` commits EXACTLY those
  // paths regardless of what else is staged, so a peer's concurrently-staged
  // files can never be folded into this commit. No global `git reset`.
  const addR = git(['add', '--', ...toCommit], projectDir);
  if (addR.code !== 0) {
    console.error(`git add failed: ${addR.stderr.trim()}`);
    return 1;
  }
  const commitR = git(['commit', '-o', '-m', message, '--', ...toCommit], projectDir);
  process.stdout.write(commitR.stdout);
  process.stderr.write(commitR.stderr);
  if (commitR.code !== 0) return 1;

  // Release file leases immediately and record cross-model handoff + lastCommitSha.
  for (const f of toCommit) releaseFileLease(stateDir, f, sessionId);
  const headSha = git(['rev-parse', '--short', 'HEAD'], projectDir).stdout.trim();
  const sessRec = readSession(stateDir, sessionId);
  heartbeat(stateDir, sessionId, 'scope:commit', { lastCommitSha: headSha || undefined });
  appendHandoff(stateDir, {
    ts: nowIso(),
    sessionId,
    target: sessRec?.target,
    title: sessRec?.title,
    kind: 'commit',
    sha: headSha || undefined,
    summary: message.split('\n')[0]!.slice(0, 140),
    files: toCommit.slice(0, 20),
  });

  console.log(`Committed ${toCommit.length} file(s) from session ${shortId(sessionId)} (${headSha || 'HEAD'}).`);

  if (hasFlag(args, '--push')) {
    const branch = getGitBranch(projectDir);
    const allowNonMain = hasFlag(args, '--allow-non-main-push');
    if (!isDefaultShipBranch(branch) && !allowNonMain) {
      console.error(
        `REFUSED --push: HEAD is '${branch || '(detached)'}', not main/master.\n` +
          `Shared cwd: a peer's checkout -b moves YOUR HEAD too — pushing here deploys the wrong branch.\n` +
          `Fix: git checkout main && git merge <feature> (or stay on main), then:\n` +
          `  npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/scope.ts" commit "<msg>" --push\n` +
          `Override (rare): add --allow-non-main-push\n` +
          `Memory: multi-instance-main-only`
      );
      return 2;
    }
    const pushArgs = ['push'];
    // Prefer explicit remote+branch when known
    if (isDefaultShipBranch(branch) && branch) {
      pushArgs.push('origin', branch);
    }
    const pushR = spawnSync('git', pushArgs, { cwd: projectDir, stdio: 'inherit' });
    return pushR.status ?? 1;
  }
  return 0;
}

function usage(): void {
  console.log(`scope — per-instance commit scoping CLI

Commands:
  scope status   [--session <id>]
  scope stage    [--session <id>] [--include-conflicted]
  scope diff     [--session <id>]
  scope commit   "<message>" [--session <id>] [--include-conflicted] [--push]
                 [--allow-non-main-push]

Commits ONLY the files this Claude session edited (per
\`.claude/state/sessions/<id>.json#filesTouched\`), via \`git commit -o\` so a
peer's concurrently-staged files are never bundled in. Refuses files a peer
session touched in the last 5 min unless --include-conflicted.

\`--push\` requires HEAD on main/master (shared-cwd deploy trap). Override with
\`--allow-non-main-push\` only when intentionally pushing a feature branch.

Exit codes: 0=ok, 1=arg/state error, 2=conflict/branch refusal.
`);
}

function main(): void {
  const [, , cmd, ...rest] = process.argv;
  const projectDir = getProjectDir();
  const stateDir = getStateDir(projectDir);

  switch (cmd) {
    case 'status':
      process.exit(cmdStatus(stateDir, projectDir, rest));
      break;
    case 'stage':
      process.exit(cmdStage(stateDir, projectDir, rest));
      break;
    case 'diff':
      process.exit(cmdDiff(stateDir, projectDir, rest));
      break;
    case 'commit':
      process.exit(cmdCommit(stateDir, projectDir, rest));
      break;
    case 'help':
    case '--help':
    case '-h':
    case undefined:
      usage();
      process.exit(0);
      break;
    default:
      console.error(`Unknown command: ${cmd}`);
      usage();
      process.exit(1);
  }
}

main();
