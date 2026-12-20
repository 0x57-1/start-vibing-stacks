#!/usr/bin/env node
// @sv-version: 1.1.0
/**
 * PreToolUse Hook — Hybrid Workflow Guard (Claude Code only)
 *
 * Wired with matcher `Workflow` (zero overhead on normal Read/Edit/Write/Bash/Agent calls).
 * Prevents runaway multi-phase "ultracode" Workflows on simple questions, guides, markdown/plan
 * edits, or silent all-Opus subagent swarms, while allowing lean automatic Workflows when a
 * genuinely large implementation / post-plan task or `/effort ultracode` warrants it:
 *
 *   1. Hybrid eligibility:
 *      - BLOCKS `Workflow` on Q&A, step-by-step guides, short acknowledgments, doc/plan-only
 *        updates, or explicit negations ("sem ultracode").
 *      - ALLOWS `Workflow` automatically on genuinely complex multi-module coding/architecture
 *        tasks, post-plan approvals, explicit user opt-in ("rode um ultracode..."), or when
 *        the user enabled `/effort ultracode` / `.claude/settings.local.json` (`ultracode: true`).
 *      - Also inspects the script itself to reject doc/guide-only Workflows unless opted in.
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
 *   SVS_WORKFLOW_GUARD=0          — disable the guard entirely
 *   SVS_WORKFLOW_MAX_PHASES=<n>   — max phases per Workflow (default 2)
 *   SVS_WORKFLOW_MAX_PER_TURN=<n> — max Workflows per user turn (default 1)
 *
 * Fail-open: any unexpected error approves silently.
 */

import { existsSync, openSync, readFileSync, readSync, closeSync, realpathSync, statSync } from 'fs';
import { join } from 'path';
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

export type WorkflowEligibility = 'opt_in' | 'eligible_complex' | 'blocked_simple' | 'negated';

const DEFAULT_MAX_PHASES = 2;
const DEFAULT_MAX_PER_TURN = 1;

/** Explicit negations or complaints about ultracode / workflow (must ALWAYS block). */
const NEGATED_WORKFLOW_RE =
  /\b(sem|no|not|without|don'?t|do\s+not|n[aã]o|nunca|never|evit[ae]|avoid|pare|stop|cancel|abort|precisa\s+de\s+(?:um\s+)?)[\w\s,'-]{0,24}\b(ultracode|workflow|subagents?|subagentes?)\b/i;

/** Explicit opt-in signals where the user clearly asks for ultracode / a multi-agent Workflow. */
const EXPLICIT_WORKFLOW_OPT_IN_RE =
  /(?:\/effort\s+ultracode|\bultracode\b|\b(?:use|run|launch|start|execute|roda|rode|rodar|executa|execute|executar|abre|abra|abrir|inicia|inicie|fa[cç]a\s+um|fazer\s+um)\s+(?:um\s+|o\s+|a\s+)?(?:multi-?agent\s+|parallel\s+)?workflow\b|\b(?:multi-?agent|parallel)\s+workflow\b|\bworkflow\s+paralelo\b|\borquestra[cç][aã]o\s+paralela\b)/i;

/** Plan Mode approval / "implement the plan" signals — eligible for a lean bounded Workflow. */
const PLAN_APPROVAL_RE =
  /\b(aprovad[oa]|approved|pode\s+(?:implementar|executar|seguir\s+com\s+o\s+plano|come[cç]ar\s+a\s+implementa[cç][aã]o)|implement\s+the\s+plan|execute\s+the\s+plan|go\s+ahead\s+with\s+the\s+plan|proceed\s+with\s+the\s+plan)\b/i;

/** Q&A / guide / how-to / explanation prompts — answer directly, never spin up a Workflow. */
const GUIDE_OR_QA_RE =
  /\b(passo\s+a\s+passo|step[- ]by[- ]step|como\s+(?:fazer|migrar|configurar|funciona|usar|mudar|alterar|criar\s+conta)|how\s+(?:to|do\s+i|does)|explique|me\s+explica|explain|o\s+que\s+[eé]|what\s+is|qual\s+a\s+diferen[cç]a|guia\s+de|tutorial|resuma|summarize)\b/i;

/** Doc / markdown / plan-text-only edits — edit directly inline, never spin up a Workflow. */
const DOC_ONLY_PROMPT_RE =
  /\b(atualiz[ae]r?|editar?|reescrev[ae]r?|corrigir?|update|edit|rewrite)\s+(?:o\s+|a\s+|os\s+|as\s+|the\s+|this\s+)?(?:plano|plan|doc|docs|documenta[cç][aã]o|readme|changelog|markdown|\.md)\b/i;

