/**
 * Export lean, Kimi-native agent protocols to `.kimi-code/agents/*.md`.
 *
 * Previously Kimi pointed `extra_agent_dirs` straight at `.claude/agents/`,
 * which carry 10–23 KB Claude-only Task manuals, `model: claude-opus-5-5`,
 * `skills:`, and `mcp__*` tool names. Kimi executes agents inline (no subagent
 * spawn), so lean native protocols cut ~60% of finalize/audit tokens while
 * preserving exact SVS gates and stack forks (PHP/Node/Python/RN/macOS).
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const NATIVE_AGENTS_DIR = join(PACKAGE_ROOT, 'stacks', '_shared', 'targets', 'grok-native-agents');

export const KIMI_AGENTS_VERSION = '1.1.0';
export const KIMI_AGENTS_REL = '.kimi-code/agents';
const MANIFEST_REL = '.kimi-code/agents/.svs-managed.json';

export interface KimiAgentsResult {
  written: number;
  version: string;
  skippedReason?: string;
}

function adaptGrokProtocolForKimi(raw: string): string {
  // Rewrite YAML frontmatter: keep name, version, description; drop Grok-only fields.
  const fmMatch = raw.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/);
  if (!fmMatch) return raw;

  const fmLines = fmMatch[1]!.split('\n');
  const keptFm: string[] = [];
  let skippingBlock = false;

  for (const line of fmLines) {
    if (/^\s*(prompt_mode|model|permission_mode|agents_md|tools|disallowedTools):/i.test(line)) {
      skippingBlock = /^\s*(tools|disallowedTools):\s*$/i.test(line);
      continue;
    }
    if (skippingBlock) {
      if (/^\s+-/.test(line)) continue;
      skippingBlock = false;
    }
    keptFm.push(line.replace(/Grok Build tools only\.?/gi, 'Kimi inline execution.'));
  }

  let body = fmMatch[2]!
    .replace(/\(Grok\)/g, '(Kimi)')
    .replace(/Effort from `\.grok\/roles\/[^`]+` \(`low`\)\.\s*/g, '')
    .replace(/\.grok\/skills\//g, '.kimi-code/skills/')
    .replace(/\.grok\/agents\//g, '.kimi-code/agents/')
    .replace(/spawn_subagent/g, 'inline execution')
    .replace(/Grok Build tools only/gi, 'Kimi native tools')
    .trim();

  return `---\n${keptFm.join('\n')}\n---\n\n${body}\n`;
}

export function kimiAgentsNeedsUpdate(projectDir: string): boolean {
  const manifestPath = join(projectDir, MANIFEST_REL);
  if (!existsSync(manifestPath)) return true;
  try {
    const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as { version?: string; agents?: string[] };
    if (m.version !== KIMI_AGENTS_VERSION) return true;
    const dir = join(projectDir, KIMI_AGENTS_REL);
    for (const a of m.agents || []) {
      if (!existsSync(join(dir, a))) return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function exportKimiAgents(
  projectDir: string,
  opts: { force?: boolean } = {}
): KimiAgentsResult {
  if (!opts.force && !kimiAgentsNeedsUpdate(projectDir)) {
    return { written: 0, version: KIMI_AGENTS_VERSION, skippedReason: 'Kimi agents current' };
  }
  if (!existsSync(NATIVE_AGENTS_DIR)) {
    return { written: 0, version: KIMI_AGENTS_VERSION, skippedReason: 'No native agent templates' };
  }

  const outDir = join(projectDir, KIMI_AGENTS_REL);
  mkdirSync(outDir, { recursive: true });

  const files = readdirSync(NATIVE_AGENTS_DIR).filter((f) => f.endsWith('.md')).sort();
  let written = 0;

  for (const file of files) {
    const raw = readFileSync(join(NATIVE_AGENTS_DIR, file), 'utf8');
    const adapted = adaptGrokProtocolForKimi(raw);
    writeFileSync(join(outDir, file), adapted);
    written += 1;
  }

  writeFileSync(
    join(projectDir, MANIFEST_REL),
    JSON.stringify({ version: KIMI_AGENTS_VERSION, agents: files }, null, 2) + '\n'
  );

  return { written, version: KIMI_AGENTS_VERSION };
}
