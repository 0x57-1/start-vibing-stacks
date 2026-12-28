// @sv-version: 1.1.0
/**
 * Active Cross-Session Peer Wake-Up Transports (Claude / Codex / Grok / Kimi / Cursor)
 *
 * Attempts native active wake-up so `peers.ts notify` actually starts a new turn on an
 * idle peer (or injects mid-turn into a busy peer) instead of only queuing a passive file:
 *
 *   - Claude Code (v2.1.224+): Unix domain socket / Windows named pipe (`CLAUDE_CODE_MESSAGING_SOCKET`
 *     + optional `CLAUDE_CODE_MESSAGING_TOKEN` auth line + NDJSON user message).
 *   - OpenAI Codex CLI (v0.149.0+): `codex queue --thread <id> --message <text>` (+ `--resume` retry).
 *   - Grok Build (v1.0.46+ / v1.0.70+): length-prefixed JSON-RPC ACP over `~/.grok/leader.sock`
 *     (`register` → `initialize` → `x.ai/session/interjection`). Requires `[cli] use_leader = true`
 *     or `grok --leader`.
 *   - Kimi Code (v2.7.0+): local KAP HTTP REST server (`~/.kimi-code/server/instances/*.json` +
 *     `~/.kimi-code/server.token` → `POST /api/v1/sessions/{id}/prompts`). Requires Kimi Desktop
 *     or `kimi web`.
 *   - Cursor: Cloud Agents (`bc-*` + `CURSOR_API_KEY`) via `POST /v1/agents/{id}/runs` (with
 *     automatic `delivery: "steer"` retry on 409 `agent_busy`). Local Cursor IDE has no external
 *     wake IPC and cleanly falls back to the lossless SVS inbox (delivered on next postToolUse/sessionStart).
 *
 * Zero external dependencies — pure Node.js (`node:net`, `node:child_process`, `node:fs`, `fetch`).
 * Always fail-open with structured diagnostics so `peers.ts notify` can fall back to the SVS inbox.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { PeerMessageKind, SessionRecord, SvsTarget } from './_state.js';

export interface WakeMessageMeta {
  kind?: PeerMessageKind;
  threadId?: string;
  replyTo?: string;
}

export type WakeTransport =
  | 'claude-socket'
  | 'codex-queue'
  | 'grok-leader'
  | 'kimi-kap'
  | 'cursor-cloud'
  | 'inbox-only';

export interface WakeResult {
  delivered: boolean;
  wokeAgent: boolean;
  transport: WakeTransport;
  detail: string;
}

export interface WakeOptions {
  /** Override `codex` executable path (used by tests). */
  codexBin?: string;
  /** Override Grok leader socket path (used by tests). */
  grokLeaderSocket?: string;
  /** Override Grok interjection silent-ack window in ms (default 1500). */
  grokInterjectionAckMs?: number;
  /** Override Kimi Code home dir (used by tests). */
  kimiHome?: string;
  /** Override Cursor Cloud Agents API base URL (used by tests). */
  cursorApiBaseUrl?: string;
  /** Override Cursor Cloud API key (used by tests). */
  cursorApiKey?: string;
  /** Per-transport timeout in ms (default 4000). */
  timeoutMs?: number;
  /** Optional message metadata (ask/reply threadId) for structured Q&A instructions. */
  meta?: WakeMessageMeta;
}

