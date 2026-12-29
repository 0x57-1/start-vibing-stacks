// @sv-version: 1.3.0
/**
 * Active Cross-Session Peer Wake-Up Transports (Claude / Codex / Grok / Kimi / Cursor / Webhooks)
 *
 * Attempts native active wake-up so `peers.ts notify` actually starts a new turn on an
 * idle peer (or injects mid-turn into a busy peer) instead of only queuing a passive file:
 *
 *   - Claude Code (v2.1.224+): Unix domain socket / Windows named pipe (`CLAUDE_CODE_MESSAGING_SOCKET`
 *     + optional `CLAUDE_CODE_MESSAGING_TOKEN` auth line + NDJSON user message).
 *   - OpenAI Codex CLI (v0.149.0+): `codex queue --thread <id> --message <text>` (+ `--resume` retry).
 *   - Grok Build (v1.0.46+): length-prefixed JSON-RPC ACP over `~/.grok/leader.sock`
 *     (`register` → `initialize` → `x.ai/session/interjection`, falling back to
 *     `session/prompt` when Grok 1.0.122+ returns Method not found). If the TUI
 *     no longer holds the session, `session/load` runs before the prompt.
 *     Requires `[cli] use_leader = true` or `grok --leader`.
 *   - Kimi Code (v2.7.0+): local KAP HTTP REST server (`~/.kimi-code/server/instances/*.json` +
 *     `~/.kimi-code/server.token` → `POST /api/v1/sessions/{id}/prompts`). Requires Kimi Desktop
 *     or `kimi web`.
 *   - Cursor: Cloud Agents (`bc-*` + `CURSOR_API_KEY`) via `POST /v1/agents/{id}/runs` (with
 *     automatic `delivery: "steer"` retry on 409 `agent_busy`). Local Cursor IDE has no external
 *     wake IPC and cleanly falls back to the lossless SVS inbox (delivered on next postToolUse/sessionStart).
 *   - External Webhook Peers (e.g. `@grokbot` Cursor Automation Routine webhook): HTTPS `POST`
 *     with `Authorization: Bearer <secret>` resolved from env (`GROKBOT_WEBHOOK_ID` /
 *     `GROKBOT_WEBHOOK_URL` + `GROKBOT_WEBHOOK_SECRET`, or `SVS_WEBHOOK_<NAME>_*`),
 *     user-local `0o600` `~/.svs/webhooks.json`, or per-call `webhook_id`/`webhook_url`.
 *
 * Zero external dependencies — pure Node.js (`node:net`, `node:child_process`, `node:fs`, `fetch`).
 * Always fail-open with structured diagnostics so `peers.ts notify` can fall back to the SVS inbox.
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { normalizeRole, type PeerMessageKind, type SessionRecord, type SvsTarget } from './_state.js';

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
  | 'webhook'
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
  /** Override Grok session/prompt silent-ack window in ms (default 1500). */
  grokPromptAckMs?: number;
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
    const err = inner.error as Record<string, unknown>;
    const msg = String(err.message || 'error');
    const data = err.data;
    const extra = typeof data === 'string' ? data : data ? JSON.stringify(data) : '';
    return { matched: true, ok: false, error: extra ? `${msg}: ${extra}` : msg };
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

  const timeoutMs = opts.timeoutMs ?? 8000;
  const ackWaitMs = opts.grokInterjectionAckMs ?? 1500;
  const promptAckMs = opts.grokPromptAckMs ?? 1500;
  const INIT_ID = 0;
  const LOAD_ID = 1;
  const PROMPT_ID = 2;
  const INTERJECTION_ID = 3;

  return new Promise<WakeResult>((resolve) => {
    let settled = false;
    let phase: 'register' | 'wait_ready' | 'init' | 'interject' | 'load' | 'prompt' = 'register';
    let rxBuf = Buffer.alloc(0);
    let ackTimer: NodeJS.Timeout | undefined;
    let loadAttempted = false;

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

    const sendLoad = () => {
      phase = 'load';
      loadAttempted = true;
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: LOAD_ID,
        method: 'session/load',
        params: {
          sessionId: session.sessionId,
          cwd: session.cwd,
          mcpServers: [],
        },
      });
      socket.write(encodeGrokLeaderFrame({ type: 'acp', payload }));
    };

    const sendPrompt = () => {
      phase = 'prompt';
      if (ackTimer) {
        clearTimeout(ackTimer);
        ackTimer = undefined;
      }
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: PROMPT_ID,
        method: 'session/prompt',
        params: {
          sessionId: session.sessionId,
          prompt: [{ type: 'text', text: content }],
        },
      });
      socket.write(encodeGrokLeaderFrame({ type: 'acp', payload }));
      // session/prompt answers only when the turn ends. Silence means the
      // leader queued it on the TUI that already holds the session.
      ackTimer = setTimeout(() => {
        finish(
          {
            delivered: true,
            wokeAgent: true,
            transport: 'grok-leader',
            detail: 'prompted via Grok leader.sock session/prompt (wakes idle TUI or queues behind the current turn)',
          },
          true
        );
      }, promptAckMs);
    };

    const promptLooksUnloaded = (error: string): boolean =>
      /not loaded|session\/load|session\/resume|unknown session/i.test(error);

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
        if (ackTimer) {
          clearTimeout(ackTimer);
          ackTimer = undefined;
        }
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
          return;
        }
        // Grok 1.0.122+ no longer exposes x.ai/session/interjection to a
        // second leader client. Other refusals (missing session, etc.) stay failed.
        if (/method not found/i.test(m.error || '')) {
          sendPrompt();
          return;
        }
        finish(
          {
            delivered: false,
            wokeAgent: false,
            transport: 'grok-leader',
            detail: `Grok leader refused interjection: ${m.error || 'unknown error'}`,
          },
          true
        );
        return;
      }

      if (phase === 'load') {
        const m = classifyGrokAcpResponse(inner, LOAD_ID);
        if (!m.matched) return;
        if (!m.ok) {
          finish({
            delivered: false,
            wokeAgent: false,
            transport: 'grok-leader',
            detail: `Grok leader session/load refused: ${m.error || 'unknown error'}`,
          });
          return;
        }
        sendPrompt();
        return;
      }

      if (phase === 'prompt') {
        const m = classifyGrokAcpResponse(inner, PROMPT_ID);
        if (!m.matched) return;
        if (ackTimer) {
          clearTimeout(ackTimer);
          ackTimer = undefined;
        }
        if (m.ok) {
          finish(
            {
              delivered: true,
              wokeAgent: true,
              transport: 'grok-leader',
              detail: 'prompted via Grok leader.sock session/prompt (acknowledged by leader)',
            },
            true
          );
          return;
        }
        const err = m.error || 'unknown error';
        if (!loadAttempted && session.cwd && promptLooksUnloaded(err)) {
          sendLoad();
          return;
        }
        finish(
          {
            delivered: false,
            wokeAgent: false,
            transport: 'grok-leader',
            detail: `Grok leader refused session/prompt: ${err}`,
          },
          true
        );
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
// 6. External Webhook Peers (e.g. `@grokbot` Cursor Automation Routine webhook)
// ---------------------------------------------------------------------------

export const CURSOR_AUTOMATIONS_WEBHOOK_BASE = 'https://api2.cursor.sh/automations/webhook';

const WEBHOOK_ID_RE = /^[a-zA-Z0-9_-]{8,128}$/;
const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  '169.254.170.2',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
]);

