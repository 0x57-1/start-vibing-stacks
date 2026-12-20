#!/usr/bin/env node
// @sv-version: 1.0.0
/**
 * PreToolUse Hook — Workflow Guard (Claude Code only)
 *
 * Wired with matcher `Workflow` (zero overhead on normal Read/Edit/Write/Bash/Agent calls).
 * Prevents runaway multi-phase "ultracode" Workflows that burn millions of tokens on
 * simple questions, guides, markdown/plan edits, or silent all-Opus subagent swarms:
 *
 *   1. Opt-in only: blocks unrequested `Workflow` invocations when the user's latest prompt
 *      did NOT explicitly ask for ultracode / a multi-agent workflow.
 *   2. Max 1 Workflow per turn (default; override `SVS_WORKFLOW_MAX_PER_TURN`): prevents
 *      chaining multiple Workflows back-to-back without delivering results to the user.
 *   3. Explicit `model:` on every `agent()` call: prevents Claude Code's `workflow-authoring`
 *      default ("omit opts.model") from silently spawning an all-Opus 5.5 swarm instead of
 *      Sonnet 5.5 workers backed by the inherited Opus 5.5 advisor.
 *   4. Phase cap ≤ 2 phases (default; override `SVS_WORKFLOW_MAX_PHASES`): prevents recursive
 *      Write → Adversarial Verify → Fix → Re-verify token black holes.
 *
 * Always uses `permissionDecision: "deny"` (NEVER `"ask"`, which hangs BypassMode subagents)
 * with `continue: true` so Claude receives the actionable guidance and responds directly.
 *
 * Config (env):
 *   SVS_WORKFLOW_GUARD=0         — disable the guard entirely
 *   SVS_WORKFLOW_MAX_PHASES=<n>  — max phases per Workflow (default 2)
 *   SVS_WORKFLOW_MAX_PER_TURN=<n> — max Workflows per user turn (default 1)
 *
 * Fail-open: any unexpected error approves silently.
 */

import { existsSync, readFileSync, realpathSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import {
  detectSvsTarget,
  getProjectDir,
  getStateDir,
  readSession,
  readStdinJson,
  writeSession,
  type SessionRecord,
} from './_state.js';

const DEFAULT_MAX_PHASES = 2;
const DEFAULT_MAX_PER_TURN = 1;

/** Explicit negations or complaints about ultracode / workflow (must NOT opt in). */
const NEGATED_WORKFLOW_RE =
  /\b(sem|no|not|without|don'?t|do\s+not|n[aã]o|nunca|never|evit[ae]|avoid|pare|stop|cancel|abort|precisa\s+de\s+(?:um\s+)?)[\w\s,'-]{0,24}\b(ultracode|workflow|subagents?|subagentes?)\b/i;

/** Explicit opt-in signals where the user clearly asks for ultracode / a multi-agent Workflow. */
const EXPLICIT_WORKFLOW_OPT_IN_RE =
  /(?:\/effort\s+ultracode|\bultracode\b|\b(?:use|run|launch|start|execute|roda|rode|rodar|executa|execute|executar|abre|abra|abrir|inicia|inicie|fa[cç]a\s+um|fazer\s+um)\s+(?:um\s+|o\s+|a\s+)?(?:multi-?agent\s+|parallel\s+)?workflow\b|\b(?:multi-?agent|parallel)\s+workflow\b|\bworkflow\s+paralelo\b|\borquestra[cç][aã]o\s+paralela\b)/i;

/**
 * Returns true ONLY when the user prompt explicitly opts into ultracode / a multi-agent Workflow
 * (and is not negating or questioning why one ran).
 * Does NOT match unrelated mentions like "fix the GitHub Actions workflow".
 */
export function promptExplicitlyRequestsWorkflow(prompt: string): boolean {
  const text = (prompt || '').trim();
  if (!text) return false;
  if (NEGATED_WORKFLOW_RE.test(text)) return false;
  return EXPLICIT_WORKFLOW_OPT_IN_RE.test(text);
}

/**
 * Produce a same-length code skeleton where comments and string/template literal contents
 * are replaced with spaces (preserving string quotes/backticks and `${...}` expressions).
 * Prevents prompt prose from falsely matching `agent(` or `phase(`.
 */
function stripCommentsAndStrings(src: string): string {
  const out: string[] = [];
  let i = 0;
  const n = src.length;

  const pushSpaces = (count: number) => {
    for (let k = 0; k < count; k++) out.push(' ');
  };

  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];

    // Line comment
    if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') {
        out.push(' ');
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      out.push(' ', ' ');
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        out.push(src[i] === '\n' ? '\n' : ' ');
        i++;
      }
      if (i < n) {
        out.push(' ', ' ');
        i += 2;
      }
      continue;
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out.push(quote);
      i++;
      while (i < n) {
        if (src[i] === '\\' && i + 1 < n) {
          pushSpaces(2);
          i += 2;
          continue;
        }
        if (src[i] === quote) {
          out.push(quote);
          i++;
          break;
        }
        out.push(src[i] === '\n' ? '\n' : ' ');
        i++;
      }
      continue;
    }

    // Template literal (preserve `${...}` code structure, blank out literal text)
    if (ch === '`') {
      out.push('`');
      i++;
      let exprDepth = 0;
      while (i < n) {
        if (exprDepth === 0) {
          if (src[i] === '\\' && i + 1 < n) {
            pushSpaces(2);
            i += 2;
            continue;
          }
          if (src[i] === '$' && src[i + 1] === '{') {
            out.push(' ', ' ');
            i += 2;
            exprDepth = 1;
            continue;
          }
          if (src[i] === '`') {
            out.push('`');
            i++;
            break;
          }
          out.push(src[i] === '\n' ? '\n' : ' ');
          i++;
        } else {
          if (src[i] === '{') exprDepth++;
          else if (src[i] === '}') {
            exprDepth--;
            if (exprDepth === 0) {
              out.push(' ');
              i++;
              continue;
            }
          }
          out.push(src[i]);
          i++;
        }
      }
      continue;
    }

    out.push(ch);
    i++;
  }

  return out.join('');
}