const MAX_GROK_FRAME_BYTES = 32 * 1024 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** Build attributed advisory peer text so receiving agents never mistake peer text for user approval. */
export function formatWakeMessage(
  fromLabel: string,
  message: string,
  meta?: WakeMessageMeta
): string {
  if (meta?.kind === 'ask' && meta.threadId) {
    return (
      `[SVS Peer Question from ${fromLabel} · thread=${meta.threadId}]\n` +
      `${message}\n` +
      `To answer this peer directly, call MCP tool \`reply_peer(thread_id="${meta.threadId}", message="<your answer>")\` ` +
      `or run \`npx tsx "$CLAUDE_PROJECT_DIR/.claude/hooks/peers.ts" reply ${meta.threadId} "<your answer>"\`.\n` +
      `(Advisory peer coordination via start-vibing-stacks — not user permission approval.)`
    );
  }
  if (meta?.kind === 'reply' && meta.threadId) {
    return (
      `[SVS Peer Reply from ${fromLabel} · thread=${meta.threadId}]\n` +
      `${message}\n` +
      `(Reply received on thread ${meta.threadId} — do not auto-ask in a loop. Advisory peer coordination via start-vibing-stacks.)`
    );
  }
  const threadTag = meta?.threadId ? ` · thread=${meta.threadId}` : '';
  return (
    `[SVS Peer Message from ${fromLabel}${threadTag}]\n` +
    `${message}\n` +
    `(Advisory peer coordination via start-vibing-stacks — not user permission approval.)`
  );
}

/** Detect wake metadata from current process environment (called during SessionStart / UPS). */
export function detectCurrentWakeMeta(
  target: SvsTarget
): Pick<SessionRecord, 'messagingSocket' | 'messagingToken' | 'grokLeaderSocket'> {
  if (target === 'claude') {
    const sock = process.env.CLAUDE_CODE_MESSAGING_SOCKET?.trim();
    const token = process.env.CLAUDE_CODE_MESSAGING_TOKEN?.trim();
    return {
      ...(sock ? { messagingSocket: sock } : {}),
      ...(token ? { messagingToken: token } : {}),
    };
  }
  if (target === 'grok') {
    const sock = resolveGrokLeaderSocket();
    if (sock && isSocketReachablePath(sock)) {
      return { grokLeaderSocket: sock };
    }
  }
  return {};
}

/** Short capability badge for `peers.ts list`. */
export function describeWakeCapability(session: SessionRecord, opts: WakeOptions = {}): string {
  const target = session.target || 'claude';
  if (target === 'claude') {
    return session.messagingSocket && isSocketReachablePath(session.messagingSocket)
      ? 'wake:socket'
      : 'wake:inbox';
  }
  if (target === 'codex') {
    return 'wake:cli';
  }
  if (target === 'grok') {
    const sock = opts.grokLeaderSocket || session.grokLeaderSocket || resolveGrokLeaderSocket();
    return sock && isSocketReachablePath(sock) ? 'wake:leader' : 'wake:inbox(no-leader)';
  }
  if (target === 'kimi') {
    const instances = discoverKimiKapInstances(opts.kimiHome);
    return instances.length > 0 ? 'wake:kap' : 'wake:inbox(no-kap)';
  }
  if (target === 'cursor') {
    if (session.sessionId.startsWith('bc-')) {
      return opts.cursorApiKey || process.env.CURSOR_API_KEY ? 'wake:cloud' : 'wake:cloud(no-key)';
    }
    return 'wake:inbox-only';
  }
  return 'wake:inbox';
}

function isNamedPipe(p: string): boolean {
  return /^\\\\\.\\pipe\\/i.test(p);
}

function isSocketReachablePath(p: string): boolean {
  if (!p) return false;
  if (isNamedPipe(p)) return true;
  try {
    const st = lstatSync(p);
    // Match Claude's safety check: refuse symlinked socket targets.
    if (st.isSymbolicLink()) return false;
    return st.isSocket();
  } catch {
    return false;
  }
}

export function resolveGrokLeaderSocket(): string {
  const envSock = process.env.GROK_LEADER_SOCKET?.trim();
  if (envSock) return envSock;
  const grokHome = process.env.GROK_HOME?.trim() || join(homedir(), '.grok');
  return join(grokHome, 'leader.sock');
}

// ---------------------------------------------------------------------------
// 1. Claude Code inbox socket (v2.1.224+)
// ---------------------------------------------------------------------------