export interface StoredWebhookPeerEntry {
  /** Automation/routine webhook ID (expanded under CURSOR_AUTOMATIONS_WEBHOOK_BASE unless `url` is set). */
  id?: string;
  /** Explicit HTTPS webhook URL (overrides `id`). */
  url?: string;
  /** Optional raw Bearer secret (stored only in 0o600 ~/.svs/webhooks.json). */
  secret?: string;
  /** Optional env var name holding the Bearer secret (e.g. `GROKBOT_WEBHOOK_SECRET`). */
  secretEnv?: string;
  /** Allow POST without Authorization header (default false). */
  allowUnauthenticated?: boolean;
  /** Optional human label (e.g. "GrokBot Cursor Routine"). */
  label?: string;
}

export interface WebhookPeerConfig {
  /** Normalized peer slug (e.g. `grokbot`). Addressed via `@grokbot` or `grokbot`. */
  name: string;
  /** Resolved validated webhook URL. */
  url: string;
  /** Resolved host for safe display (never exposes secret or path token). */
  host: string;
  /** Resolved Bearer secret (in-memory only; never log or serialize to thread history). */
  secret?: string;
  /** Env var name expected for the secret (used in helpful error messages). */
  secretEnvHint?: string;
  /** Whether unauthenticated POST is explicitly permitted. */
  allowUnauthenticated?: boolean;
  /** Human label for display. */
  label?: string;
  /** Where this peer config was loaded from. */
  source: 'override' | 'env' | 'file' | 'env+file';
}

