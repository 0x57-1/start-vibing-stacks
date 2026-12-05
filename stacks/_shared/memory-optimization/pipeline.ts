#!/usr/bin/env node
/**
 * Memory Optimization Pipeline (MOP)
 *
 * Usage:
 *   npx tsx .claude/memory-optimization/pipeline.ts optimize --dry-run
 *   npx tsx .claude/memory-optimization/pipeline.ts optimize --apply
 */

import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'fs';
import { dirname, join, relative } from 'path';
import { fileURLToPath } from 'url';
import { chunkMemory, type MemoryChunk } from './chunker.js';
import { runGEPA } from './evolutionary.js';
import { evaluateChunk, type JudgeConfig } from './judge.js';
import { suggestMerges, type MergeSuggestion } from './merger.js';

const PROJECT_DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const MEMORIES_DIR = join(PROJECT_DIR, '.claude', 'memories');
const MOP_DIR = join(PROJECT_DIR, '.claude', 'memory-optimization');
const CONFIG_PATH = join(MOP_DIR, 'config.json');
const OUTPUT_DIR = join(MOP_DIR, 'output');
const BUNDLED_DIR = dirname(fileURLToPath(import.meta.url));

interface PipelineOptions {
  dryRun: boolean;
  apply: boolean;
  gepa: boolean;
}

interface PipelineConfig extends JudgeConfig {
  evolutionary?: {
    populationSize?: number;
    elitismRate?: number;
  };
  limits?: {
    maxChunksPerMemory?: number;
    maxMemoryFileBytes?: number;
    maxReportLength?: number;
  };
}

interface EvaluatedChunk {
  chunk: MemoryChunk;
  evaluation: Awaited<ReturnType<typeof evaluateChunk>>;
}

function loadConfig(): PipelineConfig {
  if (existsSync(CONFIG_PATH)) {
    return JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  }
  return JSON.parse(readFileSync(join(BUNDLED_DIR, 'config.default.json'), 'utf8'));
}

function listMemoryFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name.endsWith('.optimized.md')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'archive') files.push(...listMemoryFiles(path));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(path);
    }
  }
  return files.sort();
}

function atomicWrite(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) {
    if (lstatSync(path).isSymbolicLink()) {
      throw new Error(`Refusing to overwrite symbolic link: ${path}`);
    }
    copyFileSync(path, `${path}.bak`);
  }
  const temp = `${path}.${process.pid}.${crypto.randomUUID()}.tmp`;
  writeFileSync(temp, content, { flag: 'wx', mode: 0o600 });
  renameSync(temp, path);
}

function outputName(sourceFile: string): string {
  return `${relative(MEMORIES_DIR, sourceFile).replaceAll('\\', '/').replaceAll('/', '__')}.optimized.md`;
}

function optimizedText(
  chunks: MemoryChunk[],
  evaluated: Map<string, EvaluatedChunk>,
  merges: MergeSuggestion[],
): string {
  const mergedByFirst = new Map(merges.map((merge) => [merge.sourceChunks[0], merge]));
  const consumed = new Set(merges.flatMap((merge) => merge.sourceChunks.slice(1)));
  const body: string[] = [];

  for (const chunk of chunks) {
    if (consumed.has(chunk.id)) continue;
    const evaluation = evaluated.get(chunk.id)?.evaluation;
    if (evaluation?.recommendation === 'archive') continue;
    body.push(mergedByFirst.get(chunk.id)?.mergedText ?? chunk.text);
  }

  return `${body.join('\n\n').trim()}\n`;
}

