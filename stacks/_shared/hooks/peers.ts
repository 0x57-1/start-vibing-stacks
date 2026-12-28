#!/usr/bin/env node
// @sv-version: 2.0.0
/**
 * `peers` — CLI for the multi-instance coordination layer (Claude / Codex / Cursor / Grok / Kimi).
 *
 * Usage:
 *   peers list                                                  List active + idle peer sessions & wake capability.
 *   peers notify [--queue-only] <id|title|target> "<msg>"       Actively wake & deliver to peer (starts a new turn if
 *                                                               idle on Claude/Codex/Grok-leader/Kimi-KAP/Cursor-Cloud),
 *                                                               with automatic lossless SVS inbox fallback.
 *   peers locks [--minutes 10]                                  Show active file leases + recent touches.
 *   peers claim <file...>                                       Acquire explicit file lease(s) before editing.
 *   peers release <file...|--all>                               Release file lease(s) immediately.
 *   peers handoff [--limit 10]                                  Show recent cross-model commits/handoffs.
 *   peers cleanup                                               Archive idle sessions, remove stale locks/sessions.
 *
 * Exit codes:
 *   0  success (and at least one peer for `list`)
 *   1  argument / state error
 *   2  no peers found (for `list`) or lease conflict (for `claim`)
 *
 * Run:
 *   npx tsx .claude/hooks/peers.ts <command>
 */

import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'fs';
import { join, basename } from 'path';
import {
  ACTIVE_MS,
  IDLE_MS,
  STALE_MS,
  acquireFileLease,
  ageMs,
  appendInbox,
  classifyAge,
  ensureStateDirs,
  formatPeer,
  getFileLease,
  getProjectDir,
  getStateDir,
  isFileDirtyInGit,
  listActiveLeases,
  listSessionFiles,
  nowIso,
  readJsonSafe,
  readRecentHandoffs,
  releaseFileLease,
  releaseSessionLeases,
  shortId,
  tailFileTouches,
  toProjectRelativePath,
  type SessionRecord,
} from './_state.js';
import { describeWakeCapability, wakePeerSession } from './_wake.js';

function parseFlag(args: string[], flag: string, fallback?: string): string | undefined {
  const i = args.indexOf(flag);
  if (i === -1) return fallback;
  return args[i + 1];
}

function loadSessions(stateDir: string): SessionRecord[] {
  const out: SessionRecord[] = [];
  for (const file of listSessionFiles(stateDir)) {
    const rec = readJsonSafe<SessionRecord>(file);
    if (rec) out.push(rec);
  }
  return out;
}

function findCurrentSessionId(stateDir: string): string | null {
  const fromEnv = process.env['CLAUDE_SESSION_ID'] || process.env['SVS_SESSION_ID'];
  if (fromEnv) return fromEnv;
  const sessions = loadSessions(stateDir).filter((s) => ageMs(s.lastSeenAt) < ACTIVE_MS);
  if (sessions.length === 1) return sessions[0]!.sessionId;
  return null;
}

function cmdList(stateDir: string): number {
  const all = loadSessions(stateDir);
  const fresh = all.filter((s) => ageMs(s.lastSeenAt) < IDLE_MS);
  if (fresh.length === 0) {
    console.log('No peer sessions in this project.');
    return 2;
  }
  fresh.sort((a, b) => ageMs(a.lastSeenAt) - ageMs(b.lastSeenAt));
  console.log(`Sessions registered for ${getProjectDir()}:`);
  for (const s of fresh) {
    console.log(`  ${formatPeer(s)} · ${describeWakeCapability(s)}`);
  }
  return 0;
}

async function cmdNotify(stateDir: string, args: string[]): Promise<number> {
  let queueOnly = false;
  const positional: string[] = [];
  for (const a of args) {
    if (a === '--queue-only' || a === '--passive') {
      queueOnly = true;
    } else if (a === '--wake' || a === '--active') {
      queueOnly = false;
    } else {
      positional.push(a);
    }
  }

  if (positional.length < 2) {
    console.error(
      'Usage: peers notify [--queue-only] <id-prefix-or-title-substring-or-target> "<message>"'
    );
    return 1;
  }
  const target = positional[0]!;
  const message = positional.slice(1).join(' ');
  if (!message.trim()) {
    console.error('Empty message — nothing to send.');
    return 1;
  }

  const all = loadSessions(stateDir).filter((s) => ageMs(s.lastSeenAt) < STALE_MS);
  const matches = all.filter((s) => {
    if (s.sessionId.startsWith(target)) return true;
    if (s.title && s.title.toLowerCase().includes(target.toLowerCase())) return true;
    if (s.target && s.target.toLowerCase() === target.toLowerCase()) return true;
    return false;
  });

  if (matches.length === 0) {
    console.error(`No peer session matches "${target}". Run \`peers list\`.`);
    return 1;
  }

  if (matches.length > 1) {
    console.error(`Ambiguous target "${target}" — ${matches.length} matches:`);
    for (const m of matches) console.error(`  - ${formatPeer(m)}`);
    console.error('Use a longer id prefix to disambiguate.');
    return 1;
  }

  const target_ = matches[0]!;
  const fromSessionId = findCurrentSessionId(stateDir) || 'cli';
  const fromRec = loadSessions(stateDir).find((s) => s.sessionId === fromSessionId);
  const fromTitle = fromRec?.title;
  const fromLabel = fromTitle
    ? `${shortId(fromSessionId)} [${fromRec?.target || 'cli'}] "${fromTitle}"`
    : `${shortId(fromSessionId)} [${fromRec?.target || 'cli'}]`;

  if (!queueOnly) {
    const wake = await wakePeerSession(target_, fromLabel, message);
    if (wake.delivered) {
      console.log(
        `Woke & delivered to ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" via ${wake.transport} (${wake.detail}).`
      );
      return 0;
    }
    appendInbox(stateDir, target_.sessionId, {
      ts: nowIso(),
      fromSessionId,
      fromTitle,
      message,
    });
    console.log(
      `Active wake unavailable (${wake.detail}); queued in SVS inbox for ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" (delivered on next tool/prompt).`
    );
    return 0;
  }

  appendInbox(stateDir, target_.sessionId, {
    ts: nowIso(),
    fromSessionId,
    fromTitle,
    message,
  });
  console.log(
    `Queued message for ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" (delivered on next tool/prompt).`
  );
  return 0;
}