export interface WebhookPeerSummary {
  name: string;
  handle: string;
  host: string;
  label: string;
  hasSecret: boolean;
  allowUnauthenticated: boolean;
  source: WebhookPeerConfig['source'];
  wakeCapability: string;
}

export interface WebhookPayload {
  from: string;
  project: string;
  session_id: string;
  message: string;
  thread_id?: string;
  kind?: PeerMessageKind;
  from_role?: string;
  from_title?: string;
  advisory?: boolean;
}

function resolveUserHome(homeOverride?: string): string {
  return homeOverride || process.env['HOME'] || process.env['USERPROFILE'] || homedir();
}

export function getWebhooksConfigPath(homeOverride?: string): string {
  return join(resolveUserHome(homeOverride), '.svs', 'webhooks.json');
}

/** Validate a bare Cursor Automation / Routine webhook ID (UUID or safe slug). */
export function validateWebhookId(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!WEBHOOK_ID_RE.test(trimmed)) return null;
  return trimmed;
}

/**
 * Validate a webhook target URL:
 * - Remote targets MUST use `https:`.
 * - Plain `http:` is allowed ONLY on loopback (`127.0.0.1`, `localhost`, `[::1]`) for local dev/tests.
 * - Cloud metadata hosts (`169.254.169.254`, etc.) and embedded userinfo credentials are rejected.
 */
export function validateWebhookUrl(raw: string | undefined | null): { url: string; host: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password) return null;
  const hostLower = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(hostLower)) return null;

  if (parsed.protocol === 'https:') {
    return { url: parsed.toString(), host: parsed.host };
  }
  if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(hostLower)) {
    return { url: parsed.toString(), host: parsed.host };
  }
  return null;
}

export function buildWebhookUrl(spec: {
  id?: string | null;
  url?: string | null;
  baseUrl?: string;
}): { url: string; host: string } | null {
  if (spec.url && spec.url.trim()) {
    return validateWebhookUrl(spec.url);
  }
  const id = validateWebhookId(spec.id);
  if (!id) return null;
  const base = (spec.baseUrl || CURSOR_AUTOMATIONS_WEBHOOK_BASE).replace(/\/+$/, '');
  return validateWebhookUrl(`${base}/${id}`);
}

function defaultSecretEnvForName(name: string): string {
  const upper = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  return name === 'grokbot' ? 'GROKBOT_WEBHOOK_SECRET' : `SVS_WEBHOOK_${upper}_SECRET`;
}