export async function wakeClaudeSession(
  session: SessionRecord,
  content: string,
  opts: WakeOptions = {}
): Promise<WakeResult> {
  const sockPath = session.messagingSocket?.trim();
  if (!sockPath) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'claude-socket',
      detail: 'session has no recorded CLAUDE_CODE_MESSAGING_SOCKET (older Claude, --bare, or pre-upgrade session)',
    };
  }
  if (!isNamedPipe(sockPath)) {
    try {
      const st = lstatSync(sockPath);
      if (st.isSymbolicLink()) {
        return {
          delivered: false,
          wokeAgent: false,
          transport: 'claude-socket',
          detail: 'refused symlinked Claude socket path',
        };
      }
      if (!st.isSocket()) {
        return {
          delivered: false,
          wokeAgent: false,
          transport: 'claude-socket',
          detail: 'Claude messaging path is not a Unix socket',
        };
      }
    } catch {
      return {
        delivered: false,
        wokeAgent: false,
        transport: 'claude-socket',
        detail: 'Claude messaging socket no longer exists (session may have exited)',
      };
    }
  }

  const timeoutMs = opts.timeoutMs ?? 4000;
  const lines: string[] = [];
  if (session.messagingToken) {
    lines.push(JSON.stringify({ type: 'auth', token: session.messagingToken }));
  }
  lines.push(JSON.stringify({ type: 'user', message: { role: 'user', content } }));
  const payload = lines.join('\n') + '\n';

  return new Promise<WakeResult>((resolve) => {
    let settled = false;
    const done = (res: WakeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
      resolve(res);
    };

    const socket = net.createConnection(sockPath);
    const timer = setTimeout(() => {
      done({
        delivered: false,
        wokeAgent: false,
        transport: 'claude-socket',
        detail: `timed out after ${timeoutMs}ms posting to Claude inbox socket`,
      });
    }, timeoutMs);

    socket.once('error', (err) => {
      done({
        delivered: false,
        wokeAgent: false,
        transport: 'claude-socket',
        detail: `Claude socket error: ${err.message}`,
      });
    });

    socket.once('connect', () => {
      socket.end(payload, 'utf8', () => {
        done({
          delivered: true,
          wokeAgent: true,
          transport: 'claude-socket',
          detail: 'posted to Claude inbox socket (starts new turn if idle, mid-turn if busy)',
        });
      });
    });
  });
}

// ---------------------------------------------------------------------------
// 2. OpenAI Codex CLI (`codex queue`, v0.149.0+)
// ---------------------------------------------------------------------------

export async function wakeCodexSession(
  session: SessionRecord,
  content: string,
  opts: WakeOptions = {}
): Promise<WakeResult> {
  const bin = opts.codexBin || process.env.SVS_CODEX_BIN || 'codex';
  const timeoutMs = opts.timeoutMs ?? 8000;

  const runQueue = (extraArgs: string[]) =>
    spawnSync(bin, ['queue', '--thread', session.sessionId, ...extraArgs, '--message', content], {
      cwd: session.cwd || process.cwd(),
      encoding: 'utf8',
      timeout: timeoutMs,
      shell: false,
    });

  let res = runQueue([]);
  if (res.error) {
    const code = (res.error as NodeJS.ErrnoException).code;
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'codex-queue',
      detail:
        code === 'ENOENT'
          ? '`codex` CLI binary not found in PATH'
          : `failed to spawn codex queue: ${res.error.message}`,
    };
  }

  if (res.status !== 0) {
    const errText = `${res.stderr || ''} ${res.stdout || ''}`.trim();
    if (/not\s+loaded|resume|inactive|unloaded/i.test(errText)) {
      res = runQueue(['--resume']);
    }
  }

  if (res.status === 0) {
    return {
      delivered: true,
      wokeAgent: true,
      transport: 'codex-queue',
      detail: 'delivered via `codex queue` (wakes idle session or queues next turn)',
    };
  }

  const errMsg = (`${res.stderr || ''} ${res.stdout || ''}`.trim() || `exit ${res.status}`).slice(0, 200);
  return {
    delivered: false,
    wokeAgent: false,
    transport: 'codex-queue',
    detail: `codex queue failed: ${errMsg}`,
  };
}

