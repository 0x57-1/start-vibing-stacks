#!/usr/bin/env node
// @sv-version: 2.3.0
/**
 * `peers` — CLI for the multi-instance coordination layer (Claude / Codex / Cursor / Grok / Kimi / Webhooks).
 *
 * Usage:
 *   peers list [--json]                                                 List active + idle peer sessions, @roles, webhook peers & wake badges.
 *   peers role <slug|--clear> [--session <id>] [--json]                 Declare/clear a session role for `@role` addressing.
 *   peers notify [--queue-only] [--webhook-id <id>] [--webhook-url <u>] <id|@role|@grokbot|title|target> "<msg>"
 *                                                                       Actively wake & deliver to peer or external webhook peer (e.g. `@grokbot`).
 *   peers ask [--wait [60s]] [--force-wait] [--queue-only] [--webhook-id <id>] [--webhook-url <u>] <target> "<q>"
 *                                                                       Start a tracked Q&A thread (threadId), wake peer with reply
 *                                                                       instructions, and optionally wait for the reply.
 *   peers reply [--no-wake] [--queue-only] <threadId> "<answer>"        Reply to a tracked thread (wakes/notifies the requester).
 *   peers history [--thread <id>] [--limit 20] [--json]                 Read persistent conversation history (.claude/state/threads.jsonl).
 *   peers webhook <list|set|remove> [...]                               Manage user-local external webhook peers (`~/.svs/webhooks.json`, 0o600).
 *   peers locks [--minutes 10] [--json]                                 Show active file leases + recent touches.
 *   peers claim <file...> [--json]                                      Acquire explicit file lease(s) before editing.
 *   peers release <file...|--all> [--json]                              Release file lease(s) immediately.
 *   peers handoff [--limit 10] [--json]                                 Show recent cross-model commits/handoffs.
 *   peers cleanup [--json]                                              Archive idle sessions, remove stale locks/sessions.
 *
 * Exit codes:
 *   0  success (and at least one peer for `list`)
 *   1  argument / state error
 *   2  no peers found (for `list`) or lease conflict (for `claim`)
 *   3  timeout waiting for reply (for `ask --wait`)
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
  appendThreadEntry,
  classifyAge,
  ensureStateDirs,
  findRepliesForThread,
  findThreadLatest,
  formatPeer,
  getFileLease,
  getProjectDir,
  getStateDir,
  getThreadsPath,
  heartbeat,
  isFileDirtyInGit,
  listActiveLeases,
  listSessionFiles,
  newMessageId,
  newThreadId,
  normalizeRole,
  nowIso,
  readJsonSafe,
  readRecentHandoffs,
  readThreadEntries,
  releaseFileLease,
  releaseSessionLeases,
  shortId,
  tailFileTouches,
  toProjectRelativePath,
  type SessionRecord,
  type SvsTarget,
  type ThreadEntry,
} from './_state.js';
import {
  describeWakeCapability,
  loadWebhookPeers,
  removeWebhookPeer,
  resolveWebhookPeer,
  saveWebhookPeer,
  summarizeWebhookPeer,
  wakePeerSession,
  wakeWebhookPeer,
  type WebhookPeerConfig,
} from './_wake.js';

interface CommonFlags {
  json: boolean;
  fromSession?: string;
  targetHint?: SvsTarget;
  rest: string[];
}

function extractCommonFlags(args: string[]): CommonFlags {
  let json = false;
  let fromSession: string | undefined;
  let targetHint: SvsTarget | undefined;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--json') {
      json = true;
    } else if (a === '--from' && args[i + 1]) {
      fromSession = args[++i];
    } else if (a.startsWith('--from=')) {
      fromSession = a.slice('--from='.length);
    } else if (a === '--target-hint' && args[i + 1]) {
      targetHint = args[++i] as SvsTarget;
    } else if (a.startsWith('--target-hint=')) {
      targetHint = a.slice('--target-hint='.length) as SvsTarget;
    } else {
      rest.push(a);
    }
  }
  return { json, fromSession, targetHint, rest };
}

function parseFlag(args: string[], flag: string, fallback?: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === flag) return args[i + 1];
    if (a.startsWith(`${flag}=`)) return a.slice(flag.length + 1);
  }
  return fallback;
}

/** Parse durations like `60`, `60s`, `2m`, `500ms` into milliseconds. */
export function parseDurationMs(raw: string | undefined, defaultMs = 60_000): number {
  if (!raw) return defaultMs;
  const s = raw.trim().toLowerCase();
  const m = /^(\d+(?:\.\d+)?)(ms|s|m)?$/.exec(s);
  if (!m) return NaN;
  const val = Number(m[1]);
  const unit = m[2] || 's';
  if (!Number.isFinite(val) || val < 0) return NaN;
  if (unit === 'ms') return Math.round(val);
  if (unit === 'm') return Math.round(val * 60_000);
  return Math.round(val * 1000);
}

function loadSessions(stateDir: string): SessionRecord[] {
  const out: SessionRecord[] = [];
  for (const file of listSessionFiles(stateDir)) {
    const rec = readJsonSafe<SessionRecord>(file);
    if (rec) out.push(rec);
  }
  return out;
}

function socketMatchesHostPid(socketPath: string | undefined, pid: number): boolean {
  if (!socketPath || pid <= 0) return false;
  const normalized = socketPath.replace(/\\/g, '/');
  return normalized.endsWith(`/${pid}.sock`) || normalized.endsWith(`/${pid}`);
}

