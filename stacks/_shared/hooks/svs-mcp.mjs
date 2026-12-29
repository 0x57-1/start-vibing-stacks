#!/usr/bin/env node
// @sv-version: 1.2.0
/**
 * SVS Local Multi-Instance Coordination MCP Server (stdio JSON-RPC 2.0)
 *
 * Exposes the SVS peer coordination bus (`.claude/state/`) as native MCP tools across
 * Claude Code, Codex CLI, Cursor, Grok Build, and Kimi Code — zero npm dependencies.
 *
 * Usage:
 *   node .claude/hooks/svs-mcp.mjs [--project <dir>] [--target <claude|codex|cursor|grok|kimi>]
 *   npx start-vibing-stacks mcp [--project <dir>] [--target <target>]
 *
 * Tools (7):
 *   list_peers · set_peer_role · notify_peer · ask_peer · reply_peer · peer_locks · peer_history
 */

import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTsRunner } from './svs-run.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const IS_WIN = process.platform === 'win32';
const SUPPORTED_PROTOCOLS = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']);

function parseCliArgs(argv) {
  let projectDir = '';
  let target = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project' && argv[i + 1]) {
      projectDir = argv[++i];
    } else if (a.startsWith('--project=')) {
      projectDir = a.slice('--project='.length);
    } else if (a === '--target' && argv[i + 1]) {
      target = argv[++i];
    } else if (a.startsWith('--target=')) {
      target = a.slice('--target='.length);
    }
  }
  return { projectDir, target };
}

function resolveProjectDir(cliProject) {
  const candidate =
    cliProject ||
    process.env.CLAUDE_PROJECT_DIR ||
    process.env.CURSOR_PROJECT_DIR ||
    process.env.GROK_WORKSPACE_ROOT ||
    '';
  if (candidate && !/\$\{[^}]+\}|\$[A-Z_]+/.test(candidate)) {
    return resolve(candidate);
  }
  // If running from <project>/.claude/hooks/svs-mcp.mjs, ../../ is the exact project root.
  if (basename(__dirname) === 'hooks' && basename(dirname(__dirname)) === '.claude') {
    return resolve(__dirname, '..', '..');
  }
  return process.cwd();
}

function resolvePeersScript(projectDir) {
  const local = join(projectDir, '.claude', 'hooks', 'peers.ts');
  if (existsSync(local)) return local;
  const sibling = join(__dirname, 'peers.ts');
  if (existsSync(sibling)) return sibling;
  return local;
}