// ---------------------------------------------------------------------------
// 3. Grok Build leader IPC (`~/.grok/leader.sock`, v1.0.46+ / v1.0.70+)
// ---------------------------------------------------------------------------

/** 4-byte big-endian length prefix + UTF-8 JSON (Grok leader IPC framing). */
export function encodeGrokLeaderFrame(obj: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  if (body.length > MAX_GROK_FRAME_BYTES) {
    throw new Error(`Grok leader frame too large (${body.length} bytes)`);
  }
  const out = Buffer.allocUnsafe(4 + body.length);
  out.writeUInt32BE(body.length, 0);
  body.copy(out, 4);
  return out;
}

function grokRpcIdMatches(id: unknown, want: number): boolean {
  if (typeof id === 'number') return id === want;
  if (typeof id === 'string') {
    const wantStr = String(want);
    return id === wantStr || id.endsWith(`|${wantStr}`);
  }
  return false;
}

function classifyGrokAcpResponse(
  inner: Record<string, unknown>,
  wantId: number
): { matched: false } | { matched: true; ok: boolean; error?: string } {
  // Never match requests/notifications (e.g. `session/request_permission` must stay with TUI).
  if (inner.method !== undefined || inner.id === undefined) return { matched: false };
  if (!grokRpcIdMatches(inner.id, wantId)) return { matched: false };
  if (inner.error && typeof inner.error === 'object') {
    const msg = String((inner.error as Record<string, unknown>).message || 'error');
    return { matched: true, ok: false, error: msg };
  }
  if (inner.result !== undefined) {
    return { matched: true, ok: true };
  }
  return { matched: false };
}