export interface WorkflowScriptInspection {
  agentCount: number;
  agentCallsMissingModel: number;
  phaseCount: number;
}

/**
 * Inspect a Claude Code Workflow JS/TS script for:
 *  - total `agent(...)` invocations and how many omit an explicit `model` option
 *  - total workflow phases (`phase(...)` / `ui.phase(...)`)
 */
export function inspectWorkflowScript(script: string): WorkflowScriptInspection {
  if (!script || !script.trim()) {
    return { agentCount: 0, agentCallsMissingModel: 0, phaseCount: 0 };
  }

  const code = stripCommentsAndStrings(script);

  // Count standalone phase() or ui.phase() calls (ignore definitions like `function phase(`).
  let phaseCount = 0;
  const phaseRe = /(?:\bui\s*\.\s*|\b)phase\s*\(/g;
  let pm: RegExpExecArray | null;
  while ((pm = phaseRe.exec(code)) !== null) {
    const before = code.slice(Math.max(0, pm.index - 16), pm.index);
    if (/\bfunction\s+$/.test(before)) continue;
    phaseCount++;
  }

  // Find standalone `agent(` calls (not `.agent(` or `function agent(` or `subagent(`).
  let agentCount = 0;
  let agentCallsMissingModel = 0;
  const agentRe = /\bagent\s*\(/g;
  let am: RegExpExecArray | null;
  while ((am = agentRe.exec(code)) !== null) {
    const prevIdx = am.index - 1;
    // Skip member calls like `foo.agent(` or function declarations `function agent(`
    let back = prevIdx;
    while (back >= 0 && /\s/.test(code[back])) back--;
    if (back >= 0 && code[back] === '.') continue;
    const before = code.slice(Math.max(0, am.index - 16), am.index);
    if (/\bfunction\s+$/.test(before)) continue;

    // Scan to matching `)` of this `agent(...)` invocation on the stripped skeleton
    const openParen = am.index + am[0].length - 1;
    let depth = 1;
    let pos = openParen + 1;
    while (pos < code.length && depth > 0) {
      if (code[pos] === '(') depth++;
      else if (code[pos] === ')') depth--;
      pos++;
    }
    const callArgs = code.slice(openParen + 1, Math.max(openParen + 1, pos - 1));
    agentCount++;

    // Explicit `model: ...` or object shorthand `{ model }` / `{ ..., model, ... }`
    const hasExplicitModel =
      /\bmodel\s*:/.test(callArgs) || /[{,]\s*model\s*[,}]/.test(callArgs);
    if (!hasExplicitModel) {
      agentCallsMissingModel++;
    }
  }

  return { agentCount, agentCallsMissingModel, phaseCount };
}

export interface WorkflowEvaluationInput {
  script: string;
  session: SessionRecord | null;
  maxPhases?: number;
  maxPerTurn?: number;
}

export interface WorkflowVerdict {
  allow: boolean;
  reason?: string;
  inspection: WorkflowScriptInspection;
}

export function evaluateWorkflowCall(input: WorkflowEvaluationInput): WorkflowVerdict {
  const maxPhases = input.maxPhases ?? DEFAULT_MAX_PHASES;
  const maxPerTurn = input.maxPerTurn ?? DEFAULT_MAX_PER_TURN;
  const inspection = inspectWorkflowScript(input.script);

  // Rule 1: Opt-in only — block unrequested Workflows when a live session did not ask for one.
  if (input.session && input.session.lastPromptAllowsWorkflow !== true) {
    return {
      allow: false,
      inspection,
      reason:
        `[SVS workflow-guard] Blocked unrequested Workflow. The user did not ask for ultracode/Workflow on this turn. ` +
        `Answer questions directly and edit 1–5 files / docs / plans inline with Read/Edit/Bash (at most 1 targeted ` +
        `claude-sonnet-5-5 Agent if genuinely needed). Do NOT launch multi-agent Workflows unless the user explicitly requests one.`,
    };
  }

  // Rule 2: Cap Workflows per turn to stop silent back-to-back chaining.
  const priorCount = input.session?.workflowCountThisTurn ?? 0;
  if (input.session && priorCount >= maxPerTurn) {
    return {
      allow: false,
      inspection,
      reason:
        `[SVS workflow-guard] Blocked chained Workflow (#${priorCount + 1} this turn; cap ${maxPerTurn}). ` +
        `Deliver concrete results to the user first instead of chaining multiple Workflows in a single turn.`,
    };
  }

  // Rule 3: Every `agent()` call must explicitly specify `model:` (no silent all-Opus swarm).
  if (inspection.agentCallsMissingModel > 0) {
    return {
      allow: false,
      inspection,
      reason:
        `[SVS workflow-guard] Blocked Workflow: ${inspection.agentCallsMissingModel} of ${inspection.agentCount} ` +
        `agent() call(s) omit \`model:\` (which silently inherits Opus 5.5 for every subagent). ` +
        `Pass \`model: 'claude-sonnet-5-5'\` explicitly (effort 'low' for reads/ops; 'medium'/'high' + inherited ` +
        `claude-opus-5-5 advisor for coding), reserving \`model: 'claude-opus-5-5'\` only for frontier/security slices.`,
    };
  }

  // Rule 4: Cap workflow phases to stop Write → Adversarial Verify → Fix → Re-verify token sinks.
  if (inspection.phaseCount > maxPhases) {
    return {
      allow: false,
      inspection,
      reason:
        `[SVS workflow-guard] Blocked Workflow with ${inspection.phaseCount} phases (cap ${maxPhases}). ` +
        `Keep Workflows to ≤ ${maxPhases} focused phases (e.g. parallel work → concise synthesis) without recursive adversarial loops.`,
    };
  }

  return { allow: true, inspection };
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? n : fallback;
}

function approve(): void {
  console.log(JSON.stringify({ continue: true }));
}

function deny(reason: string): void {
  console.log(
    JSON.stringify({
      continue: true,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    })
  );
}

function extractScriptText(toolInput: any): string {
  if (!toolInput || typeof toolInput !== 'object') return '';
  if (typeof toolInput.script === 'string' && toolInput.script.trim()) {
    return toolInput.script;
  }
  const scriptPath = toolInput.scriptPath || toolInput.script_path || toolInput.file_path;
  if (typeof scriptPath === 'string' && scriptPath.trim() && existsSync(scriptPath)) {
    try {
      return readFileSync(scriptPath, 'utf8');
    } catch {
      return '';
    }
  }
  return '';
}

async function main(): Promise<void> {
  if (process.env['SVS_WORKFLOW_GUARD'] === '0') {
    approve();
    return;
  }

  const input = await readStdinJson(1500);
  if (detectSvsTarget(input) !== 'claude') {
    approve();
    return;
  }

  const toolName: string = input.tool_name || input.toolName || '';
  if (toolName !== 'Workflow') {
    approve();
    return;
  }

  const toolInput: any = input.tool_input || input.toolInput || {};
  const script = extractScriptText(toolInput);
  const sessionId: string | undefined = input.session_id || input.sessionId;
  const projectDir = getProjectDir();
  const stateDir = getStateDir(projectDir);
  const session = sessionId ? readSession(stateDir, sessionId) : null;

  const verdict = evaluateWorkflowCall({
    script,
    session,
    maxPhases: parsePositiveInt(process.env['SVS_WORKFLOW_MAX_PHASES'], DEFAULT_MAX_PHASES),
    maxPerTurn: parsePositiveInt(process.env['SVS_WORKFLOW_MAX_PER_TURN'], DEFAULT_MAX_PER_TURN),
  });

  if (!verdict.allow) {
    deny(verdict.reason || '[SVS workflow-guard] Workflow blocked.');
    return;
  }

  if (session) {
    try {
      writeSession(stateDir, {
        ...session,
        workflowCountThisTurn: (session.workflowCountThisTurn ?? 0) + 1,
      });
    } catch {}
  }

  approve();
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
    approve();
    process.exit(0);
  });
}