const TOOLS = [
  {
    name: 'list_peers',
    description:
      'List active and idle peer agent sessions in this repository (Claude, Codex, Cursor, Grok, Kimi) plus configured external webhook peers (e.g. @grokbot), including @role tags, wake capability badges, and touched files.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'set_peer_role',
    description:
      'Assign or clear a free-form role slug (e.g. "reviewer", "coder", "planner", "security") on the current session so peers can address it via @role.',
    inputSchema: {
      type: 'object',
      properties: {
        role: {
          type: 'string',
          description: 'Role slug (e.g. "reviewer", "@coder"). Omit or pass clear=true to remove.',
        },
        clear: {
          type: 'boolean',
          description: 'Set true to clear the current session role.',
        },
        session_id: {
          type: 'string',
          description: 'Optional explicit session ID override.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'notify_peer',
    description:
      'Send a message to a local peer session (by ID prefix, @role, title substring, or harness name) OR to a configured external webhook peer (e.g. "@grokbot"). Actively wakes idle peers natively by default with automatic lossless SVS inbox fallback.',
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: 'Peer ID prefix, @role (e.g. "@reviewer", "@grokbot"), title substring, or harness name.',
        },
        message: {
          type: 'string',
          description: 'Message text to send to the peer.',
        },
        queue_only: {
          type: 'boolean',
          description: 'If true, queue in the peer SVS inbox without attempting active wake-up.',
        },
        webhook_id: {
          type: 'string',
          description: 'Optional Cursor Automation/Routine webhook ID override (expands to https://api2.cursor.sh/automations/webhook/<id>); omit to use GROKBOT_WEBHOOK_ID or ~/.svs/webhooks.json.',
        },
        webhook_url: {
          type: 'string',
          description: 'Optional explicit HTTPS webhook URL override (overrides webhook_id and stored config).',
        },
        from_session: {
          type: 'string',
          description: 'Optional sender session ID override.',
        },
      },
      required: ['target', 'message'],
      additionalProperties: false,
    },
  },
  {
    name: 'ask_peer',
    description:
      'Start a tracked Q&A thread (threadId) with a peer (or external webhook peer like "@grokbot"), wake them with reply instructions, and optionally wait for their reply. Fast-fails cleanly on inbox-only peers and one-way webhooks unless force_wait=true.',
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description: 'Peer ID prefix, @role (e.g. "@reviewer", "@grokbot"), title substring, or harness name.',
        },
        question: {
          type: 'string',
          description: 'Question to ask the peer.',
        },
        wait_seconds: {
          type: 'number',
          description: 'Seconds to wait for a reply (e.g. 60). Omit or 0 to return threadId immediately.',
        },
        force_wait: {
          type: 'boolean',
          description: 'Wait even if active wake was unavailable (e.g. local Cursor IDE inbox-only) or target is a one-way webhook.',
        },
        queue_only: {
          type: 'boolean',
          description: 'Queue without attempting active wake.',
        },
        webhook_id: {
          type: 'string',
          description: 'Optional Cursor Automation/Routine webhook ID override; omit to use GROKBOT_WEBHOOK_ID or ~/.svs/webhooks.json.',
        },
        webhook_url: {
          type: 'string',
          description: 'Optional explicit HTTPS webhook URL override.',
        },
        from_session: {
          type: 'string',
          description: 'Optional sender session ID override.',
        },
      },
      required: ['target', 'question'],
      additionalProperties: false,
    },
  },
  {
    name: 'reply_peer',
    description:
      'Reply to an existing peer threadId. Immediately persists to .claude/state/threads.jsonl (unblocking any waiting ask_peer) and notifies/wakes the requester.',
    inputSchema: {
      type: 'object',
      properties: {
        thread_id: {
          type: 'string',
          description: 'Thread ID to reply to (e.g. "thr_a1b2c3d4").',
        },
        message: {
          type: 'string',
          description: 'Reply message text.',
        },
        no_wake: {
          type: 'boolean',
          description: 'Record in thread history without waking/notifying the requester.',
        },
        queue_only: {
          type: 'boolean',
          description: 'Queue reply in requester inbox without active wake.',
        },
        from_session: {
          type: 'string',
          description: 'Optional sender session ID override.',
        },
      },
      required: ['thread_id', 'message'],
      additionalProperties: false,
    },
  },
  {
    name: 'peer_locks',
    description:
      'Inspect active per-file leases and recent touches, or explicitly claim/release file leases to coordinate edits across concurrent sessions.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'claim', 'release'],
          description: 'Operation to perform (default: "list").',
        },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Project-relative file paths for "claim" or "release".',
        },
        all: {
          type: 'boolean',
          description: 'For action="release", release all leases owned by the current session.',
        },
        minutes: {
          type: 'number',
          description: 'Recent-touch lookback window in minutes for action="list" (default: 10).',
        },
        from_session: {
          type: 'string',
          description: 'Optional session ID override.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'peer_history',
    description:
      'Read persistent peer conversation threads (.claude/state/threads.jsonl) and optionally recent cross-model commit handoffs (.claude/state/handoffs.jsonl).',
    inputSchema: {
      type: 'object',
      properties: {
        thread_id: {
          type: 'string',
          description: 'Optional thread ID to inspect chronologically.',
        },
        limit: {
          type: 'number',
          description: 'Maximum entries to return (default: 20).',
        },
        include_handoffs: {
          type: 'boolean',
          description: 'If true, also include recent cross-model handoffs.',
        },
      },
      additionalProperties: false,
    },
  },
];