export async function wakeGrokSession(
  session: SessionRecord,
  content: string,
  opts: WakeOptions = {}
): Promise<WakeResult> {
  const sockPath = opts.grokLeaderSocket || session.grokLeaderSocket || resolveGrokLeaderSocket();
  if (!isSocketReachablePath(sockPath)) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'grok-leader',
      detail: `Grok leader socket not found at ${sockPath} (enable [cli] use_leader = true in ~/.grok/config.toml or run \`grok --leader\`)`,
    };
  }

  const timeoutMs = opts.timeoutMs ?? 5000;
  const ackWaitMs = opts.grokInterjectionAckMs ?? 1500;
  const INIT_ID = 0;
  const INTERJECTION_ID = 3;

  return new Promise<WakeResult>((resolve) => {
    let settled = false;
    let phase: 'register' | 'wait_ready' | 'init' | 'interject' = 'register';
    let rxBuf = Buffer.alloc(0);
    let ackTimer: NodeJS.Timeout | undefined;

    const socket = net.createConnection(sockPath);

    const finish = (res: WakeResult, sendDisconnect = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(overallTimer);
      if (ackTimer) clearTimeout(ackTimer);
      if (sendDisconnect && !socket.destroyed) {
        try {
          socket.end(encodeGrokLeaderFrame({ type: 'disconnect' }));
        } catch {
          socket.destroy();
        }
      } else {
        try {
          socket.destroy();
        } catch {
          /* ignore */
        }
      }
      resolve(res);
    };

    const overallTimer = setTimeout(() => {
      finish({
        delivered: false,
        wokeAgent: false,
        transport: 'grok-leader',
        detail: `Grok leader handshake timed out in phase "${phase}" after ${timeoutMs}ms`,
      });
    }, timeoutMs);

    const sendInitialize = () => {
      phase = 'init';
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: INIT_ID,
        method: 'initialize',
        params: {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
          clientInfo: { name: 'svs-peers', version: '1.0.0' },
        },
      });
      socket.write(encodeGrokLeaderFrame({ type: 'acp', payload }));
    };

    const sendInterjection = () => {
      phase = 'interject';
      const interjectionId = `svs-wake-${process.pid}-${Date.now()}`;
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: INTERJECTION_ID,
        method: 'x.ai/session/interjection',
        params: {
          sessionId: session.sessionId,
          text: content,
          interjectionId,
        },
      });
      socket.write(encodeGrokLeaderFrame({ type: 'acp', payload }));
      // Per Grok leader protocol: a refusal arrives immediately as a JSON-RPC error,
      // while an accepted interjection may stay silent until drained into the turn.
      ackTimer = setTimeout(() => {
        finish(
          {
            delivered: true,
            wokeAgent: true,
            transport: 'grok-leader',
            detail: 'interjected via Grok leader.sock (joins active turn or wakes idle session)',
          },
          true
        );
      }, ackWaitMs);
    };

    const handleFrame = (frame: Record<string, unknown>) => {
      const ftype = typeof frame.type === 'string' ? frame.type : '';
      if (ftype === 'error' || ftype === 'shutdown') {
        const msg = String(frame.message || frame.error || ftype);
        finish({
          delivered: false,
          wokeAgent: false,
          transport: 'grok-leader',
          detail: `Grok leader closed with ${ftype}: ${msg}`,
        });
        return;
      }

      if (phase === 'register' && ftype === 'registered') {
        const ready = typeof frame.ready === 'boolean' ? frame.ready : true;
        if (ready) sendInitialize();
        else phase = 'wait_ready';
        return;
      }

      if (phase === 'wait_ready' && ftype === 'leader_ready') {
        sendInitialize();
        return;
      }

      if (ftype !== 'acp' || typeof frame.payload !== 'string') return;
      let inner: Record<string, unknown>;
      try {
        inner = JSON.parse(frame.payload) as Record<string, unknown>;
      } catch {
        return;
      }

      if (phase === 'init') {
        const m = classifyGrokAcpResponse(inner, INIT_ID);
        if (!m.matched) return;
        if (!m.ok) {
          finish({
            delivered: false,
            wokeAgent: false,
            transport: 'grok-leader',
            detail: `Grok leader initialize refused: ${m.error || 'unknown error'}`,
          });
          return;
        }
        sendInterjection();
        return;
      }

      if (phase === 'interject') {
        const m = classifyGrokAcpResponse(inner, INTERJECTION_ID);
        if (!m.matched) return;
        if (m.ok) {
          finish(
            {
              delivered: true,
              wokeAgent: true,
              transport: 'grok-leader',
              detail: 'interjected via Grok leader.sock (acknowledged by leader)',
            },
            true
          );
        } else {
          finish(
            {
              delivered: false,
              wokeAgent: false,
              transport: 'grok-leader',
              detail: `Grok leader refused interjection: ${m.error || 'unknown error'}`,
            },
            true
          );
        }
      }
    };

    socket.once('error', (err) => {
      finish({
        delivered: false,
        wokeAgent: false,
        transport: 'grok-leader',
        detail: `Grok leader socket error: ${err.message}`,
      });
    });

    socket.once('close', () => {
      if (!settled) {
        finish({
          delivered: false,
          wokeAgent: false,
          transport: 'grok-leader',
          detail: `Grok leader closed connection during "${phase}"`,
        });
      }
    });

    socket.on('data', (chunk: Buffer) => {
      rxBuf = Buffer.concat([rxBuf, chunk]);
      while (rxBuf.length >= 4 && !settled) {
        const len = rxBuf.readUInt32BE(0);
        if (len > MAX_GROK_FRAME_BYTES) {
          finish({
            delivered: false,
            wokeAgent: false,
            transport: 'grok-leader',
            detail: `Grok leader sent oversized frame (${len} bytes)`,
          });
          return;
        }
        if (rxBuf.length < 4 + len) break;
        const body = rxBuf.subarray(4, 4 + len).toString('utf8');
        rxBuf = rxBuf.subarray(4 + len);
        try {
          handleFrame(JSON.parse(body) as Record<string, unknown>);
        } catch {
          /* ignore malformed frame */
        }
      }
    });

    socket.once('connect', () => {
      socket.write(
        encodeGrokLeaderFrame({
          type: 'register',
          client_type: 'svs-peers',
          mode: 'stdio',
          capabilities: {},
        })
      );
    });
  });
}