function cmdLocks(stateDir: string, args: string[]): number {
  const minutes = Number(parseFlag(args, '--minutes', '10') || '10');
  if (!Number.isFinite(minutes) || minutes <= 0) {
    console.error('--minutes must be a positive number.');
    return 1;
  }
  const projectDir = getProjectDir();
  const sessions = loadSessions(stateDir);
  const sessById = new Map(sessions.map((s) => [s.sessionId, s]));

  const leases = listActiveLeases(stateDir);
  if (leases.length > 0) {
    console.log(`Active file leases (${leases.length}):`);
    for (const l of leases) {
      const sess = sessById.get(l.sessionId);
      const klass = sess ? classifyAge(ageMs(sess.lastSeenAt)) : 'idle';
      const tgt = sess?.target || l.target || 'session';
      const who = sess
        ? `${shortId(sess.sessionId)} [${tgt}] "${sess.title}"`
        : `${shortId(l.sessionId)} [${tgt}]`;
      const ageSec = Math.round(ageMs(l.refreshedAt) / 1000);
      const dirty = isFileDirtyInGit(projectDir, l.file);
      const gitTag = dirty === true ? 'dirty' : dirty === false ? 'committed' : 'unknown';
      console.log(`  LOCK  ${l.file}  <-  ${who} [${klass}/${gitTag}], ${ageSec}s ago`);
    }
  } else {
    console.log('Active file leases: none.');
  }

  const windowMs = minutes * 60 * 1000;
  const touches = tailFileTouches(stateDir, 1000).filter((t) => ageMs(t.ts) <= windowMs);
  if (touches.length === 0) {
    console.log(`No file touches in the last ${minutes}min.`);
    return 0;
  }

  type Row = { file: string; sessionId: string; ts: string; tool: string };
  const byFile = new Map<string, Row>();
  for (const t of touches) {
    const prev = byFile.get(t.file);
    if (!prev || Date.parse(t.ts) > Date.parse(prev.ts)) {
      byFile.set(t.file, { file: t.file, sessionId: t.sessionId, ts: t.ts, tool: t.tool });
    }
  }

  const rows = [...byFile.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
  console.log(`\nRecent file touches (${minutes}min window):`);
  for (const r of rows) {
    const sess = sessById.get(r.sessionId);
    const klass = sess ? classifyAge(ageMs(sess.lastSeenAt)) : 'gone';
    const tgt = sess?.target || 'session';
    const who = sess
      ? `${shortId(sess.sessionId)} [${tgt}] "${sess.title}"`
      : `${shortId(r.sessionId)}(gone)`;
    const ageSec = Math.round(ageMs(r.ts) / 1000);
    console.log(`  ${r.file}  <-  ${who} [${klass}] via ${r.tool}, ${ageSec}s ago`);
  }
  return 0;
}

function cmdClaim(stateDir: string, args: string[]): number {
  if (args.length === 0) {
    console.error('Usage: peers claim <file...>');
    return 1;
  }
  const projectDir = getProjectDir();
  const sessionId = findCurrentSessionId(stateDir) || `cli-${process.pid}`;
  const sess = loadSessions(stateDir).find((s) => s.sessionId === sessionId);
  let conflicts = 0;

  for (const raw of args) {
    const rel = toProjectRelativePath(raw, projectDir);
    if (!rel) {
      console.error(`Skipping outside-project path: ${raw}`);
      continue;
    }
    const existing = getFileLease(stateDir, rel);
    if (existing && existing.sessionId !== sessionId) {
      const owner = loadSessions(stateDir).find((s) => s.sessionId === existing.sessionId);
      if (owner && ageMs(owner.lastSeenAt) < ACTIVE_MS) {
        console.error(
          `CONFLICT: ${rel} is leased by active peer ${shortId(owner.sessionId)} [${owner.target || 'claude'}] "${owner.title}"`
        );
        conflicts++;
        continue;
      }
    }
    acquireFileLease(stateDir, rel, {
      sessionId,
      target: sess?.target,
      title: sess?.title || 'cli-claim',
      gitBranch: sess?.gitBranch,
    });
    console.log(`Claimed lease: ${rel}`);
  }
  return conflicts > 0 ? 2 : 0;
}

function cmdRelease(stateDir: string, args: string[]): number {
  if (args.length === 0) {
    console.error('Usage: peers release <file...|--all>');
    return 1;
  }
  const projectDir = getProjectDir();
  if (args.includes('--all')) {
    const sessionId = findCurrentSessionId(stateDir);
    if (!sessionId) {
      console.error('Cannot determine current session id. Pass explicit file paths.');
      return 1;
    }
    const n = releaseSessionLeases(stateDir, sessionId);
    console.log(`Released ${n} lease(s) for session ${shortId(sessionId)}.`);
    return 0;
  }
  let released = 0;
  for (const raw of args) {
    const rel = toProjectRelativePath(raw, projectDir) || raw;
    if (releaseFileLease(stateDir, rel)) {
      console.log(`Released lease: ${rel}`);
      released++;
    } else {
      console.log(`No active lease for: ${rel}`);
    }
  }
  return released > 0 ? 0 : 0;
}

function cmdHandoff(stateDir: string, args: string[]): number {
  const limit = Number(parseFlag(args, '--limit', '10') || '10');
  const entries = readRecentHandoffs(stateDir, Number.isFinite(limit) && limit > 0 ? limit : 10);
  if (entries.length === 0) {
    console.log('No cross-model handoffs recorded yet (.claude/state/handoffs.jsonl).');
    return 0;
  }
  console.log(`Recent cross-model handoffs (newest first):`);
  for (const e of entries) {
    const tgt = e.target || 'claude';
    const sha = e.sha ? ` (${e.sha})` : '';
    const files = e.files.length > 0 ? ` [${e.files.slice(0, 5).join(', ')}${e.files.length > 5 ? ', …' : ''}]` : '';
    console.log(`  [${e.ts}] ${shortId(e.sessionId)} [${tgt}] ${e.kind}${sha}: ${e.summary}${files}`);
  }
  return 0;
}

function cmdCleanup(stateDir: string): number {
  ensureStateDirs(stateDir);
  let archived = 0;
  let removed = 0;
  for (const file of listSessionFiles(stateDir)) {
    const rec = readJsonSafe<SessionRecord>(file);
    if (!rec) continue;
    const age = ageMs(rec.lastSeenAt);
    if (age > STALE_MS) {
      try {
        releaseSessionLeases(stateDir, rec.sessionId);
        rmSync(file);
        removed++;
      } catch {}
    } else if (age > IDLE_MS) {
      try {
        releaseSessionLeases(stateDir, rec.sessionId);
        const dest = join(stateDir, 'sessions', '_archive', basename(file));
        renameSync(file, dest);
        archived++;
      } catch {}
    }
  }

  // Prune expired leases
  listActiveLeases(stateDir);

  // Drop empty inbox files older than 7 days.
  const inboxDir = join(stateDir, 'inbox');
  if (existsSync(inboxDir)) {
    try {
      for (const f of readdirSync(inboxDir)) {
        const p = join(inboxDir, f);
        try {
          const s = statSync(p);
          if (s.size === 0 && Date.now() - s.mtimeMs > 7 * 24 * 60 * 60 * 1000) {
            rmSync(p);
          } else if (s.size > 0) {
            const lines = readFileSync(p, 'utf8').split('\n').filter(Boolean);
            if (lines.length === 0) rmSync(p);
          }
        } catch {}
      }
    } catch {}
  }

  console.log(`Cleanup done. Archived: ${archived}. Removed: ${removed}.`);
  return 0;
}

function usage(): void {
  console.log(`peers — multi-instance coordination CLI (Claude / Codex / Cursor / Grok / Kimi)

Commands:
  peers list
  peers notify [--queue-only] <id-prefix-or-title-or-target> "<message>"
  peers locks [--minutes 10]
  peers claim <file...>
  peers release <file...|--all>
  peers handoff [--limit 10]
  peers cleanup
`);
}

async function main(): Promise<void> {
  const [, , cmd, ...rest] = process.argv;
  const stateDir = getStateDir();

  switch (cmd) {
    case 'list':
      process.exit(cmdList(stateDir));
      break;
    case 'notify':
      process.exit(await cmdNotify(stateDir, rest));
      break;
    case 'locks':
      process.exit(cmdLocks(stateDir, rest));
      break;
    case 'claim':
      process.exit(cmdClaim(stateDir, rest));
      break;
    case 'release':
      process.exit(cmdRelease(stateDir, rest));
      break;
    case 'handoff':
      process.exit(cmdHandoff(stateDir, rest));
      break;
    case 'cleanup':
      process.exit(cmdCleanup(stateDir));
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

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