function runPeersAsync(projectDir, peersScript, cliArgs, timeoutMs = 120_000) {
  return new Promise((resolvePromise) => {
    const runner = resolveTsRunner(projectDir);
    const fullArgs = [...runner.prefixArgs, peersScript, ...cliArgs];
    const env = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDir,
      SVS_HOST_PPID: process.env.SVS_HOST_PPID || String(process.ppid),
    };

    let child;
    if (IS_WIN && runner.shell) {
      const quoted = [runner.command, ...fullArgs]
        .map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a))
        .join(' ');
      child = spawn(quoted, { cwd: projectDir, env, stdio: ['ignore', 'pipe', 'pipe'], shell: true });
    } else {
      child = spawn(runner.command, fullArgs, {
        cwd: projectDir,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });
    }

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGTERM');
      } catch {}
      resolvePromise({ status: 124, stdout, stderr: stderr || 'Timed out executing peers.ts' });
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ status: 1, stdout, stderr: err.message });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ status: code ?? 1, stdout, stderr });
    });
  });
}

function parseJsonOutput(raw, fallbackError) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { ok: false, error: fallbackError || 'Empty response from peers bus' };
  try {
    return JSON.parse(trimmed);
  } catch {
    return { text: trimmed };
  }
}

async function handleToolCall(name, rawArgs, ctx) {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const commonFlags = ['--json'];
  if (ctx.target) commonFlags.push('--target-hint', ctx.target);
  if (typeof args.from_session === 'string' && args.from_session.trim()) {
    commonFlags.push('--from', args.from_session.trim());
  }

  switch (name) {
    case 'list_peers': {
      const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, ['list', ...commonFlags], 15_000);
      const data = parseJsonOutput(res.stdout, res.stderr);
      return {
        isError: res.status !== 0 && res.status !== 2,
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    }

    case 'set_peer_role': {
      const cli = ['role'];
      if (args.clear) {
        cli.push('--clear');
      } else if (typeof args.role === 'string' && args.role.trim()) {
        cli.push(args.role.trim());
      } else {
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'Provide role or clear=true' }) }],
        };
      }
      if (typeof args.session_id === 'string' && args.session_id.trim()) {
        cli.push('--session', args.session_id.trim());
      }
      cli.push(...commonFlags);
      const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, cli, 15_000);
      const data = parseJsonOutput(res.stdout, res.stderr);
      return {
        isError: res.status !== 0,
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    }

    case 'notify_peer': {
      if (typeof args.target !== 'string' || typeof args.message !== 'string') {
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'target and message are required' }) }],
        };
      }
      const cli = ['notify', ...commonFlags];
      if (args.queue_only) cli.push('--queue-only');
      if (typeof args.webhook_id === 'string' && args.webhook_id.trim()) {
        cli.push('--webhook-id', args.webhook_id.trim());
      }
      if (typeof args.webhook_url === 'string' && args.webhook_url.trim()) {
        cli.push('--webhook-url', args.webhook_url.trim());
      }
      cli.push(args.target, args.message);
      const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, cli, 20_000);
      const data = parseJsonOutput(res.stdout, res.stderr);
      return {
        isError: res.status !== 0,
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    }

    case 'ask_peer': {
      if (typeof args.target !== 'string' || typeof args.question !== 'string') {
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'target and question are required' }) }],
        };
      }
      const cli = ['ask', ...commonFlags];
      const waitSec = typeof args.wait_seconds === 'number' && args.wait_seconds > 0 ? args.wait_seconds : 0;
      if (waitSec > 0) cli.push('--wait', `${waitSec}s`);
      if (args.force_wait) cli.push('--force-wait');
      if (args.queue_only) cli.push('--queue-only');
      if (typeof args.webhook_id === 'string' && args.webhook_id.trim()) {
        cli.push('--webhook-id', args.webhook_id.trim());
      }
      if (typeof args.webhook_url === 'string' && args.webhook_url.trim()) {
        cli.push('--webhook-url', args.webhook_url.trim());
      }
      cli.push(args.target, args.question);
      const timeoutMs = Math.max(25_000, Math.round(waitSec * 1000) + 15_000);
      const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, cli, timeoutMs);
      const data = parseJsonOutput(res.stdout, res.stderr);
      return {
        isError: res.status !== 0 && res.status !== 3,
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    }

    case 'reply_peer': {
      if (typeof args.thread_id !== 'string' || typeof args.message !== 'string') {
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'thread_id and message are required' }) }],
        };
      }
      const cli = ['reply', ...commonFlags];
      if (args.no_wake) cli.push('--no-wake');
      if (args.queue_only) cli.push('--queue-only');
      cli.push(args.thread_id, args.message);
      const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, cli, 20_000);
      const data = parseJsonOutput(res.stdout, res.stderr);
      return {
        isError: res.status !== 0,
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    }

    case 'peer_locks': {
      const action = typeof args.action === 'string' ? args.action : 'list';
      if (action === 'list') {
        const cli = ['locks', ...commonFlags];
        if (typeof args.minutes === 'number' && args.minutes > 0) {
          cli.push('--minutes', String(args.minutes));
        }
        const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, cli, 15_000);
        const data = parseJsonOutput(res.stdout, res.stderr);
        return {
          isError: res.status !== 0,
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      }
      if (action === 'claim') {
        const files = Array.isArray(args.files) ? args.files.map(String).filter(Boolean) : [];
        if (files.length === 0) {
          return {
            isError: true,
            content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'files array required for claim' }) }],
          };
        }
        const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, ['claim', ...commonFlags, ...files], 15_000);
        const data = parseJsonOutput(res.stdout, res.stderr);
        return {
          isError: res.status !== 0 && res.status !== 2,
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      }
      if (action === 'release') {
        const cli = ['release', ...commonFlags];
        if (args.all) {
          cli.push('--all');
        } else {
          const files = Array.isArray(args.files) ? args.files.map(String).filter(Boolean) : [];
          if (files.length === 0) {
            return {
              isError: true,
              content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'files array or all=true required for release' }) }],
            };
          }
          cli.push(...files);
        }
        const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, cli, 15_000);
        const data = parseJsonOutput(res.stdout, res.stderr);
        return {
          isError: res.status !== 0,
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        };
      }
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Unknown peer_locks action: ${action}` }) }],
      };
    }

    case 'peer_history': {
      const cli = ['history', ...commonFlags];
      if (typeof args.thread_id === 'string' && args.thread_id.trim()) {
        cli.push('--thread', args.thread_id.trim());
      }
      const limit = typeof args.limit === 'number' && args.limit > 0 ? args.limit : 20;
      cli.push('--limit', String(limit));
      const res = await runPeersAsync(ctx.projectDir, ctx.peersScript, cli, 15_000);
      const history = parseJsonOutput(res.stdout, res.stderr);

      if (args.include_handoffs) {
        const hRes = await runPeersAsync(
          ctx.projectDir,
          ctx.peersScript,
          ['handoff', '--limit', String(Math.min(limit, 20)), ...commonFlags],
          15_000
        );
        const handoffs = parseJsonOutput(hRes.stdout, hRes.stderr);
        return {
          isError: res.status !== 0,
          content: [{ type: 'text', text: JSON.stringify({ ...history, handoffs: handoffs.handoffs ?? [] }, null, 2) }],
        };
      }

      return {
        isError: res.status !== 0,
        content: [{ type: 'text', text: JSON.stringify(history, null, 2) }],
      };
    }

    default:
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Unknown tool: ${name}` }) }],
      };
  }
}