function markdownReport(
  mode: string,
  memoryCount: number,
  evaluated: EvaluatedChunk[],
  merges: MergeSuggestion[],
): string {
  const counts = {
    keep: evaluated.filter((item) => item.evaluation.recommendation === 'keep').length,
    merge: evaluated.filter((item) => item.evaluation.recommendation === 'merge').length,
    archive: evaluated.filter((item) => item.evaluation.recommendation === 'archive').length,
    rewrite: evaluated.filter((item) => item.evaluation.recommendation === 'rewrite').length,
  };
  const details = evaluated
    .map(
      ({ chunk, evaluation }) =>
        `- \`${relative(PROJECT_DIR, chunk.sourceFile)}:${chunk.startLine ?? 1}\` — ` +
        `**${evaluation.recommendation}** (${evaluation.finalScore.toFixed(2)}): ${evaluation.reason}`,
    )
    .join('\n');

  return [
    '# Memory Optimization Report',
    '',
    `- Mode: ${mode}`,
    `- Memories: ${memoryCount}`,
    `- Chunks: ${evaluated.length}`,
    `- Keep: ${counts.keep}`,
    `- Merge: ${counts.merge}`,
    `- Archive: ${counts.archive}`,
    `- Rewrite: ${counts.rewrite}`,
    `- Merge suggestions: ${merges.length}`,
    '',
    '## Findings',
    '',
    details || '- No memory chunks found.',
    '',
  ].join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (command !== 'optimize') {
    console.log('Usage: pipeline.ts optimize [--dry-run] [--apply] [--gepa]');
    process.exit(1);
  }

  const options: PipelineOptions = {
    dryRun: args.includes('--dry-run'),
    apply: args.includes('--apply'),
    gepa: args.includes('--gepa')
  };
  if (options.dryRun && options.apply) {
    throw new Error('Choose exactly one mutation mode: --dry-run or --apply');
  }

  const config = loadConfig();
  const files = listMemoryFiles(MEMORIES_DIR);
  const chunksByFile = new Map<string, MemoryChunk[]>();
  const allChunks: MemoryChunk[] = [];
  for (const file of files) {
    const maxBytes = config.limits?.maxMemoryFileBytes ?? 512_000;
    if (lstatSync(file).size > maxBytes) {
      throw new Error(`Memory file exceeds ${maxBytes} bytes: ${relative(PROJECT_DIR, file)}`);
    }
    const chunks = chunkMemory(readFileSync(file, 'utf8'), file).slice(
      0,
      config.limits?.maxChunksPerMemory ?? 200,
    );
    chunksByFile.set(file, chunks);
    allChunks.push(...chunks);
  }

  const evaluated: EvaluatedChunk[] = [];
  for (const chunk of allChunks) {
    const context = allChunks
      .filter((other) => other.id !== chunk.id)
      .slice(0, 50)
      .map((other) => other.text)
      .join('\n');
    evaluated.push({
      chunk,
      evaluation: await evaluateChunk(chunk, config, context),
    });
  }

  let selected = evaluated;
  if (options.gepa) {
    const selectedIds = new Set(
      runGEPA(
        evaluated.map(({ chunk, evaluation }) => ({
          id: chunk.id,
          text: chunk.text,
          fitness: evaluation.finalScore,
        })),
        config.evolutionary,
      ).map((candidate) => candidate.id),
    );
    selected = evaluated.filter(({ chunk }) => selectedIds.has(chunk.id));
  }

  const selectedChunks = selected.map(({ chunk }) => chunk);
  const merges = suggestMerges(selectedChunks);
  const evaluatedMap = new Map(selected.map((item) => [item.chunk.id, item]));
  const mode = options.dryRun ? 'DRY-RUN' : options.apply ? 'APPLY' : 'REPORT';
  const report = markdownReport(mode, files.length, selected, merges);

  if (options.apply) {
    for (const file of files) {
      const sourceChunks = (chunksByFile.get(file) ?? []).filter((chunk) =>
        evaluatedMap.has(chunk.id),
      );
      atomicWrite(
        join(OUTPUT_DIR, outputName(file)),
        optimizedText(sourceChunks, evaluatedMap, merges),
      );
    }
    atomicWrite(join(OUTPUT_DIR, 'report.md'), report);
    atomicWrite(
      join(OUTPUT_DIR, 'report.json'),
      `${JSON.stringify(
        {
          mode,
          memoryCount: files.length,
          chunkCount: selected.length,
          merges,
          findings: selected.map(({ chunk, evaluation }) => ({
            sourceFile: relative(PROJECT_DIR, chunk.sourceFile),
            startLine: chunk.startLine,
            ...evaluation,
            text: undefined,
          })),
        },
        null,
        2,
      )}\n`,
    );
  }

  console.log(report);
  if (options.dryRun) console.log('Dry-run: no files were modified.');
  if (options.apply) console.log(`Optimized artifacts written to ${OUTPUT_DIR}`);
}

main().catch(err => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Pipeline failed: ${message}`);
  process.exit(1);
});