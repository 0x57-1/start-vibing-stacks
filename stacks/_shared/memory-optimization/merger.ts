import { MemoryChunk } from './chunker.js';

export interface MergeSuggestion {
  sourceChunks: string[];
  mergedText: string;
  reason: string;
}

function normalizedParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

function tokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .split(/\s+/)
      .filter((token) => token.length >= 4),
  );
}

function jaccard(left: string, right: string): number {
  const a = tokenSet(left);
  const b = tokenSet(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

function mergeText(left: string, right: string): string {
  const paragraphs = [...normalizedParagraphs(left), ...normalizedParagraphs(right)];
  const unique: string[] = [];
  for (const paragraph of paragraphs) {
    if (!unique.some((existing) => jaccard(existing, paragraph) >= 0.9)) {
      unique.push(paragraph);
    }
  }
  return unique.join('\n\n');
}

/** Find deterministic high-overlap merge candidates without an external model. */
export function suggestMerges(
  chunks: MemoryChunk[],
  threshold = 0.72,
): MergeSuggestion[] {
  const suggestions: MergeSuggestion[] = [];
  const consumed = new Set<string>();
  const ordered = [...chunks].sort((a, b) => a.id.localeCompare(b.id));

  for (let i = 0; i < ordered.length; i++) {
    const left = ordered[i];
    if (!left || consumed.has(left.id)) continue;
    for (let j = i + 1; j < ordered.length; j++) {
      const right = ordered[j];
      if (!right || consumed.has(right.id)) continue;
      if (left.sourceFile !== right.sourceFile) continue;
      const overlap = jaccard(left.text, right.text);
      if (overlap < threshold) continue;
      suggestions.push({
        sourceChunks: [left.id, right.id],
        mergedText: mergeText(left.text, right.text),
        reason: `Token overlap ${(overlap * 100).toFixed(0)}% (threshold ${(threshold * 100).toFixed(0)}%).`,
      });
      consumed.add(right.id);
      break;
    }
  }

  return suggestions;
}