/** Real codebase engineering / multi-module complexity verbs. */
const COMPLEX_WORK_VERB_RE =
  /\b(implement(?:e|ar|ation)?|refactor(?:e|ar)?|refator(?:e|ar)|arquitet(?:ura|ar)|architect(?:ure)?|migrar?\s+(?:o\s+)?(?:c[oó]digo|banco|schema|stack|backend|frontend|app)|migrate\s+(?:the\s+)?(?:codebase|db|schema|backend|frontend|app)|constru(?:a|ir)|build\s+(?:the|a\s+full|end[- ]to[- ]end)|auditoria\s+completa|full\s+(?:audit|refactor|rewrite|migration)|reescrev(?:a|er)\s+(?:o\s+)?(?:m[oó]dulo|sistema|backend|frontend|servi[cç]o)|integra[cç][aã]o\s+completa|end[- ]to[- ]end)\b/i;

/** Multi-subsystem / multi-layer scope cues (backend + frontend + tests + mobile, etc.). */
const MULTI_SCOPE_RE =
  /\b(backend|frontend|api|database|banco|migrations?|migra[cç][oõ]es|tests?|testes|ios|android|mobile|web|sdk|m[oó]dulos|modules|servi[cç]os|services|endpoints|repos?|camadas|layers|componentes|components)\b/gi;

/**
 * Returns true ONLY when the user prompt explicitly opts into ultracode / a multi-agent Workflow
 * (and is not negating or questioning why one ran).
 */
export function promptExplicitlyRequestsWorkflow(prompt: string): boolean {
  const text = (prompt || '').trim();
  if (!text) return false;
  if (NEGATED_WORKFLOW_RE.test(text)) return false;
  return EXPLICIT_WORKFLOW_OPT_IN_RE.test(text);
}

/**
 * Hybrid prompt eligibility classifier:
 *  - 'opt_in': user explicitly asked for ultracode / a multi-agent Workflow.
 *  - 'blocked_simple': Q&A, guide/how-to, doc/plan-only edit, short ack, or explicit negation.
 *  - 'eligible_complex': plan approval or genuinely large multi-module coding/architecture ask.
 */
export function classifyWorkflowEligibility(prompt: string): WorkflowEligibility {
  const text = (prompt || '').trim();
  if (!text) return 'blocked_simple';
  if (NEGATED_WORKFLOW_RE.test(text)) return 'negated';
  if (EXPLICIT_WORKFLOW_OPT_IN_RE.test(text)) return 'opt_in';
  if (PLAN_APPROVAL_RE.test(text)) return 'eligible_complex';

  const hasComplexVerb = COMPLEX_WORK_VERB_RE.test(text);
  const scopeMatches = new Set((text.match(MULTI_SCOPE_RE) || []).map((s) => s.toLowerCase()));

  // Pure Q&A / guide / how-to (e.g. "passo a passo de como migrar a conta para business na Apple")
  if (GUIDE_OR_QA_RE.test(text) && !hasComplexVerb) {
    return 'blocked_simple';
  }

  // Doc / markdown / plan-only edits (e.g. "atualize o plano docs/plan.md")
  if (DOC_ONLY_PROMPT_RE.test(text) && scopeMatches.size < 2 && !hasComplexVerb) {
    return 'blocked_simple';
  }

  // Complex multi-subsystem coding / architecture ask -> eligible for lean automatic Workflow
  if (hasComplexVerb && (scopeMatches.size >= 2 || text.length >= 120)) {
    return 'eligible_complex';
  }

  // Detailed multi-subsystem engineering prompt (>= 3 distinct technical layers, not a question)
  if (scopeMatches.size >= 3 && text.length >= 100 && !text.endsWith('?')) {
    return 'eligible_complex';
  }

  // Default for short acks ("Ok, já criei dentro do servidor."), small fixes, and routine asks
  return 'blocked_simple';
}