export function findCurrentSessionId(
  stateDir: string,
  override?: string,
  targetHint?: SvsTarget
): string | null {
  if (override) return override;
  const fromEnv =
    process.env['CLAUDE_SESSION_ID'] ||
    process.env['SVS_SESSION_ID'] ||
    process.env['CODEX_THREAD_ID'] ||
    process.env['GROK_SESSION_ID'] ||
    process.env['KIMI_SESSION_ID'];
  if (fromEnv) return fromEnv;

  const sessions = loadSessions(stateDir).filter((s) => ageMs(s.lastSeenAt) < ACTIVE_MS);

  // 1. Exact Claude per-session inbox socket match (unique per live Claude Code window).
  const envSock = process.env['CLAUDE_CODE_MESSAGING_SOCKET']?.trim();
  if (envSock) {
    const bySock = sessions.find((s) => s.messagingSocket?.trim() === envSock);
    if (bySock) return bySock.sessionId;
  }

  // 2. Exact host CLI PID match (svs-mcp.mjs / svs-run.mjs / svs-bridge.mjs propagate SVS_HOST_PPID).
  //    Also matches Claude's per-PID socket filename (`/tmp/cc-socks/<claude_pid>.sock`) so already-running
  //    sessions whose JSON was created before SVS_HOST_PPID still attribute accurately across multiple windows.
  const hostPpidRaw = Number(process.env['SVS_HOST_PPID']);
  const candidatePids = [
    ...(Number.isInteger(hostPpidRaw) && hostPpidRaw > 0 ? [hostPpidRaw] : []),
    ...(Number.isInteger(process.ppid) && process.ppid > 0 ? [process.ppid] : []),
  ];
  for (const pid of candidatePids) {
    const byPid = sessions.find(
      (s) => s.ppid === pid || socketMatchesHostPid(s.messagingSocket, pid)
    );
    if (byPid) return byPid.sessionId;
  }

  // 3. Fallback: most recently active session matching targetHint, or sole active session.
  if (targetHint) {
    const sameTarget = sessions
      .filter((s) => (s.target || 'claude') === targetHint)
      .sort((a, b) => ageMs(a.lastSeenAt) - ageMs(b.lastSeenAt));
    if (sameTarget.length > 0) return sameTarget[0]!.sessionId;
  }
  if (sessions.length === 1) return sessions[0]!.sessionId;
  return null;
}

function formatFromLabel(fromSessionId: string, fromRec?: SessionRecord, fallbackTarget?: SvsTarget): string {
  const tgt = fromRec?.target || fallbackTarget || 'cli';
  const roleTag = fromRec?.role ? ` @${fromRec.role}` : '';
  return fromRec?.title
    ? `${shortId(fromSessionId)} [${tgt}${roleTag}] "${fromRec.title}"`
    : `${shortId(fromSessionId)} [${tgt}${roleTag}]`;
}

function resolveTargetPeer(
  stateDir: string,
  rawTarget: string,
  selfSessionId: string | null
): { peer?: SessionRecord; error?: string; matches?: SessionRecord[] } {
  const all = loadSessions(stateDir).filter((s) => ageMs(s.lastSeenAt) < STALE_MS);

  // Explicit @role addressing (`@reviewer`, `@coder`, `@planner`, ...)
  if (rawTarget.startsWith('@')) {
    const wantedRole = normalizeRole(rawTarget);
    if (!wantedRole) {
      return { error: `Invalid role "${rawTarget}". Use alphanumeric/hyphen slugs like @reviewer or @coder.` };
    }
    let roleMatches = all.filter((s) => s.role === wantedRole);
    if (selfSessionId && roleMatches.length > 1) {
      const withoutSelf = roleMatches.filter((s) => s.sessionId !== selfSessionId);
      if (withoutSelf.length > 0) roleMatches = withoutSelf;
    }
    if (roleMatches.length === 0) {
      return {
        error: `No peer session has role "@${wantedRole}". Assign one with \`peers role ${wantedRole}\` or run \`peers list\`.`,
      };
    }
    if (roleMatches.length > 1) {
      return {
        error: `Ambiguous role "@${wantedRole}" — ${roleMatches.length} matches`,
        matches: roleMatches,
      };
    }
    return { peer: roleMatches[0]! };
  }

  const normalizedRole = normalizeRole(rawTarget);
  let matches = all.filter((s) => {
    if (s.sessionId.startsWith(rawTarget)) return true;
    if (normalizedRole && s.role === normalizedRole) return true;
    if (s.title && s.title.toLowerCase().includes(rawTarget.toLowerCase())) return true;
    if (s.target && s.target.toLowerCase() === rawTarget.toLowerCase()) return true;
    return false;
  });

  if (selfSessionId && matches.length > 1) {
    const withoutSelf = matches.filter((s) => s.sessionId !== selfSessionId);
    if (withoutSelf.length > 0) matches = withoutSelf;
  }

  if (matches.length === 0) {
    return { error: `No peer session matches "${rawTarget}". Run \`peers list\`.` };
  }
  if (matches.length > 1) {
    return { error: `Ambiguous target "${rawTarget}" — ${matches.length} matches`, matches };
  }
  return { peer: matches[0]! };
}

function printJson(obj: unknown): void {
  console.log(JSON.stringify(obj, null, 2));
}

function cmdList(stateDir: string, common: CommonFlags): number {
  const all = loadSessions(stateDir);
  const fresh = all.filter((s) => ageMs(s.lastSeenAt) < IDLE_MS);
  fresh.sort((a, b) => ageMs(a.lastSeenAt) - ageMs(b.lastSeenAt));
  const webhookPeers = [...loadWebhookPeers().values()].map(summarizeWebhookPeer);

  if (common.json) {
    printJson({
      projectDir: getProjectDir(),
      peers: fresh.map((s) => ({
        sessionId: s.sessionId,
        shortId: shortId(s.sessionId),
        target: s.target || 'claude',
        role: s.role || null,
        title: s.title,
        gitBranch: s.gitBranch || null,
        status: classifyAge(ageMs(s.lastSeenAt)),
        idleSeconds: Math.round(ageMs(s.lastSeenAt) / 1000),
        wakeCapability: describeWakeCapability(s),
        filesTouched: s.filesTouched || [],
      })),
      webhookPeers,
    });
    return fresh.length === 0 && webhookPeers.length === 0 ? 2 : 0;
  }

  if (fresh.length === 0 && webhookPeers.length === 0) {
    console.log('No peer sessions in this project.');
    return 2;
  }
  if (fresh.length > 0) {
    console.log(`Sessions registered for ${getProjectDir()}:`);
    for (const s of fresh) {
      console.log(`  ${formatPeer(s)} · ${describeWakeCapability(s)}`);
    }
  } else {
    console.log(`No local peer sessions registered for ${getProjectDir()}.`);
  }
  if (webhookPeers.length > 0) {
    console.log('External webhook peers:');
    for (const w of webhookPeers) {
      const authTag = w.hasSecret
        ? 'bearer-auth'
        : w.allowUnauthenticated
          ? 'unauthenticated'
          : 'missing-secret';
      console.log(`  ${w.handle} [webhook] "${w.label}" -> ${w.host} (${authTag}, ${w.source}) · ${w.wakeCapability}`);
    }
  }
  return 0;
}

