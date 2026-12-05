export interface ChunkEvaluation {
  chunkId: string;
  text: string;
  scores: {
    relevance: number;
    specificity: number;
    actionability: number;
    uniqueness: number;
    freshness: number;
  };
  finalScore: number;
  recommendation: 'keep' | 'merge' | 'archive' | 'rewrite';
  reason: string;
}

export interface JudgeConfig {
  criteria: Record<string, number>;
  thresholds: {
    minScore: number;
    mergeThreshold: number;
    archiveThreshold: number;
  };
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[`*_()[\]{}:;,.!?/\\|<>"'=+-]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 4),
  );
}

function similarity(left: string, right: string): number {
  const a = tokens(left);
  const b = tokens(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

function ratioMatches(text: string, pattern: RegExp, target: number): number {
  const count = text.match(pattern)?.length ?? 0;
  return clamp(count / target);
}

export async function evaluateChunk(
  chunk: { id: string; text: string },
  config: JudgeConfig,
  context: string
): Promise<ChunkEvaluation> {
  const text = chunk.text;
  const duplicateSimilarity = similarity(text, context);
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const currentYear = new Date().getUTCFullYear();
  const years = [...text.matchAll(/\b(20\d{2})\b/g)]
    .map((match) => Number(match[1]))
    .filter(Number.isFinite);
  const newestYear = years.length > 0 ? Math.max(...years) : currentYear;

  const scores = {
    relevance: clamp(
      (wordCount >= 20 ? 0.45 : wordCount / 45) +
        ratioMatches(text, /\b(?:must|never|always|required|forbidden|use|run|verify|when)\b/gi, 5) * 0.35 +
        (/#\s+\S/.test(text) ? 0.2 : 0),
    ),
    specificity: clamp(
      0.2 +
        ratioMatches(text, /`[^`\n]+`/g, 4) * 0.35 +
        ratioMatches(text, /\b(?:[\w.-]+\/)+[\w.-]+\b/g, 3) * 0.25 +
        ratioMatches(text, /\b\d+(?:\.\d+){1,2}\b/g, 2) * 0.2,
    ),
    actionability: clamp(
      0.15 +
        ratioMatches(text, /^\s*(?:[-*]|\d+\.)\s+/gm, 5) * 0.35 +
        ratioMatches(text, /\b(?:run|use|check|verify|create|write|remove|avoid|do not|never|must)\b/gi, 6) * 0.5,
    ),
    uniqueness: clamp(1 - duplicateSimilarity),
    freshness: clamp(1 - Math.max(0, currentYear - newestYear) * 0.2),
  };

  const finalScore = Object.entries(scores).reduce((acc, [key, value]) => {
    return acc + value * (config.criteria[key as keyof typeof config.criteria] || 0);
  }, 0);

  let recommendation: ChunkEvaluation['recommendation'] = 'keep';
  if (finalScore < config.thresholds.archiveThreshold) recommendation = 'archive';
  else if (finalScore < config.thresholds.minScore) recommendation = 'rewrite';
  else if (duplicateSimilarity >= config.thresholds.mergeThreshold) recommendation = 'merge';

  return {
    chunkId: chunk.id,
    text: chunk.text,
    scores,
    finalScore: Math.round(finalScore * 100) / 100,
    recommendation,
    reason:
      `Score ${finalScore.toFixed(2)}; similarity ${duplicateSimilarity.toFixed(2)}; ` +
      `${wordCount} words — ${recommendation}.`,
  };
}