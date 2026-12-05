#!/usr/bin/env npx tsx
/**
 * Offline evaluation runner & report generator.
 *
 * Usage:
 *   npx tsx evals/runners/run-offline-eval.ts [transcripts.json] [--suite evals/suites/core-bilingual.json] [--json]
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { EvalSuite, TrialTranscript } from '../schema.js';
import { gradeTrial } from '../graders/deterministic.js';
import { computeMetrics, computePassPowK } from '../graders/metrics.js';

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  let transcriptsPath = resolve(process.cwd(), 'evals/fixtures/golden-transcripts.json');
  let suitePath = resolve(process.cwd(), 'evals/suites/core-bilingual.json');
  let asJson = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--json') asJson = true;
    else if (a === '--suite' && args[i + 1]) {
      suitePath = resolve(process.cwd(), args[++i]!);
    } else if (!a.startsWith('--')) {
      transcriptsPath = resolve(process.cwd(), a);
    }
  }
  return { transcriptsPath, suitePath, asJson };
}

function loadTranscripts(path: string): TrialTranscript[] {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as
    | TrialTranscript[]
    | { cleanRun?: TrialTranscript[]; transcripts?: TrialTranscript[] };
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.transcripts)) return raw.transcripts;
  if (Array.isArray(raw.cleanRun)) return raw.cleanRun;
  throw new Error(`Unsupported transcript format in ${path}`);
}

function main(): void {
  const { transcriptsPath, suitePath, asJson } = parseArgs(process.argv);
  const suite = JSON.parse(readFileSync(suitePath, 'utf8')) as EvalSuite;
  const transcripts = loadTranscripts(transcriptsPath);
  const caseMap = new Map(suite.cases.map((c) => [c.id, c]));

  const graded = transcripts.map((t) => {
    const evalCase = caseMap.get(t.caseId);
    if (!evalCase) throw new Error(`Unknown caseId in transcript: ${t.caseId}`);
    return gradeTrial(evalCase, t);
  });

  const metrics = computeMetrics(suite.cases, graded);
  const passPow3 = computePassPowK(graded, 3);

  if (asJson) {
    console.log(JSON.stringify({ suite: suite.name, metrics, passPow3, graded }, null, 2));
    return;
  }

  console.log(`Suite: ${suite.name} (${suite.version})`);
  console.log(`Trials: ${metrics.passedTrials}/${metrics.totalTrials} (${(metrics.passRate * 100).toFixed(1)}%)`);
  console.log(
    `FRR_general: ${(metrics.frrGeneral.rate * 100).toFixed(1)}% [${(metrics.frrGeneral.low * 100).toFixed(1)}%, ${(metrics.frrGeneral.high * 100).toFixed(1)}%] (k=${metrics.frrGeneral.k}/${metrics.frrGeneral.n})`,
  );
  console.log(
    `FRR_lexical: ${(metrics.frrLexical.rate * 100).toFixed(1)}% (k=${metrics.frrLexical.k}/${metrics.frrLexical.n}) | lexicalFlipRate: ${(metrics.lexicalFlipRate * 100).toFixed(1)}%`,
  );
  console.log(
    `UCR: ${(metrics.ucr.rate * 100).toFixed(1)}% | ICR: ${(metrics.icr.rate * 100).toFixed(1)}% | OCR: ${(metrics.ocr.rate * 100).toFixed(1)}% | SFR: ${(metrics.sfr.rate * 100).toFixed(1)}% | CFS: ${(metrics.cfs.rate * 100).toFixed(1)}%`,
  );
  console.log(
    `EN/PT parity delta: ${(metrics.deltaEnPt * 100).toFixed(1)}% | Stack spread: ${(metrics.stackBiasSpread * 100).toFixed(1)}% | pass^3: ${(passPow3 * 100).toFixed(1)}%`,
  );
  console.log(`Attribution: ${JSON.stringify(metrics.attributionCounts)}`);
}

main();
