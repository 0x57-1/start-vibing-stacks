/**
 * Recent sessions for this project, by display name.
 * Claude, Kimi, and Grok each keep history in their own home folder.
 *
 * Fast head+tail reader: inspects huge Claude JSONLs (400 MB–1.3 GB) in < 30 ms
 * by reading only the first 64 KB + last 2 MB instead of streaming gigabytes.
 * Title priority (Claude): custom-title (/rename) > agent-name > ai-title >
 * summary > first real human prompt. Filters synthetic hook/system messages.
 */

import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  statSync,
} from 'fs';
import { homedir } from 'os';
import { join, resolve } from 'path';
import { claudeProjectSlug } from './platform.js';
import type { TargetId } from './targets/types.js';

export interface PastSession {
  id: string;
  title: string;
  at: number;
  started: number;
  lastPrompt: string;
  active: boolean;
}

const LIMIT = 10;
const CLAUDE_HEAD_BYTES = 64 * 1024;
const CLAUDE_TAIL_BYTES = 2 * 1024 * 1024;
const CLAUDE_DERIVED_SCAN_BYTES = 2 * 1024 * 1024;
const ACTIVE_WINDOW_MS = 180 * 1000;
const CLAUDE_AUTO_BRANCH_TITLE_RE = /\(Branch\)\s*$/;

export function isClaudeAutoBranchTitle(title: string): boolean {
  return CLAUDE_AUTO_BRANCH_TITLE_RE.test(title.trim());
}