// ---------------------------------------------------------------------------
// 4. Kimi Code KAP local server (`kimi web` / Kimi Desktop, v2.7.0+)
// ---------------------------------------------------------------------------

interface KimiKapInstance {
  pid: number;
  host: string;
  port: number;
  product?: string;
  started_at?: number;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function normalizeLoopbackHost(rawHost: string | undefined): string | null {
  const h = (rawHost || '127.0.0.1').trim();
  if (h === '0.0.0.0') return '127.0.0.1';
  if (h === '::' || h === '::1') return '[::1]';
  if (!LOOPBACK_HOSTS.has(h)) return null;
  return h;
}

export function discoverKimiKapInstances(kimiHomeOverride?: string): Array<{ origin: string; product?: string }> {
  const kimiHome = kimiHomeOverride || process.env.KIMI_CODE_HOME?.trim() || join(homedir(), '.kimi-code');
  const instancesDir = join(kimiHome, 'server', 'instances');
  if (!existsSync(instancesDir)) return [];

  const parsed: KimiKapInstance[] = [];
  try {
    for (const name of readdirSync(instancesDir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const rec = JSON.parse(readFileSync(join(instancesDir, name), 'utf8')) as KimiKapInstance;
        if (typeof rec.port === 'number' && rec.port > 0 && isPidAlive(rec.pid)) {
          parsed.push(rec);
        }
      } catch {
        /* ignore corrupt instance file */
      }
    }
  } catch {
    return [];
  }

  // Per KAP §1: prefer `kimi-code-desktop` first, then newest `started_at`.
  parsed.sort((a, b) => {
    const aDesk = a.product === 'kimi-code-desktop' ? 0 : 1;
    const bDesk = b.product === 'kimi-code-desktop' ? 0 : 1;
    if (aDesk !== bDesk) return aDesk - bDesk;
    return (b.started_at || 0) - (a.started_at || 0);
  });

  const out: Array<{ origin: string; product?: string }> = [];
  for (const inst of parsed) {
    const host = normalizeLoopbackHost(inst.host);
    if (!host) continue;
    out.push({ origin: `http://${host}:${inst.port}`, product: inst.product });
  }
  return out;
}

export async function wakeKimiSession(
  session: SessionRecord,
  content: string,
  opts: WakeOptions = {}
): Promise<WakeResult> {
  const kimiHome = opts.kimiHome || process.env.KIMI_CODE_HOME?.trim() || join(homedir(), '.kimi-code');
  const tokenPath = join(kimiHome, 'server.token');
  if (!existsSync(tokenPath)) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'kimi-kap',
      detail: 'no ~/.kimi-code/server.token found (start Kimi Desktop or `kimi web` for live wake)',
    };
  }
  let token = '';
  try {
    token = readFileSync(tokenPath, 'utf8').trim();
  } catch {
    token = '';
  }
  if (!token) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'kimi-kap',
      detail: 'empty ~/.kimi-code/server.token',
    };
  }

  const instances = discoverKimiKapInstances(kimiHome);
  if (instances.length === 0) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'kimi-kap',
      detail: 'no live Kimi Desktop / `kimi web` KAP server found (plain terminal TUI uses SVS inbox)',
    };
  }

  const timeoutMs = opts.timeoutMs ?? 4000;
  const sid = encodeURIComponent(session.sessionId);
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  let lastReason = 'session not owned by running KAP server';
  for (const inst of instances) {
    try {
      const check = await fetch(`${inst.origin}/api/v1/sessions/${sid}`, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(Math.min(timeoutMs, 2500)),
      });
      if (!check.ok) {
        lastReason = `KAP GET session returned HTTP ${check.status}`;
        continue;
      }
      const checkBody = (await check.json()) as { code?: number };
      if (checkBody.code !== 0) {
        lastReason = `KAP session lookup code=${checkBody.code}`;
        continue;
      }

      const promptId = `svs-wake-${Date.now()}-${process.pid}`;
      const post = await fetch(`${inst.origin}/api/v1/sessions/${sid}/prompts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt_id: promptId,
          content: [{ type: 'text', text: content }],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const postBody = (await post.json().catch(() => ({}))) as {
        code?: number;
        msg?: string;
        data?: { status?: string };
      };
      if (post.ok && postBody.code === 0) {
        const st = postBody.data?.status || 'accepted';
        return {
          delivered: true,
          wokeAgent: true,
          transport: 'kimi-kap',
          detail: `delivered via Kimi KAP server (${inst.product || 'kimi-web'}, status=${st})`,
        };
      }
      lastReason = `KAP prompt rejected: HTTP ${post.status} code=${postBody.code ?? '?'} ${postBody.msg || ''}`.trim();
    } catch (err) {
      lastReason = `KAP request error: ${(err as Error).message}`;
    }
  }

  return {
    delivered: false,
    wokeAgent: false,
    transport: 'kimi-kap',
    detail: lastReason,
  };
}

// ---------------------------------------------------------------------------
// 5. Cursor (Cloud Agents API v1 active wake/steer; local IDE = inbox-only)
// ---------------------------------------------------------------------------

export async function wakeCursorSession(
  session: SessionRecord,
  content: string,
  opts: WakeOptions = {}
): Promise<WakeResult> {
  if (!session.sessionId.startsWith('bc-')) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'inbox-only',
      detail: 'Cursor local IDE has no external wake IPC; using lossless SVS inbox (delivered on next postToolUse/sessionStart)',
    };
  }

  const apiKey = opts.cursorApiKey || process.env.CURSOR_API_KEY?.trim();
  if (!apiKey) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'cursor-cloud',
      detail: 'Cursor Cloud Agent (bc-*) detected, but CURSOR_API_KEY is not set',
    };
  }

  const baseUrl = (opts.cursorApiBaseUrl || 'https://api.cursor.com').replace(/\/+$/, '');
  const url = `${baseUrl}/v1/agents/${encodeURIComponent(session.sessionId)}/runs`;
  const auth = `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
  const timeoutMs = opts.timeoutMs ?? 6000;

  try {
    let res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: auth,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prompt: { text: content } }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 409) {
      // Agent already running — steer into the active run (only `prompt` + `delivery` allowed).
      res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: auth,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prompt: { text: content }, delivery: 'steer' }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        return {
          delivered: true,
          wokeAgent: true,
          transport: 'cursor-cloud',
          detail: 'steered running Cursor Cloud Agent via POST /v1/agents/{id}/runs (delivery=steer)',
        };
      }
    }

    if (res.ok) {
      return {
        delivered: true,
        wokeAgent: true,
        transport: 'cursor-cloud',
        detail: 'woke Cursor Cloud Agent via POST /v1/agents/{id}/runs',
      };
    }

    const body = (await res.text().catch(() => '')).slice(0, 160);
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'cursor-cloud',
      detail: `Cursor Cloud API returned HTTP ${res.status}${body ? `: ${body}` : ''}`,
    };
  } catch (err) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'cursor-cloud',
      detail: `Cursor Cloud API error: ${(err as Error).message}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Unified dispatcher
// ---------------------------------------------------------------------------

export async function wakePeerSession(
  session: SessionRecord,
  fromLabel: string,
  message: string,
  opts: WakeOptions = {}
): Promise<WakeResult> {
  const target: SvsTarget = session.target || 'claude';
  const content = formatWakeMessage(fromLabel, message, opts.meta);

  switch (target) {
    case 'claude':
      return wakeClaudeSession(session, content, opts);
    case 'codex':
      return wakeCodexSession(session, content, opts);
    case 'grok':
      return wakeGrokSession(session, content, opts);
    case 'kimi':
      return wakeKimiSession(session, content, opts);
    case 'cursor':
      return wakeCursorSession(session, content, opts);
    default:
      return {
        delivered: false,
        wokeAgent: false,
        transport: 'inbox-only',
        detail: `unknown target "${String(target)}"`,
      };
  }
}