function cmdRole(stateDir: string, args: string[], common: CommonFlags): number {
  let clear = false;
  let explicitSession: string | undefined;
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--clear' || a === '--unset') {
      clear = true;
    } else if (a === '--session' && args[i + 1]) {
      explicitSession = args[++i];
    } else if (a.startsWith('--session=')) {
      explicitSession = a.slice('--session='.length);
    } else {
      positional.push(a);
    }
  }

  if (!clear && positional.length === 0) {
    const msg = 'Usage: peers role <slug|--clear> [--session <id>]';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const sessionId = findCurrentSessionId(
    stateDir,
    explicitSession || common.fromSession,
    common.targetHint
  );
  if (!sessionId) {
    const msg = 'Cannot determine current session id. Pass --session <id> or set CLAUDE_SESSION_ID / SVS_SESSION_ID.';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const rawRole = clear ? '' : positional[0]!;
  const normalized = clear ? undefined : normalizeRole(rawRole);
  if (!clear && !normalized) {
    const msg = `Invalid role "${rawRole}". Use 1-32 lowercase alphanumeric/hyphen/underscore chars (e.g. reviewer, coder, planner).`;
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const updated = heartbeat(stateDir, sessionId, clear ? 'peers:role:clear' : `peers:role:${normalized}`, {
    role: clear ? '' : normalized,
    ...(common.targetHint ? { target: common.targetHint } : {}),
  });

  if (common.json) {
    printJson({
      ok: true,
      sessionId: updated.sessionId,
      shortId: shortId(updated.sessionId),
      role: updated.role || null,
      target: updated.target || 'claude',
      title: updated.title,
    });
    return 0;
  }

  if (clear) {
    console.log(`Cleared role on session ${shortId(updated.sessionId)} [${updated.target || 'claude'}] "${updated.title}".`);
  } else {
    console.log(
      `Assigned role @${updated.role} to session ${shortId(updated.sessionId)} [${updated.target || 'claude'}] "${updated.title}".`
    );
  }
  return 0;
}

async function dispatchWebhookPeer(
  stateDir: string,
  webhookPeer: WebhookPeerConfig,
  kind: 'notify' | 'ask',
  message: string,
  fromSessionId: string,
  fromRec: SessionRecord | undefined,
  common: CommonFlags,
  opts: { waitRequested?: boolean; forceWait?: boolean; waitMs?: number } = {}
): Promise<number> {
  const projectDir = getProjectDir();
  const projectName = basename(projectDir);
  const fromTarget = fromRec?.target || common.targetHint;
  const fromTitle = fromRec?.title;
  const fromRole = fromRec?.role;
  const threadId = newThreadId();
  const ts = nowIso();

  const wake = await wakeWebhookPeer(webhookPeer, {
    from: fromTarget || 'cli',
    project: projectName,
    session_id: shortId(fromSessionId),
    message,
    thread_id: threadId,
    kind,
    ...(fromRole ? { from_role: fromRole } : {}),
    ...(fromTitle ? { from_title: fromTitle } : {}),
    advisory: true,
  });

  if (!wake.delivered) {
    if (common.json) {
      printJson({
        ok: false,
        threadId,
        delivery: 'failed',
        transport: wake.transport,
        error: wake.detail,
        to: {
          handle: `@${webhookPeer.name}`,
          target: 'webhook',
          host: webhookPeer.host,
          label: webhookPeer.label || webhookPeer.name,
        },
      });
    } else {
      console.error(`Failed to deliver to webhook @${webhookPeer.name}: ${wake.detail}`);
    }
    return 1;
  }

  appendThreadEntry(stateDir, {
    id: newMessageId(),
    threadId,
    kind,
    ts,
    fromSessionId,
    fromTitle,
    fromTarget,
    fromRole,
    toSessionId: `webhook:${webhookPeer.name}`,
    toTitle: webhookPeer.label || webhookPeer.name,
    toTarget: 'webhook',
    toRole: webhookPeer.name,
    message,
    delivery: 'woke',
    transport: 'webhook',
  });

  if (kind === 'ask' && opts.waitRequested && !opts.forceWait) {
    if (common.json) {
      printJson({
        ok: true,
        status: 'webhook_dispatched_no_local_reply',
        threadId,
        delivery: 'woke',
        transport: 'webhook',
        detail: wake.detail,
        reply: null,
        hint: `Webhook @${webhookPeer.name} was woken asynchronously (${webhookPeer.host}); remote webhooks report back in the user's chat rather than local threads.jsonl.`,
        to: {
          handle: `@${webhookPeer.name}`,
          target: 'webhook',
          host: webhookPeer.host,
          label: webhookPeer.label || webhookPeer.name,
        },
      });
    } else {
      console.log(
        `Dispatched to webhook @${webhookPeer.name} (${webhookPeer.host}) on thread ${threadId} (${wake.detail}).\n` +
          `Skipped --wait because remote webhooks reply in the user's chat rather than local threads.jsonl.`
      );
    }
    return 0;
  }

  if (kind === 'ask' && opts.waitRequested && opts.forceWait && opts.waitMs) {
    const reply = await waitForThreadReply(stateDir, threadId, ts, fromSessionId, opts.waitMs);
    if (reply) {
      if (common.json) {
        printJson({
          ok: true,
          status: 'replied',
          threadId,
          delivery: 'woke',
          transport: 'webhook',
          reply: {
            id: reply.id,
            ts: reply.ts,
            fromSessionId: reply.fromSessionId,
            fromTitle: reply.fromTitle || null,
            fromTarget: reply.fromTarget || null,
            fromRole: reply.fromRole || null,
            message: reply.message,
          },
        });
      } else {
        console.log(`Reply on thread ${threadId} from ${shortId(reply.fromSessionId)}:\n${reply.message}`);
      }
      return 0;
    }
    if (common.json) {
      printJson({ ok: false, status: 'timeout', threadId, delivery: 'woke', transport: 'webhook', waitMs: opts.waitMs, reply: null });
    } else {
      console.error(`Timed out after ${Math.round(opts.waitMs / 1000)}s waiting for reply on thread ${threadId}.`);
    }
    return 3;
  }

  if (common.json) {
    printJson({
      ok: true,
      ...(kind === 'ask' ? { status: 'woke_no_wait', reply: null } : {}),
      threadId,
      delivery: 'woke',
      transport: 'webhook',
      detail: wake.detail,
      to: {
        handle: `@${webhookPeer.name}`,
        target: 'webhook',
        host: webhookPeer.host,
        label: webhookPeer.label || webhookPeer.name,
      },
    });
  } else {
    console.log(
      `Woke & delivered to webhook @${webhookPeer.name} "${webhookPeer.label || webhookPeer.name}" via webhook (${wake.detail}).`
    );
  }
  return 0;
}

async function cmdNotify(stateDir: string, args: string[], common: CommonFlags): Promise<number> {
  let queueOnly = false;
  let webhookId: string | undefined;
  let webhookUrl: string | undefined;
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--queue-only' || a === '--passive') {
      queueOnly = true;
    } else if (a === '--wake' || a === '--active') {
      queueOnly = false;
    } else if (a === '--webhook-id' && args[i + 1]) {
      webhookId = args[++i];
    } else if (a.startsWith('--webhook-id=')) {
      webhookId = a.slice('--webhook-id='.length);
    } else if (a === '--webhook-url' && args[i + 1]) {
      webhookUrl = args[++i];
    } else if (a.startsWith('--webhook-url=')) {
      webhookUrl = a.slice('--webhook-url='.length);
    } else {
      positional.push(a);
    }
  }

  if (positional.length < 2) {
    const msg = 'Usage: peers notify [--queue-only] [--webhook-id <id>] [--webhook-url <url>] <id|@role|@grokbot|title|target> "<message>"';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }
  const targetArg = positional[0]!;
  const message = positional.slice(1).join(' ');
  if (!message.trim()) {
    const msg = 'Empty message — nothing to send.';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const fromSessionId = findCurrentSessionId(stateDir, common.fromSession, common.targetHint) || 'cli';
  const fromRec = loadSessions(stateDir).find((s) => s.sessionId === fromSessionId);

  if (webhookId || webhookUrl) {
    const wh = resolveWebhookPeer(targetArg, { webhookId, webhookUrl });
    if (!wh.peer) {
      if (common.json) printJson({ ok: false, error: wh.error || 'Failed to resolve webhook peer.' });
      else console.error(wh.error || 'Failed to resolve webhook peer.');
      return 1;
    }
    return dispatchWebhookPeer(stateDir, wh.peer, 'notify', message, fromSessionId, fromRec, common);
  }

  const resolved = resolveTargetPeer(stateDir, targetArg, fromSessionId === 'cli' ? null : fromSessionId);
  if (!resolved.peer) {
    const wh = resolveWebhookPeer(targetArg);
    if (wh.peer) {
      return dispatchWebhookPeer(stateDir, wh.peer, 'notify', message, fromSessionId, fromRec, common);
    }
    const errMsg = wh.error || resolved.error;
    if (common.json) {
      printJson({
        ok: false,
        error: errMsg,
        matches: resolved.matches?.map((m) => formatPeer(m)),
      });
    } else {
      console.error(errMsg);
      if (resolved.matches) {
        for (const m of resolved.matches) console.error(`  - ${formatPeer(m)}`);
        console.error('Use a longer id prefix to disambiguate.');
      }
    }
    return 1;
  }

  const target_ = resolved.peer;
  const fromTitle = fromRec?.title;
  const fromTarget = fromRec?.target || common.targetHint;
  const fromRole = fromRec?.role;
  const fromLabel = formatFromLabel(fromSessionId, fromRec, common.targetHint);
  const threadId = newThreadId();
  const ts = nowIso();

  if (!queueOnly) {
    const wake = await wakePeerSession(target_, fromLabel, message, {
      meta: { kind: 'notify', threadId },
    });
    if (wake.delivered) {
      appendThreadEntry(stateDir, {
        id: newMessageId(),
        threadId,
        kind: 'notify',
        ts,
        fromSessionId,
        fromTitle,
        fromTarget,
        fromRole,
        toSessionId: target_.sessionId,
        toTitle: target_.title,
        toTarget: target_.target,
        toRole: target_.role,
        message,
        delivery: 'woke',
        transport: wake.transport,
      });
      if (common.json) {
        printJson({
          ok: true,
          threadId,
          delivery: 'woke',
          transport: wake.transport,
          detail: wake.detail,
          to: {
            sessionId: target_.sessionId,
            shortId: shortId(target_.sessionId),
            target: target_.target || 'claude',
            role: target_.role || null,
            title: target_.title,
          },
        });
      } else {
        console.log(
          `Woke & delivered to ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" via ${wake.transport} (${wake.detail}).`
        );
      }
      return 0;
    }

    appendInbox(stateDir, target_.sessionId, {
      ts,
      fromSessionId,
      fromTitle,
      fromTarget,
      fromRole,
      message,
      kind: 'notify',
      threadId,
    });
    appendThreadEntry(stateDir, {
      id: newMessageId(),
      threadId,
      kind: 'notify',
      ts,
      fromSessionId,
      fromTitle,
      fromTarget,
      fromRole,
      toSessionId: target_.sessionId,
      toTitle: target_.title,
      toTarget: target_.target,
      toRole: target_.role,
      message,
      delivery: 'queued',
      transport: wake.transport,
    });
    if (common.json) {
      printJson({
        ok: true,
        threadId,
        delivery: 'queued',
        transport: wake.transport,
        detail: wake.detail,
        to: {
          sessionId: target_.sessionId,
          shortId: shortId(target_.sessionId),
          target: target_.target || 'claude',
          role: target_.role || null,
          title: target_.title,
        },
      });
    } else {
      console.log(
        `Active wake unavailable (${wake.detail}); queued in SVS inbox for ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" (delivered on next tool/prompt).`
      );
    }
    return 0;
  }

  appendInbox(stateDir, target_.sessionId, {
    ts,
    fromSessionId,
    fromTitle,
    fromTarget,
    fromRole,
    message,
    kind: 'notify',
    threadId,
  });
  appendThreadEntry(stateDir, {
    id: newMessageId(),
    threadId,
    kind: 'notify',
    ts,
    fromSessionId,
    fromTitle,
    fromTarget,
    fromRole,
    toSessionId: target_.sessionId,
    toTitle: target_.title,
    toTarget: target_.target,
    toRole: target_.role,
    message,
    delivery: 'queued',
    transport: 'queue-only',
  });
  if (common.json) {
    printJson({
      ok: true,
      threadId,
      delivery: 'queued',
      transport: 'queue-only',
      to: {
        sessionId: target_.sessionId,
        shortId: shortId(target_.sessionId),
        target: target_.target || 'claude',
        role: target_.role || null,
        title: target_.title,
      },
    });
  } else {
    console.log(
      `Queued message for ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" (delivered on next tool/prompt).`
    );
  }
  return 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForThreadReply(
  stateDir: string,
  threadId: string,
  afterTsIso: string,
  excludeSessionId: string,
  waitMs: number
): Promise<ThreadEntry | null> {
  const deadline = Date.now() + waitMs;
  const threadsPath = getThreadsPath(stateDir);
  let lastSize = -1;
  let lastMtimeMs = -1;

  while (Date.now() <= deadline) {
    try {
      if (existsSync(threadsPath)) {
        const st = statSync(threadsPath);
        if (st.size !== lastSize || st.mtimeMs !== lastMtimeMs) {
          lastSize = st.size;
          lastMtimeMs = st.mtimeMs;
          const replies = findRepliesForThread(stateDir, threadId, afterTsIso, excludeSessionId);
          if (replies.length > 0) return replies[replies.length - 1]!;
        }
      }
    } catch {}
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(150, remaining));
  }
  return null;
}

async function cmdAsk(stateDir: string, args: string[], common: CommonFlags): Promise<number> {
  let queueOnly = false;
  let forceWait = false;
  let waitMs = 0;
  let waitRequested = false;
  let webhookId: string | undefined;
  let webhookUrl: string | undefined;
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--queue-only' || a === '--passive') {
      queueOnly = true;
    } else if (a === '--force-wait') {
      forceWait = true;
    } else if (a === '--webhook-id' && args[i + 1]) {
      webhookId = args[++i];
    } else if (a.startsWith('--webhook-id=')) {
      webhookId = a.slice('--webhook-id='.length);
    } else if (a === '--webhook-url' && args[i + 1]) {
      webhookUrl = args[++i];
    } else if (a.startsWith('--webhook-url=')) {
      webhookUrl = a.slice('--webhook-url='.length);
    } else if (a === '--wait') {
      waitRequested = true;
      const next = args[i + 1];
      if (next && /^\d+(?:\.\d+)?(?:ms|s|m)?$/i.test(next)) {
        waitMs = parseDurationMs(next, 60_000);
        i++;
      } else {
        waitMs = 60_000;
      }
    } else if (a.startsWith('--wait=')) {
      waitRequested = true;
      waitMs = parseDurationMs(a.slice('--wait='.length), 60_000);
    } else {
      positional.push(a);
    }
  }

  if (waitRequested && (!Number.isFinite(waitMs) || waitMs <= 0)) {
    const msg = '--wait must be a positive duration like 30s, 60s, 2m, or 500ms.';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  if (positional.length < 2) {
    const msg = 'Usage: peers ask [--wait [60s]] [--force-wait] [--queue-only] [--webhook-id <id>] [--webhook-url <url>] <id|@role|@grokbot|title|target> "<question>"';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const targetArg = positional[0]!;
  const question = positional.slice(1).join(' ');
  if (!question.trim()) {
    const msg = 'Empty question — nothing to send.';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const fromSessionId = findCurrentSessionId(stateDir, common.fromSession, common.targetHint) || 'cli';
  const fromRec = loadSessions(stateDir).find((s) => s.sessionId === fromSessionId);

  if (webhookId || webhookUrl) {
    const wh = resolveWebhookPeer(targetArg, { webhookId, webhookUrl });
    if (!wh.peer) {
      if (common.json) printJson({ ok: false, error: wh.error || 'Failed to resolve webhook peer.' });
      else console.error(wh.error || 'Failed to resolve webhook peer.');
      return 1;
    }
    return dispatchWebhookPeer(stateDir, wh.peer, 'ask', question, fromSessionId, fromRec, common, {
      waitRequested,
      forceWait,
      waitMs,
    });
  }

  const resolved = resolveTargetPeer(stateDir, targetArg, fromSessionId === 'cli' ? null : fromSessionId);
  if (!resolved.peer) {
    const wh = resolveWebhookPeer(targetArg);
    if (wh.peer) {
      return dispatchWebhookPeer(stateDir, wh.peer, 'ask', question, fromSessionId, fromRec, common, {
        waitRequested,
        forceWait,
        waitMs,
      });
    }
    const errMsg = wh.error || resolved.error;
    if (common.json) {
      printJson({ ok: false, error: errMsg, matches: resolved.matches?.map((m) => formatPeer(m)) });
    } else {
      console.error(errMsg);
      if (resolved.matches) {
        for (const m of resolved.matches) console.error(`  - ${formatPeer(m)}`);
      }
    }
    return 1;
  }

  const target_ = resolved.peer;
  const fromTitle = fromRec?.title;
  const fromTarget = fromRec?.target || common.targetHint;
  const fromRole = fromRec?.role;
  const fromLabel = formatFromLabel(fromSessionId, fromRec, common.targetHint);
  const threadId = newThreadId();
  const msgId = newMessageId();
  const ts = nowIso();

  let delivery: 'woke' | 'queued' = 'queued';
  let transport = 'queue-only';
  let detail = 'queued via --queue-only';

  if (!queueOnly) {
    const wake = await wakePeerSession(target_, fromLabel, question, {
      meta: { kind: 'ask', threadId },
    });
    transport = wake.transport;
    detail = wake.detail;
    if (wake.delivered) {
      delivery = 'woke';
    } else {
      appendInbox(stateDir, target_.sessionId, {
        ts,
        fromSessionId,
        fromTitle,
        fromTarget,
        fromRole,
        message: question,
        kind: 'ask',
        threadId,
      });
    }
  } else {
    appendInbox(stateDir, target_.sessionId, {
      ts,
      fromSessionId,
      fromTitle,
      fromTarget,
      fromRole,
      message: question,
      kind: 'ask',
      threadId,
    });
  }

  appendThreadEntry(stateDir, {
    id: msgId,
    threadId,
    kind: 'ask',
    ts,
    fromSessionId,
    fromTitle,
    fromTarget,
    fromRole,
    toSessionId: target_.sessionId,
    toTitle: target_.title,
    toTarget: target_.target,
    toRole: target_.role,
    message: question,
    delivery,
    transport,
  });

  // Fast-fail when --wait was asked on an unwoken/inbox-only target (avoids burning 60s on idle Cursor IDE).
  if (waitRequested && delivery !== 'woke' && !forceWait) {
    if (common.json) {
      printJson({
        ok: true,
        status: 'queued_no_wake',
        threadId,
        delivery,
        transport,
        detail,
        reply: null,
        hint: `Target was not actively woken (${detail}). Check later via \`peers history --thread ${threadId}\` or re-run with --force-wait.`,
      });
    } else {
      console.log(
        `Asked ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" on thread ${threadId} (queued — active wake unavailable: ${detail}).\n` +
          `Skipped --wait to avoid idle timeout (pass --force-wait to wait anyway). Check replies later with: peers history --thread ${threadId}`
      );
    }
    return 0;
  }

  if (!waitRequested) {
    if (common.json) {
      printJson({
        ok: true,
        status: delivery === 'woke' ? 'woke_no_wait' : 'queued_no_wait',
        threadId,
        delivery,
        transport,
        detail,
        reply: null,
      });
    } else {
      console.log(
        delivery === 'woke'
          ? `Asked & woke ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" on thread ${threadId} via ${transport}. Check replies with: peers history --thread ${threadId}`
          : `Queued question for ${shortId(target_.sessionId)} [${target_.target || 'claude'}] "${target_.title}" on thread ${threadId} (${detail}).`
      );
    }
    return 0;
  }

  const reply = await waitForThreadReply(stateDir, threadId, ts, fromSessionId, waitMs);
  if (reply) {
    if (common.json) {
      printJson({
        ok: true,
        status: 'replied',
        threadId,
        delivery,
        transport,
        reply: {
          id: reply.id,
          ts: reply.ts,
          fromSessionId: reply.fromSessionId,
          fromTitle: reply.fromTitle || null,
          fromTarget: reply.fromTarget || null,
          fromRole: reply.fromRole || null,
          message: reply.message,
        },
      });
    } else {
      const fromTag = reply.fromRole ? ` [@${reply.fromRole}]` : '';
      console.log(
        `Reply on thread ${threadId} from ${shortId(reply.fromSessionId)}${fromTag} [${reply.fromTarget || 'peer'}]:\n${reply.message}`
      );
    }
    return 0;
  }

  if (common.json) {
    printJson({
      ok: false,
      status: 'timeout',
      threadId,
      delivery,
      transport,
      waitMs,
      reply: null,
    });
  } else {
    console.error(
      `Timed out after ${Math.round(waitMs / 1000)}s waiting for reply on thread ${threadId}. Check later with: peers history --thread ${threadId}`
    );
  }
  return 3;
}

async function cmdReply(stateDir: string, args: string[], common: CommonFlags): Promise<number> {
  let noWake = false;
  let queueOnly = false;
  const positional: string[] = [];

  for (const a of args) {
    if (a === '--no-wake') noWake = true;
    else if (a === '--queue-only' || a === '--passive') queueOnly = true;
    else positional.push(a);
  }

  if (positional.length < 2) {
    const msg = 'Usage: peers reply [--no-wake] [--queue-only] <threadId> "<answer>"';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const threadId = positional[0]!;
  const answer = positional.slice(1).join(' ');
  if (!answer.trim()) {
    const msg = 'Empty reply — nothing to send.';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const threadEntries = readThreadEntries(stateDir, { threadId, limit: 100 });
  if (threadEntries.length === 0) {
    const msg = `Thread "${threadId}" not found in .claude/state/threads.jsonl. Run \`peers history\`.`;
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }

  const fromSessionId = findCurrentSessionId(stateDir, common.fromSession, common.targetHint) || 'cli';
  // Find the latest message in the thread from someone else (fallback to root ask).
  const parent =
    [...threadEntries].reverse().find((e) => e.fromSessionId !== fromSessionId) ||
    threadEntries[0]!;

  const sessions = loadSessions(stateDir);
  const fromRec = sessions.find((s) => s.sessionId === fromSessionId);
  const toSessionId = parent.fromSessionId;
  const toRec = sessions.find((s) => s.sessionId === toSessionId);
  const fromLabel = formatFromLabel(fromSessionId, fromRec, common.targetHint);
  const ts = nowIso();
  const replyId = newMessageId();

  let delivery: 'woke' | 'queued' | 'recorded' = 'recorded';
  let transport: string | undefined = 'threads-log';
  let detail = 'recorded in thread history';

  // Persist reply FIRST so any waiting `peers ask --wait` wakes immediately (<150ms).
  const entry: ThreadEntry = {
    id: replyId,
    threadId,
    replyTo: parent.id,
    kind: 'reply',
    ts,
    fromSessionId,
    fromTitle: fromRec?.title,
    fromTarget: fromRec?.target || common.targetHint,
    fromRole: fromRec?.role,
    toSessionId,
    toTitle: toRec?.title || parent.fromTitle,
    toTarget: toRec?.target || parent.fromTarget,
    toRole: toRec?.role || parent.fromRole,
    message: answer,
    delivery,
    transport,
  };
  appendThreadEntry(stateDir, entry);

  // Also deliver to requester if they are a registered peer session (anti-loop reply meta).
  if (!noWake && toRec && toSessionId !== 'cli' && toSessionId !== fromSessionId) {
    if (!queueOnly) {
      const wake = await wakePeerSession(toRec, fromLabel, answer, {
        meta: { kind: 'reply', threadId, replyTo: parent.id },
      });
      transport = wake.transport;
      detail = wake.detail;
      if (wake.delivered) {
        delivery = 'woke';
      } else {
        delivery = 'queued';
        appendInbox(stateDir, toRec.sessionId, {
          ts,
          fromSessionId,
          fromTitle: fromRec?.title,
          fromTarget: fromRec?.target || common.targetHint,
          fromRole: fromRec?.role,
          message: answer,
          kind: 'reply',
          threadId,
          replyTo: parent.id,
        });
      }
    } else {
      delivery = 'queued';
      transport = 'queue-only';
      detail = 'queued via --queue-only';
      appendInbox(stateDir, toRec.sessionId, {
        ts,
        fromSessionId,
        fromTitle: fromRec?.title,
        fromTarget: fromRec?.target || common.targetHint,
        fromRole: fromRec?.role,
        message: answer,
        kind: 'reply',
        threadId,
        replyTo: parent.id,
      });
    }
  }

  if (common.json) {
    printJson({
      ok: true,
      id: replyId,
      threadId,
      replyTo: parent.id,
      toSessionId,
      delivery,
      transport,
      detail,
    });
  } else {
    console.log(
      `Replied on thread ${threadId} -> ${shortId(toSessionId)} (${delivery}${transport ? ` via ${transport}` : ''}).`
    );
  }
  return 0;
}

function cmdHistory(stateDir: string, args: string[], common: CommonFlags): number {
  const threadId = parseFlag(args, '--thread');
  const limitRaw = Number(parseFlag(args, '--limit', '20') || '20');
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 20;
  const entries = readThreadEntries(stateDir, { threadId, limit });

  if (common.json) {
    printJson({
      threadId: threadId || null,
      count: entries.length,
      entries,
    });
    return 0;
  }

  if (entries.length === 0) {
    console.log(
      threadId
        ? `No messages found for thread ${threadId}.`
        : 'No peer conversation history recorded yet (.claude/state/threads.jsonl).'
    );
    return 0;
  }

  console.log(
    threadId
      ? `Thread ${threadId} (${entries.length} message${entries.length === 1 ? '' : 's'}, oldest first):`
      : `Recent peer conversations (${entries.length}, newest first):`
  );
  for (const e of entries) {
    const fromRole = e.fromRole ? `@${e.fromRole} ` : '';
    const toRole = e.toRole ? `@${e.toRole} ` : '';
    const from = `${fromRole}${shortId(e.fromSessionId)}[${e.fromTarget || 'cli'}]`;
    const to = `${toRole}${shortId(e.toSessionId)}[${e.toTarget || 'peer'}]`;
    const tag = e.kind.toUpperCase();
    const via = e.transport ? ` via ${e.transport}` : '';
    console.log(`  [${e.ts}] ${e.threadId} ${tag} ${from} -> ${to} (${e.delivery}${via}): ${e.message}`);
  }
  return 0;
}

function cmdLocks(stateDir: string, args: string[], common: CommonFlags): number {
  const minutes = Number(parseFlag(args, '--minutes', '10') || '10');
  if (!Number.isFinite(minutes) || minutes <= 0) {
    const msg = '--minutes must be a positive number.';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }
  const projectDir = getProjectDir();
  const sessions = loadSessions(stateDir);
  const sessById = new Map(sessions.map((s) => [s.sessionId, s]));
  const leases = listActiveLeases(stateDir);
  const windowMs = minutes * 60 * 1000;
  const touches = tailFileTouches(stateDir, 1000).filter((t) => ageMs(t.ts) <= windowMs);

  type Row = { file: string; sessionId: string; ts: string; tool: string };
  const byFile = new Map<string, Row>();
  for (const t of touches) {
    const prev = byFile.get(t.file);
    if (!prev || Date.parse(t.ts) > Date.parse(prev.ts)) {
      byFile.set(t.file, { file: t.file, sessionId: t.sessionId, ts: t.ts, tool: t.tool });
    }
  }
  const rows = [...byFile.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));

  if (common.json) {
    printJson({
      leases: leases.map((l) => {
        const sess = sessById.get(l.sessionId);
        const dirty = isFileDirtyInGit(projectDir, l.file);
        return {
          file: l.file,
          sessionId: l.sessionId,
          shortId: shortId(l.sessionId),
          target: sess?.target || l.target || 'session',
          role: sess?.role || null,
          title: sess?.title || l.title || null,
          status: sess ? classifyAge(ageMs(sess.lastSeenAt)) : 'idle',
          dirty,
          ageSeconds: Math.round(ageMs(l.refreshedAt) / 1000),
        };
      }),
      recentTouches: rows.map((r) => {
        const sess = sessById.get(r.sessionId);
        return {
          file: r.file,
          sessionId: r.sessionId,
          shortId: shortId(r.sessionId),
          target: sess?.target || 'session',
          tool: r.tool,
          ageSeconds: Math.round(ageMs(r.ts) / 1000),
        };
      }),
    });
    return 0;
  }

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

  if (rows.length === 0) {
    console.log(`No file touches in the last ${minutes}min.`);
    return 0;
  }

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

function cmdClaim(stateDir: string, args: string[], common: CommonFlags): number {
  if (args.length === 0) {
    const msg = 'Usage: peers claim <file...>';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }
  const projectDir = getProjectDir();
  const sessionId =
    findCurrentSessionId(stateDir, common.fromSession, common.targetHint) || `cli-${process.pid}`;
  const sess = loadSessions(stateDir).find((s) => s.sessionId === sessionId);
  const claimed: string[] = [];
  const conflicts: Array<{ file: string; owner: string }> = [];

  for (const raw of args) {
    const rel = toProjectRelativePath(raw, projectDir);
    if (!rel) {
      if (!common.json) console.error(`Skipping outside-project path: ${raw}`);
      continue;
    }
    const existing = getFileLease(stateDir, rel);
    if (existing && existing.sessionId !== sessionId) {
      const owner = loadSessions(stateDir).find((s) => s.sessionId === existing.sessionId);
      if (owner && ageMs(owner.lastSeenAt) < ACTIVE_MS) {
        const ownerDesc = `${shortId(owner.sessionId)} [${owner.target || 'claude'}] "${owner.title}"`;
        conflicts.push({ file: rel, owner: ownerDesc });
        if (!common.json) console.error(`CONFLICT: ${rel} is leased by active peer ${ownerDesc}`);
        continue;
      }
    }
    acquireFileLease(stateDir, rel, {
      sessionId,
      target: sess?.target || common.targetHint,
      title: sess?.title || 'cli-claim',
      gitBranch: sess?.gitBranch,
    });
    claimed.push(rel);
    if (!common.json) console.log(`Claimed lease: ${rel}`);
  }

  if (common.json) {
    printJson({ ok: conflicts.length === 0, sessionId, claimed, conflicts });
  }
  return conflicts.length > 0 ? 2 : 0;
}

function cmdRelease(stateDir: string, args: string[], common: CommonFlags): number {
  if (args.length === 0) {
    const msg = 'Usage: peers release <file...|--all>';
    if (common.json) printJson({ ok: false, error: msg });
    else console.error(msg);
    return 1;
  }
  const projectDir = getProjectDir();
  if (args.includes('--all')) {
    const sessionId = findCurrentSessionId(stateDir, common.fromSession, common.targetHint);
    if (!sessionId) {
      const msg = 'Cannot determine current session id. Pass explicit file paths.';
      if (common.json) printJson({ ok: false, error: msg });
      else console.error(msg);
      return 1;
    }
    const n = releaseSessionLeases(stateDir, sessionId);
    if (common.json) printJson({ ok: true, releasedCount: n, sessionId });
    else console.log(`Released ${n} lease(s) for session ${shortId(sessionId)}.`);
    return 0;
  }
  const released: string[] = [];
  for (const raw of args) {
    const rel = toProjectRelativePath(raw, projectDir) || raw;
    if (releaseFileLease(stateDir, rel)) {
      released.push(rel);
      if (!common.json) console.log(`Released lease: ${rel}`);
    } else if (!common.json) {
      console.log(`No active lease for: ${rel}`);
    }
  }
  if (common.json) printJson({ ok: true, released });
  return 0;
}

function cmdHandoff(stateDir: string, args: string[], common: CommonFlags): number {
  const limit = Number(parseFlag(args, '--limit', '10') || '10');
  const entries = readRecentHandoffs(stateDir, Number.isFinite(limit) && limit > 0 ? limit : 10);
  if (common.json) {
    printJson({ count: entries.length, handoffs: entries });
    return 0;
  }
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

function cmdCleanup(stateDir: string, common: CommonFlags): number {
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

  listActiveLeases(stateDir);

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

  if (common.json) printJson({ ok: true, archived, removed });
  else console.log(`Cleanup done. Archived: ${archived}. Removed: ${removed}.`);
  return 0;
}

function cmdWebhook(args: string[], common: CommonFlags): number {
  const sub = args[0];
  const rest = args.slice(1);

  if (!sub || sub === 'list') {
    const list = [...loadWebhookPeers().values()].map(summarizeWebhookPeer);
    if (common.json) {
      printJson({ ok: true, count: list.length, webhookPeers: list });
      return 0;
    }
    if (list.length === 0) {
      console.log(
        'No external webhook peers configured. Set GROKBOT_WEBHOOK_ID + GROKBOT_WEBHOOK_SECRET or run:\n' +
          '  peers webhook set grokbot --id <webhook-id> --secret-env GROKBOT_WEBHOOK_SECRET'
      );
      return 0;
    }
    console.log(`Configured external webhook peers (${list.length}):`);
    for (const w of list) {
      const auth = w.hasSecret ? 'bearer-auth' : w.allowUnauthenticated ? 'unauthenticated' : 'missing-secret';
      console.log(`  ${w.handle} "${w.label}" -> ${w.host} (${auth}, ${w.source}) · ${w.wakeCapability}`);
    }
    return 0;
  }

  if (sub === 'set' || sub === 'add') {
    let id: string | undefined;
    let url: string | undefined;
    let secret: string | undefined;
    let secretEnv: string | undefined;
    let label: string | undefined;
    let allowUnauthenticated = false;
    const positional: string[] = [];

    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]!;
      if (a === '--id' && rest[i + 1]) id = rest[++i];
      else if (a.startsWith('--id=')) id = a.slice('--id='.length);
      else if (a === '--url' && rest[i + 1]) url = rest[++i];
      else if (a.startsWith('--url=')) url = a.slice('--url='.length);
      else if (a === '--secret' && rest[i + 1]) secret = rest[++i];
      else if (a.startsWith('--secret=')) secret = a.slice('--secret='.length);
      else if (a === '--secret-env' && rest[i + 1]) secretEnv = rest[++i];
      else if (a.startsWith('--secret-env=')) secretEnv = a.slice('--secret-env='.length);
      else if (a === '--label' && rest[i + 1]) label = rest[++i];
      else if (a.startsWith('--label=')) label = a.slice('--label='.length);
      else if (a === '--allow-unauthenticated') allowUnauthenticated = true;
      else positional.push(a);
    }

    const name = positional[0];
    if (!name || (!id && !url)) {
      const msg =
        'Usage: peers webhook set <name> (--id <webhook-id> | --url <https-url>) [--secret <val> | --secret-env <ENV_VAR>] [--label <text>]';
      if (common.json) printJson({ ok: false, error: msg });
      else console.error(msg);
      return 1;
    }

    const res = saveWebhookPeer(name, {
      id,
      url,
      secret,
      secretEnv,
      label,
      allowUnauthenticated,
    });
    if (!res.ok) {
      if (common.json) printJson({ ok: false, error: res.error });
      else console.error(res.error);
      return 1;
    }

    const loaded = loadWebhookPeers().get(res.name!);
    const summary = loaded ? summarizeWebhookPeer(loaded) : null;
    if (common.json) {
      printJson({ ok: true, path: res.path, peer: summary });
    } else {
      console.log(`Saved webhook peer @${res.name} in ${res.path} (0o600).`);
      if (summary && !summary.hasSecret && !summary.allowUnauthenticated) {
        console.log(
          `Note: Bearer secret is not set yet. Export ${secretEnv || 'GROKBOT_WEBHOOK_SECRET'} in your shell or add "secret" to ${res.path}.`
        );
      }
    }
    return 0;
  }

  if (sub === 'remove' || sub === 'rm' || sub === 'delete') {
    const name = rest[0];
    if (!name) {
      const msg = 'Usage: peers webhook remove <name>';
      if (common.json) printJson({ ok: false, error: msg });
      else console.error(msg);
      return 1;
    }
    const res = removeWebhookPeer(name);
    if (!res.ok) {
      const msg = `Invalid webhook peer name "${name}".`;
      if (common.json) printJson({ ok: false, error: msg });
      else console.error(msg);
      return 1;
    }
    if (common.json) printJson({ ok: true, removed: res.removed, name: res.name, path: res.path });
    else console.log(res.removed ? `Removed webhook peer @${res.name} from ${res.path}.` : `Webhook peer @${res.name} was not stored in ${res.path}.`);
    return 0;
  }

  const msg = `Unknown webhook subcommand "${sub}". Use: list | set | remove`;
  if (common.json) printJson({ ok: false, error: msg });
  else console.error(msg);
  return 1;
}

function usage(): void {
  console.log(`peers — multi-instance coordination CLI (Claude / Codex / Cursor / Grok / Kimi / Webhooks)

Commands:
  peers list [--json]
  peers role <slug|--clear> [--session <id>] [--json]
  peers notify [--queue-only] [--webhook-id <id>] [--webhook-url <url>] <id|@role|@grokbot|title|target> "<message>"
  peers ask [--wait [60s]] [--force-wait] [--queue-only] [--webhook-id <id>] [--webhook-url <url>] <id|@role|@grokbot|title|target> "<question>"
  peers reply [--no-wake] [--queue-only] <threadId> "<answer>"
  peers history [--thread <id>] [--limit 20] [--json]
  peers webhook <list|set|remove> [...]
  peers locks [--minutes 10] [--json]
  peers claim <file...> [--json]
  peers release <file...|--all> [--json]
  peers handoff [--limit 10] [--json]
  peers cleanup [--json]
`);
}

async function main(): Promise<void> {
  const [, , cmd, ...rawRest] = process.argv;
  const common = extractCommonFlags(rawRest);
  const rest = common.rest;
  const stateDir = getStateDir();

  switch (cmd) {
    case 'list':
      process.exit(cmdList(stateDir, common));
      break;
    case 'role':
      process.exit(cmdRole(stateDir, rest, common));
      break;
    case 'notify':
      process.exit(await cmdNotify(stateDir, rest, common));
      break;
    case 'ask':
      process.exit(await cmdAsk(stateDir, rest, common));
      break;
    case 'reply':
      process.exit(await cmdReply(stateDir, rest, common));
      break;
    case 'history':
      process.exit(cmdHistory(stateDir, rest, common));
      break;
    case 'webhook':
      process.exit(cmdWebhook(rest, common));
      break;
    case 'locks':
      process.exit(cmdLocks(stateDir, rest, common));
      break;
    case 'claim':
      process.exit(cmdClaim(stateDir, rest, common));
      break;
    case 'release':
      process.exit(cmdRelease(stateDir, rest, common));
      break;
    case 'handoff':
      process.exit(cmdHandoff(stateDir, rest, common));
      break;
    case 'cleanup':
      process.exit(cmdCleanup(stateDir, common));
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