/**
 * Produce a same-length code skeleton where comments and string/template literal contents
 * are replaced with spaces (preserving string quotes/backticks and `${...}` expressions).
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

    if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') {
        out.push(' ');
        i++;
      }
      continue;
    }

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

const CODE_FILE_EXT_RE =
  /\b[\w./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|php|py|swift|kt|kts|java|go|rs|vue|svelte|sql|css|scss|html|rb|cs|cpp|c|h|yml|yaml|json|toml|gradle)\b/i;
const DOC_FILE_EXT_RE = /\b[\w./-]+\.(?:md|mdx|txt|rst)\b/i;
const SCRIPT_DOC_OR_GUIDE_META_RE =
  /\b(?:plan[-_ ]?update|doc[-_ ]?update|migration[-_ ]?guide|how[-_ ]?to[-_ ]?guide|step[-_ ]?by[-_ ]?step|passo\s+a\s+passo|edit\s+only\s+[\w./-]+\.md)\b/i;

export interface WorkflowScriptInspection {
  agentCount: number;
  agentCallsMissingModel: number;
  phaseCount: number;
  isDocOrGuideOnly: boolean;
}

/**
 * Inspect a Claude Code Workflow JS/TS script for:
 *  - total `agent(...)` invocations and how many omit an explicit `model` option
 *  - total workflow phases (`phase(...)` / `ui.phase(...)`)
 *  - whether the script is just a doc/markdown/plan update or prose guide (not real code work)
 */