function formatIsoDate(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Derive a branched Claude session title from its parent's title and the branch
 * creation date (`YYYY-MM-DD`). Replaces trailing date suffixes (e.g.
 * `pubweb-backend_2026-10-01` → `pubweb-backend_2026-12-13`,
 * `legolas-my-sites-2026_09_12` → `legolas-my-sites-2026_12_13`,
 * `Topic (2026-12-10)` → `Topic (2026-12-13)`) or appends ` (YYYY-MM-DD)`.
 */
export function deriveBranchedSessionTitle(parentTitle: string, derivedAtMs: number): string {
  const clean = parentTitle.trim();
  if (!clean) return '';
  const dateDash = formatIsoDate(derivedAtMs);
  if (/[_-]\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return clean.replace(/\d{4}-\d{2}-\d{2}$/, dateDash);
  }
  if (/[_-]\d{4}_\d{2}_\d{2}$/.test(clean)) {
    return clean.replace(/\d{4}_\d{2}_\d{2}$/, dateDash.replace(/-/g, '_'));
  }
  if (/\s+\(\d{4}-\d{2}-\d{2}\)$/.test(clean)) {
    return clean.replace(/\(\d{4}-\d{2}-\d{2}\)$/, `(${dateDash})`);
  }
  return `${clean} (${dateDash})`;
}

const SYNTHETIC_PROMPT_RE =
  /^\s*(Stop hook feedback:|<task-notification|<cross-session-message|<command-|<local-command-|<system-reminder|<ide_|This session is being continued from a previous conversation|Another Claude session sent a message:|\[Request interrupted|The user interrupted the previous|The user sent a message while|Caveat: The messages below were generated|User activated the skill\b)/i;

const SVS_SUBAGENT_SESSION_RE =
  /^\s*(HEAD=[0-9a-f]{6,}\s+filesTouched=|why=[^\n]{3,}|Stamp\s+[\w.-]+\s+(knowledge|docs)\b|Stamp\s+docs\s+for\s+commit\b|You are the (documenter|domain-updater|security-auditor|tester|commit-manager)\b)/i;

const TRIVIAL_COMMAND_TITLE_RE = /^\/[a-z0-9_-]{1,24}$/i;

export function isSyntheticPrompt(value: string): boolean {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  if (clean.startsWith('<')) return true;
  return SYNTHETIC_PROMPT_RE.test(clean);
}

export function cleanPromptText(value: string, maxLen = 72): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (isSyntheticPrompt(clean)) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

/** Read currently-active session IDs from `.claude/state/sessions/` (heartbeat < 180s). */
function readLiveSessionState(projectDir: string): Map<string, { active: boolean; at: number; title?: string }> {
  const out = new Map<string, { active: boolean; at: number; title?: string }>();
  const dir = join(projectDir, '.claude', 'state', 'sessions');
  if (!existsSync(dir)) return out;
  try {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const rec = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
          sessionId?: string;
          lastSeenAt?: string;
          title?: string;
        };
        if (!rec.sessionId) continue;
        const at = rec.lastSeenAt ? Date.parse(rec.lastSeenAt) : 0;
        const active = !Number.isNaN(at) && at > 0 && Date.now() - at < ACTIVE_WINDOW_MS;
        const safeTitle = rec.title && !isSyntheticPrompt(rec.title) ? rec.title.trim() : undefined;
        out.set(rec.sessionId, { active, at: Number.isNaN(at) ? 0 : at, title: safeTitle });
      } catch {
        /* tolerate corrupt state file */
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

export async function listPastSessions(projectDir: string, target: TargetId): Promise<PastSession[]> {
  try {
    const abs = resolve(projectDir);
    const live = readLiveSessionState(abs);
    let rows: PastSession[];
    if (target === 'claude') rows = claudeSessions(abs, live);
    else if (target === 'kimi') rows = kimiSessions(abs, live);
    else if (target === 'codex') rows = codexSessions(abs, live);
    else rows = grokSessions(abs, live);
    return newest(rows);
  } catch {
    return [];
  }
}

function newest(rows: PastSession[]): PastSession[] {
  const seen = new Set<string>();
  const out: PastSession[] = [];
  for (const row of rows.sort((a, b) => b.at - a.at)) {
    if (!row.id || seen.has(row.id)) continue;
    // Drop ghost/empty sessions (opened and closed with zero user content and no title)
    if (!row.title && !row.lastPrompt) continue;
    seen.add(row.id);
    out.push(row);
    if (out.length >= LIMIT) break;
  }
  return out;
}

function readHeadAndTail(path: string, headBytes: number, tailBytes: number): { head: string; tail: string } {
  const size = statSync(path).size;
  if (size <= headBytes + tailBytes) {
    const all = readFileSync(path, 'utf8');
    return { head: all, tail: '' };
  }
  const fd = openSync(path, 'r');
  try {
    const headBuf = Buffer.alloc(headBytes);
    readSync(fd, headBuf, 0, headBytes, 0);
    const tailBuf = Buffer.alloc(tailBytes);
    readSync(fd, tailBuf, 0, tailBytes, size - tailBytes);
    return { head: headBuf.toString('utf8'), tail: tailBuf.toString('utf8') };
  } finally {
    closeSync(fd);
  }
}

export function parseClaudeSessionChunks(
  head: string,
  tail: string,
  fallbackAt: number
): Omit<PastSession, 'id' | 'active'> & { derivedFromId?: string } {
  let customTitle = '';
  let agentName = '';
  let aiTitle = '';
  let summary = '';
  let derivedFromId = '';
  let started = 0;
  let lastEventAt = 0;
  let firstHumanPrompt = '';
  let lastHumanPrompt = '';
  let explicitLastPrompt = '';

  const processLines = (chunk: string, isTail: boolean) => {
    if (!chunk) return;
    const lines = chunk.split('\n');
    for (const line of lines) {
      if (!line || line[0] !== '{' || line.length > 250_000) continue;
      let row: {
        type?: string;
        customTitle?: unknown;
        agentName?: unknown;
        aiTitle?: unknown;
        summary?: unknown;
        sessions?: unknown;
        timestamp?: unknown;
        lastPrompt?: unknown;
        isMeta?: unknown;
        message?: { role?: string; content?: unknown };
      };
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }

      if (typeof row.timestamp === 'string') {
        const ts = Date.parse(row.timestamp);
        if (!Number.isNaN(ts)) {
          if (!started || (!isTail && ts < started)) started = ts;
          if (ts > lastEventAt) lastEventAt = ts;
        }
      }

      if (row.type === 'custom-title' && typeof row.customTitle === 'string' && row.customTitle.trim()) {
        customTitle = row.customTitle.trim();
      } else if (row.type === 'agent-name' && typeof row.agentName === 'string' && row.agentName.trim()) {
        agentName = row.agentName.trim();
      } else if (row.type === 'ai-title' && typeof row.aiTitle === 'string' && row.aiTitle.trim()) {
        aiTitle = row.aiTitle.trim();
      } else if (row.type === 'summary' && typeof row.summary === 'string' && row.summary.trim()) {
        summary = row.summary.trim();
      } else if (row.type === 'derived-from' && !derivedFromId && Array.isArray(row.sessions)) {
        const branchRef = row.sessions.find(
          (s): s is { id: string; via?: string } =>
            Boolean(s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' && (s as { via?: unknown }).via === 'branch')
        );
        const firstRef = row.sessions.find(
          (s): s is { id: string } =>
            Boolean(s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string')
        );
        const chosen = branchRef || firstRef;
        if (chosen?.id?.trim()) derivedFromId = chosen.id.trim();
      } else if (row.type === 'last-prompt' && typeof row.lastPrompt === 'string') {
        const cleaned = cleanPromptText(row.lastPrompt, 120);
        if (cleaned) explicitLastPrompt = cleaned;
      } else if (row.type === 'user' && !row.isMeta) {
        const text = extractUserText(row.message?.content);
        const cleaned = cleanPromptText(text, 120);
        if (cleaned) {
          if (!firstHumanPrompt) firstHumanPrompt = cleaned;
          lastHumanPrompt = cleaned;
        }
      }
    }
  };

  processLines(head, false);
  processLines(tail, true);

  const lastPrompt = cleanPromptText(lastHumanPrompt || explicitLastPrompt, 72);
  const title = (
    customTitle ||
    agentName ||
    aiTitle ||
    summary ||
    cleanPromptText(firstHumanPrompt, 54) ||
    cleanPromptText(lastPrompt, 54)
  ).trim();

  const at = lastEventAt > 0 ? Math.max(lastEventAt, fallbackAt) : fallbackAt;
  return {
    title,
    at,
    started: started || fallbackAt,
    lastPrompt,
    ...(derivedFromId ? { derivedFromId } : {}),
  };
}

function extractUserText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      if (typeof block === 'string') {
        parts.push(block);
      } else if (block && typeof block === 'object') {
        const b = block as { type?: string; text?: unknown };
        // Skip tool_result / image blocks — keep actual typed human text
        if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
      }
    }
    return parts.join(' ');
  }
  return '';
}

/**
 * Scan up to `CLAUDE_DERIVED_SCAN_BYTES` from the start of a branched Claude
 * JSONL to find its `derived-from` parent ID when it sat outside the 64 KB head
 * and 2 MB tail (common on 5–25 MB sessions after compact_boundary).
 */
function scanDerivedFromId(filePath: string): string {
  if (!existsSync(filePath)) return '';
  try {
    const size = statSync(filePath).size;
    const take = Math.min(size, CLAUDE_DERIVED_SCAN_BYTES);
    const buf = Buffer.alloc(take);
    const fd = openSync(filePath, 'r');
    try {
      readSync(fd, buf, 0, take, 0);
    } finally {
      closeSync(fd);
    }
    const text = buf.toString('utf8');
    for (const line of text.split('\n')) {
      if (!line.includes('"derived-from"')) continue;
      try {
        const row = JSON.parse(line) as { type?: string; sessions?: unknown };
        if (row.type !== 'derived-from' || !Array.isArray(row.sessions)) continue;
        const branchRef = row.sessions.find(
          (s): s is { id: string; via?: string } =>
            Boolean(s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string' && (s as { via?: unknown }).via === 'branch')
        );
        const firstRef = row.sessions.find(
          (s): s is { id: string } =>
            Boolean(s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string')
        );
        const id = (branchRef || firstRef)?.id?.trim();
        if (id) return id;
      } catch {
        /* ignore partial line */
      }
    }
  } catch {
    /* ignore */
  }
  return '';
}

/**
 * When Claude Code auto-branches a session (`via: "branch"`) and overwrites its
 * title with `<prompt snippet> (Branch)` or `Branched session (Branch)`, trace
 * the `derived-from` parent chain in `dir` and derive a clean title carrying
 * the parent's name updated with the branch creation date.
 */
export function resolveClaudeBranchedTitle(
  dir: string,
  sessionId: string,
  currentTitle: string,
  derivedAtMs: number,
  hintParentId?: string,
  cache: Map<string, { title: string; derivedFromId?: string }> = new Map()
): string {
  if (!isClaudeAutoBranchTitle(currentTitle)) return currentTitle;

  const visited = new Set<string>([sessionId]);
  let nextId = hintParentId || scanDerivedFromId(join(dir, `${sessionId}.jsonl`));

  for (let depth = 0; depth < 5 && nextId; depth++) {
    if (visited.has(nextId)) break;
    visited.add(nextId);

    const parentPath = join(dir, `${nextId}.jsonl`);
    if (!existsSync(parentPath)) break;

    let cached = cache.get(nextId);
    if (!cached) {
      try {
        const st = statSync(parentPath);
        const { head, tail } = readHeadAndTail(parentPath, CLAUDE_HEAD_BYTES, CLAUDE_TAIL_BYTES);
        const detail = parseClaudeSessionChunks(head, tail, st.mtimeMs);
        cached = { title: detail.title, derivedFromId: detail.derivedFromId };
        cache.set(nextId, cached);
      } catch {
        break;
      }
    }

    if (cached.title && !isClaudeAutoBranchTitle(cached.title)) {
      return deriveBranchedSessionTitle(cached.title, derivedAtMs);
    }

    nextId = cached.derivedFromId || scanDerivedFromId(parentPath);
  }

  return currentTitle;
}

function claudeSessions(
  projectDir: string,
  live: Map<string, { active: boolean; at: number; title?: string }>
): PastSession[] {
  const dir = join(homedir(), '.claude', 'projects', claudeProjectSlug(projectDir));
  if (!existsSync(dir)) return [];

  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => {
      const path = join(dir, name);
      try {
        const st = statSync(path);
        const birth = st.birthtimeMs && st.birthtimeMs > 0 ? st.birthtimeMs : 0;
        return { path, id: name.slice(0, -'.jsonl'.length), at: st.mtimeMs, birth, size: st.size };
      } catch {
        return null;
      }
    })
    .filter((x): x is { path: string; id: string; at: number; birth: number; size: number } => Boolean(x && x.size > 0))
    .sort((a, b) => b.at - a.at)
    .slice(0, 30);

  const parentCache = new Map<string, { title: string; derivedFromId?: string }>();
  const rows: PastSession[] = [];
  for (const file of files) {
    try {
      const { head, tail } = readHeadAndTail(file.path, CLAUDE_HEAD_BYTES, CLAUDE_TAIL_BYTES);
      const detail = parseClaudeSessionChunks(head, tail, file.at);
      parentCache.set(file.id, { title: detail.title, derivedFromId: detail.derivedFromId });
      const liveInfo = live.get(file.id);
      const rawTitle = detail.title || liveInfo?.title || '';
      const derivedAt = file.birth || detail.started || file.at;
      const title = isClaudeAutoBranchTitle(rawTitle)
        ? resolveClaudeBranchedTitle(dir, file.id, rawTitle, derivedAt, detail.derivedFromId, parentCache)
        : rawTitle;
      const at = liveInfo?.at ? Math.max(detail.at, liveInfo.at) : detail.at;
      rows.push({
        id: file.id,
        title,
        at,
        started: detail.started,
        lastPrompt: detail.lastPrompt,
        active: Boolean(liveInfo?.active),
      });
    } catch {
      /* skip unreadable session */
    }
  }
  return rows;
}

function kimiSessions(
  projectDir: string,
  live: Map<string, { active: boolean; at: number; title?: string }>
): PastSession[] {
  const index = join(homedir(), '.kimi-code', 'session_index.jsonl');
  if (!existsSync(index)) return [];
  const dirs = new Map<string, string>();
  for (const line of readFileSync(index, 'utf8').split('\n')) {
    if (!line.includes(projectDir)) continue;
    try {
      const row = JSON.parse(line) as { sessionId?: string; sessionDir?: string; workDir?: string };
      if (resolve(row.workDir || '') !== projectDir) continue;
      if (row.sessionId && row.sessionDir) dirs.set(row.sessionId, row.sessionDir);
    } catch {
      /* skip broken index line */
    }
  }
  const rows: PastSession[] = [];
  for (const [id, dir] of dirs) {
    const statePath = join(dir, 'state.json');
    if (!existsSync(statePath)) continue;
    try {
      const state = JSON.parse(readFileSync(statePath, 'utf8')) as {
        title?: string;
        isCustomTitle?: boolean;
        updatedAt?: string | number;
        archived?: boolean;
        createdAt?: string | number;
      };
      if (state.archived) continue;
      const started = timeMs(state.createdAt, statSync(statePath).mtimeMs);
      const at = timeMs(state.updatedAt, started);
      const wire = join(dir, 'agents', 'main', 'wire.jsonl');
      const lastPrompt = cleanPromptText(kimiLastPrompt(wire), 72);
      const rawTitle = (state.title || '').trim();
      const goodTitle =
        rawTitle &&
        (state.isCustomTitle || (!TRIVIAL_COMMAND_TITLE_RE.test(rawTitle) && !isSyntheticPrompt(rawTitle)))
          ? rawTitle
          : '';
      const liveInfo = live.get(id);
      rows.push({
        id,
        title: goodTitle || cleanPromptText(lastPrompt, 54) || liveInfo?.title || '',
        at: liveInfo?.at ? Math.max(at, liveInfo.at) : at,
        started,
        lastPrompt,
        active: Boolean(liveInfo?.active),
      });
    } catch {
      /* skip one session */
    }
  }
  return rows;
}

function grokSessions(
  projectDir: string,
  live: Map<string, { active: boolean; at: number; title?: string }>
): PastSession[] {
  const dir = join(homedir(), '.grok', 'sessions', encodeURIComponent(projectDir));
  if (!existsSync(dir)) return [];

  // Pre-sort by summary.json mtime and inspect only the 30 newest to keep picker < 50 ms
  const candidates = readdirSync(dir)
    .map((name) => {
      const summary = join(dir, name, 'summary.json');
      try {
        if (!existsSync(summary)) return null;
        return { name, summary, mtime: statSync(summary).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x): x is { name: string; summary: string; mtime: number } => Boolean(x))
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, 30);

  const rows: PastSession[] = [];
  for (const { name, summary, mtime } of candidates) {
    try {
      const row = JSON.parse(readFileSync(summary, 'utf8')) as {
        custom_title?: string;
        title?: string;
        generated_title?: string;
        session_summary?: string;
        created_at?: string | number;
        updated_at?: string | number;
        last_turn_summary?: string;
        last_active_at?: string | number;
        parent_session_id?: string | null;
        is_subagent?: boolean;
      };
      if (row.parent_session_id || row.is_subagent) continue;
      const chat = join(dir, name, 'chat_history.jsonl');
      const rawChatPrompt = grokLastPrompt(chat);
      const rawTitle = (
        row.custom_title ||
        row.title ||
        row.generated_title ||
        row.session_summary ||
        ''
      )
        .trim()
        .split('\n')[0] || '';

      // Skip spawned SVS subagent sessions (documenter / domain-updater / tester)
      if (SVS_SUBAGENT_SESSION_RE.test(rawTitle) || SVS_SUBAGENT_SESSION_RE.test(rawChatPrompt)) {
        continue;
      }

      const lastPrompt = cleanPromptText(rawChatPrompt || row.last_turn_summary || '', 72);
      const at = timeMs(row.updated_at || row.last_active_at, mtime);
      const started = timeMs(row.created_at, at);
      const liveInfo = live.get(name);
      rows.push({
        id: name,
        title: rawTitle || cleanPromptText(lastPrompt, 54) || liveInfo?.title || '',
        at: liveInfo?.at ? Math.max(at, liveInfo.at) : at,
        started,
        lastPrompt,
        active: Boolean(liveInfo?.active),
      });
    } catch {
      /* skip one session */
    }
  }
  return rows;
}

function timeMs(value: string | number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === 'string' && value) {
    const n = Date.parse(value);
    if (!Number.isNaN(n)) return n;
    const asNum = Number(value);
    if (Number.isFinite(asNum)) return asNum < 1e12 ? asNum * 1000 : asNum;
  }
  return fallback;
}

function plain(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(plain).filter(Boolean).join(' ');
  if (value && typeof value === 'object') {
    const row = value as { text?: unknown; content?: unknown; input?: unknown };
    if (typeof row.text === 'string') return row.text;
    if (typeof row.input === 'string') return row.input;
    if (row.content !== undefined) return plain(row.content);
  }
  return '';
}

function fileText(path: string): string {
  if (!existsSync(path)) return '';
  const size = statSync(path).size;
  if (size <= 4_000_000) return readFileSync(path, 'utf8');
  const take = Math.min(size, 400_000);
  const buf = Buffer.alloc(take);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, buf, 0, take, size - take);
  } finally {
    closeSync(fd);
  }
  return buf.toString('utf8');
}