export function startMcpStdioServer(opts = {}) {
  const projectDir = resolveProjectDir(opts.projectDir);
  const target = (opts.target || process.env.SVS_TARGET || '').trim().toLowerCase() || undefined;
  const peersScript = resolvePeersScript(projectDir);
  const ctx = { projectDir, target, peersScript };

  let framingMode = 'newline'; // auto-switches to 'content-length' if client uses LSP headers
  let buf = Buffer.alloc(0);

  function writeMessage(msg) {
    const payload = JSON.stringify(msg);
    if (framingMode === 'content-length') {
      const byteLen = Buffer.byteLength(payload, 'utf8');
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${payload}`);
    } else {
      process.stdout.write(`${payload}\n`);
    }
  }

  async function dispatch(msg) {
    if (!msg || typeof msg !== 'object') return;
    const { id, method, params } = msg;

    // Notifications have no id — never reply.
    if (id === undefined || id === null) {
      return;
    }

    try {
      if (method === 'initialize') {
        const reqVer = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26';
        const protocolVersion = SUPPORTED_PROTOCOLS.has(reqVer) ? reqVer : '2025-03-26';
        writeMessage({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'svs-peers', version: '1.0.0' },
          },
        });
        return;
      }

      if (method === 'ping') {
        writeMessage({ jsonrpc: '2.0', id, result: {} });
        return;
      }

      if (method === 'tools/list') {
        writeMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
        return;
      }

      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments;
        if (typeof toolName !== 'string') {
          writeMessage({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Missing params.name' },
          });
          return;
        }
        const result = await handleToolCall(toolName, toolArgs, ctx);
        writeMessage({ jsonrpc: '2.0', id, result });
        return;
      }

      writeMessage({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${String(method)}` },
      });
    } catch (err) {
      writeMessage({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
      });
    }
  }

  function drainBuffer() {
    while (buf.length > 0) {
      // Skip leading whitespace/newlines between messages
      let start = 0;
      while (start < buf.length && (buf[start] === 0x20 || buf[start] === 0x09 || buf[start] === 0x0d || buf[start] === 0x0a)) {
        start++;
      }
      if (start > 0) {
        buf = buf.subarray(start);
        if (buf.length === 0) break;
      }

      // Check for Content-Length header framing
      const headPreview = buf.subarray(0, Math.min(buf.length, 32)).toString('ascii');
      if (/^Content-Length:/i.test(headPreview)) {
        framingMode = 'content-length';
        const sepIdx = buf.indexOf('\r\n\r\n');
        const altSepIdx = sepIdx === -1 ? buf.indexOf('\n\n') : -1;
        const headerEnd = sepIdx !== -1 ? sepIdx : altSepIdx;
        const sepLen = sepIdx !== -1 ? 4 : 2;
        if (headerEnd === -1) break;
        const headerStr = buf.subarray(0, headerEnd).toString('ascii');
        const m = /Content-Length:\s*(\d+)/i.exec(headerStr);
        if (!m) {
          buf = buf.subarray(headerEnd + sepLen);
          continue;
        }
        const bodyLen = Number(m[1]);
        const totalNeeded = headerEnd + sepLen + bodyLen;
        if (buf.length < totalNeeded) break;
        const bodyStr = buf.subarray(headerEnd + sepLen, totalNeeded).toString('utf8');
        buf = buf.subarray(totalNeeded);
        try {
          void dispatch(JSON.parse(bodyStr));
        } catch (err) {
          if (process.env.SVS_MCP_DEBUG) process.stderr.write(`[svs-mcp] parse error: ${String(err)}\n`);
        }
        continue;
      }

      // Standard MCP stdio newline-delimited JSON-RPC
      const nlIdx = buf.indexOf(0x0a);
      if (nlIdx === -1) break;
      const line = buf.subarray(0, nlIdx).toString('utf8').trim();
      buf = buf.subarray(nlIdx + 1);
      if (!line) continue;
      try {
        void dispatch(JSON.parse(line));
      } catch (err) {
        if (process.env.SVS_MCP_DEBUG) process.stderr.write(`[svs-mcp] parse error: ${String(err)}\n`);
      }
    }
  }

  process.stdin.on('data', (chunk) => {
    buf = Buffer.concat([buf, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    drainBuffer();
  });

  process.stdin.on('end', () => {
    // Allow trailing line without final newline (piped single-shot tests)
    const tail = buf.toString('utf8').trim();
    if (tail && !/^Content-Length:/i.test(tail)) {
      try {
        void dispatch(JSON.parse(tail));
      } catch {}
    }
  });
}

function isDirectEntry() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(__filename);
  } catch {
    try {
      return resolve(process.argv[1]) === resolve(__filename);
    } catch {
      return false;
    }
  }
}

if (isDirectEntry()) {
  const cli = parseCliArgs(process.argv.slice(2));
  startMcpStdioServer(cli);
}