export function inspectWorkflowScript(script: string): WorkflowScriptInspection {
  if (!script || !script.trim()) {
    return { agentCount: 0, agentCallsMissingModel: 0, phaseCount: 0, isDocOrGuideOnly: false };
  }

  const code = stripCommentsAndStrings(script);

  let phaseCount = 0;
  const phaseRe = /(?:\bui\s*\.\s*|\b)phase\s*\(/g;
  let pm: RegExpExecArray | null;
  while ((pm = phaseRe.exec(code)) !== null) {
    const before = code.slice(Math.max(0, pm.index - 16), pm.index);
    if (/\bfunction\s+$/.test(before)) continue;
    phaseCount++;
  }

  let agentCount = 0;
  let agentCallsMissingModel = 0;
  const agentRe = /\bagent\s*\(/g;
  let am: RegExpExecArray | null;
  while ((am = agentRe.exec(code)) !== null) {
    const prevIdx = am.index - 1;
    let back = prevIdx;
    while (back >= 0 && /\s/.test(code[back])) back--;
    if (back >= 0 && code[back] === '.') continue;
    const before = code.slice(Math.max(0, am.index - 16), am.index);
    if (/\bfunction\s+$/.test(before)) continue;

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

    const hasExplicitModel =
      /\bmodel\s*:/.test(callArgs) || /[{,]\s*model\s*[,}]/.test(callArgs);
    if (!hasExplicitModel) {
      agentCallsMissingModel++;
    }
  }

  // Flag scripts that only edit markdown/plans or write prose guides with zero source code paths
  const mentionsCodeFile = CODE_FILE_EXT_RE.test(script);
  const mentionsDocFile = DOC_FILE_EXT_RE.test(script);
  const hasDocOrGuideMeta = SCRIPT_DOC_OR_GUIDE_META_RE.test(script);
  const isDocOrGuideOnly = !mentionsCodeFile && (hasDocOrGuideMeta || mentionsDocFile);

  return { agentCount, agentCallsMissingModel, phaseCount, isDocOrGuideOnly };
}

/**
 * Detect whether the user explicitly activated ultracode via `.claude/settings.local.json`
 * (`ultracode: true`) or `/effort ultracode` in the current session transcript, or recently
 * exited Plan Mode (`ExitPlanMode`) to execute an approved plan.
 */
export function detectSessionOverrides(
  projectDir: string,
  transcriptPath?: string
): { localUltracodeEnabled: boolean; recentlyExitedPlanMode: boolean } {
  let localUltracodeEnabled = false;
  let recentlyExitedPlanMode = false;

  // 1. Per-repo user override in `.claude/settings.local.json`
  try {
    const localPath = join(projectDir, '.claude', 'settings.local.json');
    if (existsSync(localPath)) {
      const parsed = JSON.parse(readFileSync(localPath, 'utf8'));
      if (parsed?.ultracode === true) {
        localUltracodeEnabled = true;
      }
    }
  } catch {}

  // 2. Check the tail (last 64 KB) of the active transcript for `/effort ultracode` or `ExitPlanMode`
  if (transcriptPath && existsSync(transcriptPath)) {
    try {
      const size = statSync(transcriptPath).size;
      const readLen = Math.min(size, 65536);
      const buf = Buffer.alloc(readLen);
      const fd = openSync(transcriptPath, 'r');
      try {
        readSync(fd, buf, 0, readLen, Math.max(0, size - readLen));
      } finally {
        closeSync(fd);
      }
      const tail = buf.toString('utf8');

      // Check most recent ultracode toggle if present
      const lastOn = Math.max(
        tail.lastIndexOf('/effort ultracode'),
        tail.lastIndexOf('ultracode is on')
      );
      const lastOff = tail.lastIndexOf('ultracode is off');
      if (lastOn >= 0 && lastOn > lastOff) {
        localUltracodeEnabled = true;
      }

      // Check if Plan Mode was exited on THIS turn (after the most recent real human prompt)
      const lines = tail.split('\n');
      let lastRealUserIdx = -1;
      let lastExitPlanIdx = -1;
      for (let idx = 0; idx < lines.length; idx++) {
        const line = lines[idx];
        if (!line) continue;
        if (line.includes('"type":"user"') && !line.includes('"tool_result"')) {
          lastRealUserIdx = idx;
        }
        if (line.includes('"ExitPlanMode"') || line.includes('"name":"ExitPlanMode"')) {
          lastExitPlanIdx = idx;
        }
      }
      if (lastExitPlanIdx >= 0 && lastExitPlanIdx >= lastRealUserIdx) {
        recentlyExitedPlanMode = true;
      }
    } catch {}
  }

  return { localUltracodeEnabled, recentlyExitedPlanMode };
}

export interface WorkflowEvaluationInput {
  script: string;
  session: SessionRecord | null;
  maxPhases?: number;
  maxPerTurn?: number;
  localUltracodeEnabled?: boolean;
  recentlyExitedPlanMode?: boolean;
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

  // Derive effective prompt eligibility (backward compatible with v1.0.0 boolean flag)
  const mode: WorkflowEligibility | undefined =
    input.session?.lastPromptWorkflowMode ??
    (input.session?.lastPromptAllowsWorkflow === true
      ? 'opt_in'
      : input.session
        ? 'blocked_simple'
        : undefined);

  const userOptedIn = mode === 'opt_in';
  const sessionOverride = Boolean(input.localUltracodeEnabled || input.recentlyExitedPlanMode);

  // Rule 0: Explicit user negation ("sem ultracode", "não rode workflow") ALWAYS blocks
  if (mode === 'negated') {
    return {
      allow: false,
      inspection,
      reason:
        `[SVS workflow-guard] Blocked Workflow because the user explicitly asked NOT to use ultracode/Workflow on this turn. ` +
        `Answer or edit directly inline.`,
    };
  }

  // Rule 1a: Block doc/markdown/guide-only Workflows unless the user explicitly asked for ultracode/Workflow
  if (!userOptedIn && inspection.isDocOrGuideOnly) {
    return {
      allow: false,
      inspection,
      reason:
        `[SVS workflow-guard] Blocked Workflow for a doc/markdown/guide-only task. ` +
        `Answer questions and write guides directly (0 subagents, 0 Workflow), or edit markdown/plan files directly with Read/Edit.`,
    };
  }

  // Rule 1b: Hybrid gate — block Workflows on simple/Q&A/ack prompts unless user opted in or enabled ultracode/plan execution
  if (input.session && mode === 'blocked_simple' && !sessionOverride) {
    return {
      allow: false,
      inspection,
      reason:
        `[SVS workflow-guard] Blocked Workflow on a simple/Q&A/routine turn. ` +
        `Answer directly or use Read/Edit/Bash (and at most 1 targeted claude-sonnet-5-5 Agent if needed). ` +
        `Automatic Workflows are reserved for large multi-module coding tasks, post-plan execution, explicit user opt-in, or /effort ultracode.`,
    };
  }

  // Rule 2: Cap Workflows per turn to stop silent back-to-back chaining (ALWAYS enforced)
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

  // Rule 3: Every `agent()` call must explicitly specify `model:` (ALWAYS enforced — no silent Opus swarm)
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

  // Rule 4: Cap workflow phases to stop Write → Adversarial Verify → Fix → Re-verify token sinks (ALWAYS enforced)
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
  const transcriptPath: string | undefined =
    input.transcript_path || input.transcriptPath || session?.transcriptPath;

  const overrides = detectSessionOverrides(projectDir, transcriptPath);

  const verdict = evaluateWorkflowCall({
    script,
    session,
    maxPhases: parsePositiveInt(process.env['SVS_WORKFLOW_MAX_PHASES'], DEFAULT_MAX_PHASES),
    maxPerTurn: parsePositiveInt(process.env['SVS_WORKFLOW_MAX_PER_TURN'], DEFAULT_MAX_PER_TURN),
    localUltracodeEnabled: overrides.localUltracodeEnabled,
    recentlyExitedPlanMode: overrides.recentlyExitedPlanMode,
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