export function readStoredWebhooksFile(homeOverride?: string): Record<string, StoredWebhookPeerEntry> {
  const cfgPath = getWebhooksConfigPath(homeOverride);
  if (!existsSync(cfgPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(cfgPath, 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    // Accept either `{ webhooks: { grokbot: {...} } }` or flat `{ grokbot: {...} }`
    const rec = parsed as Record<string, unknown>;
    const rawMap =
      rec['webhooks'] && typeof rec['webhooks'] === 'object' && !Array.isArray(rec['webhooks'])
        ? (rec['webhooks'] as Record<string, unknown>)
        : rec;
    const out: Record<string, StoredWebhookPeerEntry> = {};
    for (const [k, v] of Object.entries(rawMap)) {
      const slug = normalizeRole(k);
      if (!slug || !v || typeof v !== 'object' || Array.isArray(v)) continue;
      out[slug] = v as StoredWebhookPeerEntry;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveWebhookPeer(
  rawName: string,
  entry: StoredWebhookPeerEntry,
  opts: { homeDir?: string } = {}
): { ok: boolean; name?: string; path: string; error?: string } {
  const name = normalizeRole(rawName);
  const cfgPath = getWebhooksConfigPath(opts.homeDir);
  if (!name) {
    return { ok: false, path: cfgPath, error: `Invalid webhook peer name "${rawName}". Use alphanumeric/hyphen slug (e.g. grokbot).` };
  }
  const built = buildWebhookUrl({ id: entry.id, url: entry.url });
  if (!built) {
    return {
      ok: false,
      path: cfgPath,
      error: entry.url
        ? 'Invalid webhook URL (must be HTTPS, or HTTP on loopback, without metadata host or credentials).'
        : 'Invalid or missing webhook ID (must be 8-128 chars of [A-Za-z0-9_-]) or HTTPS URL.',
    };
  }
  const existing = readStoredWebhooksFile(opts.homeDir);
  const clean: StoredWebhookPeerEntry = {
    ...(entry.url ? { url: built.url } : { id: validateWebhookId(entry.id)! }),
    ...(entry.secret ? { secret: entry.secret } : {}),
    ...(entry.secretEnv ? { secretEnv: entry.secretEnv } : {}),
    ...(entry.allowUnauthenticated ? { allowUnauthenticated: true } : {}),
    ...(entry.label ? { label: entry.label } : {}),
  };
  existing[name] = clean;

  const dir = dirname(cfgPath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    /* ignore on Windows */
  }
  const tmpPath = `${cfgPath}.svs.${process.pid}.tmp`;
  writeFileSync(tmpPath, JSON.stringify({ webhooks: existing }, null, 2) + '\n', {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    chmodSync(tmpPath, 0o600);
  } catch {
    /* ignore on Windows */
  }
  renameSync(tmpPath, cfgPath);
  return { ok: true, name, path: cfgPath };
}

export function removeWebhookPeer(
  rawName: string,
  opts: { homeDir?: string } = {}
): { ok: boolean; removed: boolean; name?: string; path: string } {
  const name = normalizeRole(rawName);
  const cfgPath = getWebhooksConfigPath(opts.homeDir);
  if (!name) return { ok: false, removed: false, path: cfgPath };
  const existing = readStoredWebhooksFile(opts.homeDir);
  if (!(name in existing)) return { ok: true, removed: false, name, path: cfgPath };
  delete existing[name];
  const tmpPath = `${cfgPath}.svs.${process.pid}.tmp`;
  writeFileSync(tmpPath, JSON.stringify({ webhooks: existing }, null, 2) + '\n', {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    chmodSync(tmpPath, 0o600);
  } catch {
    /* ignore */
  }
  renameSync(tmpPath, cfgPath);
  return { ok: true, removed: true, name, path: cfgPath };
}

/**
 * Load all configured external webhook peers from:
 *   1. User-local `0o600` `~/.svs/webhooks.json`
 *   2. Environment variables (override file):
 *      - `GROKBOT_WEBHOOK_ID` / `GROKBOT_WEBHOOK_URL` + `GROKBOT_WEBHOOK_SECRET` → `@grokbot`
 *      - `SVS_WEBHOOK_<NAME>_ID` / `SVS_WEBHOOK_<NAME>_URL` + `SVS_WEBHOOK_<NAME>_SECRET` → `@<name>`
 */
export function loadWebhookPeers(
  opts: { env?: NodeJS.ProcessEnv; homeDir?: string; baseUrl?: string } = {}
): Map<string, WebhookPeerConfig> {
  const env = opts.env ?? process.env;
  const stored = readStoredWebhooksFile(opts.homeDir);
  const byName = new Map<string, { entry: StoredWebhookPeerEntry; fromFile: boolean; fromEnv: boolean }>();

  for (const [name, entry] of Object.entries(stored)) {
    byName.set(name, { entry: { ...entry }, fromFile: true, fromEnv: false });
  }

  // Shorthand env vars for `@grokbot`: GROKBOT_WEBHOOK_ID | GROKBOT_WEBHOOK_URL | GROKBOT_WEBHOOK_SECRET
  const gbId = env['GROKBOT_WEBHOOK_ID']?.trim();
  const gbUrl = env['GROKBOT_WEBHOOK_URL']?.trim();
  const gbSecret = env['GROKBOT_WEBHOOK_SECRET']?.trim();
  if (gbId || gbUrl || gbSecret) {
    const prev = byName.get('grokbot');
    const merged: StoredWebhookPeerEntry = {
      ...(prev?.entry || {}),
      ...(gbId ? { id: gbId, ...(gbUrl ? {} : { url: undefined }) } : {}),
      ...(gbUrl ? { url: gbUrl } : {}),
      ...(gbSecret ? { secret: gbSecret } : {}),
      secretEnv: prev?.entry.secretEnv || 'GROKBOT_WEBHOOK_SECRET',
      label: prev?.entry.label || 'GrokBot',
    };
    byName.set('grokbot', { entry: merged, fromFile: Boolean(prev?.fromFile), fromEnv: true });
  }

  // Generic env vars: SVS_WEBHOOK_<NAME>_{ID,URL,SECRET}
  const genericNames = new Set<string>();
  for (const key of Object.keys(env)) {
    const m = /^SVS_WEBHOOK_([A-Z0-9_]+)_(ID|URL|SECRET)$/.exec(key);
    if (m?.[1]) genericNames.add(m[1]);
  }
  for (const rawUpper of genericNames) {
    const slug = normalizeRole(rawUpper.toLowerCase().replace(/_/g, '-'));
    if (!slug) continue;
    const idVal = env[`SVS_WEBHOOK_${rawUpper}_ID`]?.trim();
    const urlVal = env[`SVS_WEBHOOK_${rawUpper}_URL`]?.trim();
    const secVal = env[`SVS_WEBHOOK_${rawUpper}_SECRET`]?.trim();
    if (!idVal && !urlVal && !secVal) continue;
    const prev = byName.get(slug);
    const merged: StoredWebhookPeerEntry = {
      ...(prev?.entry || {}),
      ...(idVal ? { id: idVal, ...(urlVal ? {} : { url: undefined }) } : {}),
      ...(urlVal ? { url: urlVal } : {}),
      ...(secVal ? { secret: secVal } : {}),
      secretEnv: prev?.entry.secretEnv || `SVS_WEBHOOK_${rawUpper}_SECRET`,
    };
    byName.set(slug, { entry: merged, fromFile: Boolean(prev?.fromFile), fromEnv: true });
  }

  const resolved = new Map<string, WebhookPeerConfig>();
  for (const [name, { entry, fromFile, fromEnv }] of byName.entries()) {
    const built = buildWebhookUrl({ id: entry.id, url: entry.url, baseUrl: opts.baseUrl });
    if (!built) continue;
    const secretEnvHint = entry.secretEnv || defaultSecretEnvForName(name);
    const secret = entry.secret?.trim() || env[secretEnvHint]?.trim() || undefined;
    const source: WebhookPeerConfig['source'] =
      fromFile && fromEnv ? 'env+file' : fromEnv ? 'env' : 'file';
    resolved.set(name, {
      name,
      url: built.url,
      host: built.host,
      ...(secret ? { secret } : {}),
      secretEnvHint,
      allowUnauthenticated: Boolean(entry.allowUnauthenticated),
      label: entry.label || (name === 'grokbot' ? 'GrokBot' : name),
      source,
    });
  }
  return resolved;
}

/** Resolve a webhook peer by target name (`@grokbot` / `grokbot`) plus optional per-call ID/URL override. */
export function resolveWebhookPeer(
  rawTarget: string,
  opts: {
    webhookId?: string;
    webhookUrl?: string;
    env?: NodeJS.ProcessEnv;
    homeDir?: string;
    baseUrl?: string;
  } = {}
): { peer?: WebhookPeerConfig; error?: string } {
  const env = opts.env ?? process.env;
  const slug = normalizeRole(rawTarget);
  const peers = loadWebhookPeers({ env, homeDir: opts.homeDir, baseUrl: opts.baseUrl });

  if (opts.webhookId || opts.webhookUrl) {
    const name = slug || 'webhook';
    const built = buildWebhookUrl({
      id: opts.webhookId,
      url: opts.webhookUrl,
      baseUrl: opts.baseUrl,
    });
    if (!built) {
      return {
        error: opts.webhookUrl
          ? `Invalid webhook_url "${opts.webhookUrl}" (must be HTTPS, or HTTP on loopback, without metadata hosts/credentials).`
          : `Invalid webhook_id "${opts.webhookId}" (expected 8-128 chars of [A-Za-z0-9_-]).`,
      };
    }
    const existing = slug ? peers.get(slug) : undefined;
    const secretEnvHint = existing?.secretEnvHint || defaultSecretEnvForName(name);
    const secret = existing?.secret || env[secretEnvHint]?.trim() || env['GROKBOT_WEBHOOK_SECRET']?.trim() || undefined;
    return {
      peer: {
        name,
        url: built.url,
        host: built.host,
        ...(secret ? { secret } : {}),
        secretEnvHint,
        allowUnauthenticated: existing?.allowUnauthenticated,
        label: existing?.label || (name === 'grokbot' ? 'GrokBot' : name),
        source: 'override',
      },
    };
  }

  if (slug && peers.has(slug)) {
    return { peer: peers.get(slug)! };
  }

  if (slug === 'grokbot') {
    return {
      error:
        'Webhook peer @grokbot is not configured yet. Set GROKBOT_WEBHOOK_ID (or GROKBOT_WEBHOOK_URL) + GROKBOT_WEBHOOK_SECRET in your environment, run `peers webhook set grokbot --id <id> --secret-env GROKBOT_WEBHOOK_SECRET`, or pass webhook_id directly.',
    };
  }

  return {};
}

export function summarizeWebhookPeer(peer: WebhookPeerConfig): WebhookPeerSummary {
  const hasSecret = Boolean(peer.secret);
  return {
    name: peer.name,
    handle: `@${peer.name}`,
    host: peer.host,
    label: peer.label || peer.name,
    hasSecret,
    allowUnauthenticated: Boolean(peer.allowUnauthenticated),
    source: peer.source,
    wakeCapability:
      hasSecret || peer.allowUnauthenticated ? 'wake:webhook' : 'wake:webhook(no-secret)',
  };
}

export async function wakeWebhookPeer(
  peer: WebhookPeerConfig,
  payload: WebhookPayload,
  opts: { timeoutMs?: number } = {}
): Promise<WakeResult> {
  const valid = validateWebhookUrl(peer.url);
  if (!valid) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'webhook',
      detail: `refused invalid or unsafe webhook URL for @${peer.name}`,
    };
  }

  if (!peer.secret && !peer.allowUnauthenticated) {
    const hint = peer.secretEnvHint || defaultSecretEnvForName(peer.name);
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'webhook',
      detail: `missing Bearer secret for @${peer.name} — set ${hint} in your shell env or configure secret in ~/.svs/webhooks.json`,
    };
  }

  const timeoutMs = opts.timeoutMs ?? 8000;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'start-vibing-stacks/svs-peers',
  };
  if (peer.secret) {
    headers['Authorization'] = `Bearer ${peer.secret}`;
  }

  try {
    const res = await fetch(valid.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      return {
        delivered: false,
        wokeAgent: false,
        transport: 'webhook',
        detail: `webhook @${peer.name} (${valid.host}) returned redirect HTTP ${res.status} (refused to follow redirects with Bearer auth)`,
      };
    }

    if (res.ok) {
      return {
        delivered: true,
        wokeAgent: true,
        transport: 'webhook',
        detail: `posted to webhook @${peer.name} (${valid.host}, HTTP ${res.status})`,
      };
    }

    const bodySnippet = (await res.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 120);
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'webhook',
      detail: `webhook @${peer.name} (${valid.host}) returned HTTP ${res.status}${bodySnippet ? `: ${bodySnippet}` : ''}`,
    };
  } catch (err) {
    return {
      delivered: false,
      wokeAgent: false,
      transport: 'webhook',
      detail: `webhook @${peer.name} (${valid.host}) request error: ${(err as Error).message}`,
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