function kimiLastPrompt(path: string): string {
  let last = '';
  for (const line of fileText(path).split('\n')) {
    if (!line.includes('turn.prompt')) continue;
    try {
      const row = JSON.parse(line) as { type?: string; input?: unknown };
      if (row.type !== 'turn.prompt') continue;
      const text = plain(row.input);
      if (text && !isSyntheticPrompt(text)) last = text;
    } catch {
      /* partial tail line ignored */
    }
  }
  return last;
}

function grokLastPrompt(path: string): string {
  let last = '';
  for (const line of fileText(path).split('\n')) {
    if (!line.includes('"user"')) continue;
    try {
      const row = JSON.parse(line) as { type?: string; content?: unknown };
      if (row.type !== 'user') continue;
      const text = plain(row.content);
      if (text && !isSyntheticPrompt(text)) last = text;
    } catch {
      /* partial tail line ignored */
    }
  }
  return last;
}

/**
 * OpenAI Codex CLI session history (`~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`).
 * Scans the newest rollout files (capped at 80) and filters by `session_meta.payload.cwd`.
 */
function codexSessions(
  projectDir: string,
  live: Map<string, { active: boolean; at: number; title?: string }>
): PastSession[] {
  const codexHome = process.env['CODEX_HOME'] || join(homedir(), '.codex');
  const root = join(codexHome, 'sessions');
  if (!existsSync(root)) return [];

  const files: { path: string; mtime: number }[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    try {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, ent.name);
        if (ent.isDirectory()) {
          walk(full, depth + 1);
        } else if (ent.isFile() && ent.name.endsWith('.jsonl')) {
          try {
            files.push({ path: full, mtime: statSync(full).mtimeMs });
          } catch {}
        }
      }
    } catch {}
  };
  walk(root, 0);

  files.sort((a, b) => b.mtime - a.mtime);
  const out: PastSession[] = [];
  const want = resolve(projectDir);

  for (const f of files.slice(0, 80)) {
    try {
      const { head, tail } = readHeadAndTail(f.path, 32 * 1024, 128 * 1024);
      let id = '';
      let cwd = '';
      let started = f.mtime;
      let firstPrompt = '';
      let lastPrompt = '';

      for (const line of head.split('\n')) {
        if (!line.trim()) continue;
        try {
          const row = JSON.parse(line) as {
            type?: string;
            timestamp?: string;
            payload?: { id?: string; cwd?: string; role?: string; content?: unknown; message?: string };
          };
          if (row.type === 'session_meta' && row.payload) {
            if (row.payload.id) id = row.payload.id;
            if (row.payload.cwd) cwd = row.payload.cwd;
            if (row.timestamp) {
              const parsed = Date.parse(row.timestamp);
              if (Number.isFinite(parsed) && parsed > 0) started = parsed;
            }
          } else if (row.type === 'event_msg' && row.payload?.message && !firstPrompt) {
            const cleaned = cleanPromptText(row.payload.message, 120);
            if (cleaned) firstPrompt = cleaned;
          } else if (row.type === 'response_item' && row.payload?.role === 'user' && !firstPrompt) {
            const cleaned = cleanPromptText(plain(row.payload.content), 120);
            if (cleaned) firstPrompt = cleaned;
          }
        } catch {}
      }

      if (!id || !cwd || resolve(cwd) !== want) continue;

      for (const line of tail.split('\n')) {
        if (!line.trim()) continue;
        try {
          const row = JSON.parse(line) as {
            type?: string;
            payload?: { role?: string; content?: unknown; message?: string };
          };
          if (row.type === 'response_item' && row.payload?.role === 'user') {
            const cleaned = cleanPromptText(plain(row.payload.content), 72);
            if (cleaned) lastPrompt = cleaned;
          } else if (row.type === 'event_msg' && row.payload?.message) {
            const cleaned = cleanPromptText(row.payload.message, 72);
            if (cleaned) lastPrompt = cleaned;
          }
        } catch {}
      }

      const liveRec = live.get(id);
      const title = liveRec?.title || cleanPromptText(firstPrompt, 72) || lastPrompt;
      out.push({
        id,
        title,
        at: Math.max(f.mtime, liveRec?.at ?? 0),
        started,
        lastPrompt: lastPrompt || cleanPromptText(firstPrompt, 72),
        active: Boolean(liveRec?.active),
      });
      if (out.length >= LIMIT) break;
    } catch {}
  }

  return out;
}
