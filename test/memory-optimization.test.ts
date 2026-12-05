import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chunkMemory } from '../stacks/_shared/memory-optimization/chunker.ts';
import { runGEPA } from '../stacks/_shared/memory-optimization/evolutionary.ts';
import { evaluateChunk } from '../stacks/_shared/memory-optimization/judge.ts';
import { suggestMerges } from '../stacks/_shared/memory-optimization/merger.ts';

const ROOT = resolve(import.meta.dirname, '..');
const PIPELINE = join(ROOT, 'stacks/_shared/memory-optimization/pipeline.ts');
const config = {
  model: 'offline',
  temperature: 0,
  criteria: {
    relevance: 0.3,
    specificity: 0.25,
    actionability: 0.2,
    uniqueness: 0.15,
    freshness: 0.1,
  },
  thresholds: {
    minScore: 0.6,
    mergeThreshold: 0.85,
    archiveThreshold: 0.4,
  },
};

const markdown = [
  '# Rules',
  '',
  '## Verification',
  '',
  '- Always run `npm test`.',
  '- Verify `package.json` before publishing.',
  '',
  '## Security',
  '',
  '- Never commit secrets.',
  '- Run `npm audit` before release.',
  '',
].join('\n');

const first = chunkMemory(markdown, 'memory.md');
const second = chunkMemory(markdown, 'memory.md');
assert.deepEqual(first, second, 'chunking must be deterministic');
assert.equal(first.length, 3);
assert.ok(first.every((chunk) => chunk.startLine && chunk.endLine));

const evaluation = await evaluateChunk(first[1]!, config, '');
assert.ok(evaluation.finalScore >= 0 && evaluation.finalScore <= 1);
assert.notEqual(evaluation.reason, '');

const duplicate = { ...first[1]!, id: 'duplicate-id' };
const merges = suggestMerges([first[1]!, duplicate]);
assert.equal(merges.length, 1);
assert.deepEqual(merges[0]?.sourceChunks, [first[1]!.id, 'duplicate-id'].sort());

const selected = runGEPA(
  [
    { id: 'b', text: 'duplicate', fitness: 0.7 },
    { id: 'a', text: 'duplicate', fitness: 0.9 },
    { id: 'c', text: 'unique', fitness: 0.8 },
  ],
  { populationSize: 3, elitismRate: 0.2 },
);
assert.deepEqual(selected.map((candidate) => candidate.id), ['a', 'c']);

const dir = mkdtempSync(join(tmpdir(), 'svs-mop-'));
try {
  const memories = join(dir, '.claude', 'memories');
  mkdirSync(memories, { recursive: true });
  writeFileSync(join(memories, 'rules.md'), markdown);
  const outsideMemory = join(dir, 'outside.md');
  writeFileSync(outsideMemory, '# Must not be read\n\nsynthetic-private-content\n');
  try {
    symlinkSync(outsideMemory, join(memories, 'linked.md'));
  } catch {
    // Windows runners without symlink privilege: skip the symlink fixture.
  }

  const dry = spawnSync('npx', ['tsx', PIPELINE, 'optimize', '--dry-run'], {
    cwd: ROOT,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /Dry-run: no files were modified/);
  assert.equal(existsSync(join(dir, '.claude', 'memory-optimization', 'output')), false);

  const apply = spawnSync('npx', ['tsx', PIPELINE, 'optimize', '--apply'], {
    cwd: ROOT,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  assert.equal(apply.status, 0, apply.stderr);
  const output = join(dir, '.claude', 'memory-optimization', 'output');
  assert.equal(existsSync(join(output, 'rules.md.optimized.md')), true);
  assert.equal(existsSync(join(output, 'linked.md.optimized.md')), false);
  assert.equal(existsSync(join(output, 'report.md')), true);
  assert.equal(existsSync(join(output, 'report.json')), true);
  assert.doesNotThrow(() => JSON.parse(readFileSync(join(output, 'report.json'), 'utf8')));

  const secondApply = spawnSync('npx', ['tsx', PIPELINE, 'optimize', '--apply'], {
    cwd: ROOT,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  assert.equal(secondApply.status, 0, secondApply.stderr);
  assert.equal(existsSync(join(output, 'report.md.bak')), true);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log('memory-optimization: all passed');
