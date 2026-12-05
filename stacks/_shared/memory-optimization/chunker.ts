import { createHash } from 'crypto';

export interface MemoryChunk {
  id: string;
  text: string;
  sourceFile: string;
  startLine?: number;
  endLine?: number;
}

function chunkId(sourceFile: string, startLine: number, text: string): string {
  return createHash('sha256')
    .update(`${sourceFile}\0${startLine}\0${text}`)
    .digest('hex')
    .slice(0, 16);
}

/**
 * Deterministic Markdown-aware chunker.
 *
 * A heading starts a new semantic unit. Long sections are split at paragraph
 * boundaries so every source line remains attributable without requiring an
 * external model.
 */
export function chunkMemory(
  content: string,
  sourceFile: string,
  maxChars = 4_000,
): MemoryChunk[] {
  const lines = content.split('\n');
  const chunks: MemoryChunk[] = [];
  let currentChunk: string[] = [];
  let startLine = 1;

  const flush = (endLine: number) => {
    const text = currentChunk.join('\n').trim();
    if (text) {
      chunks.push({
        id: chunkId(sourceFile, startLine, text),
        text,
        sourceFile,
        startLine,
        endLine,
      });
    }
    currentChunk = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const startsSection = /^#{1,3}\s+\S/.test(line);
    if (startsSection && currentChunk.some((part) => part.trim())) {
      flush(i);
      startLine = i + 1;
    }

    currentChunk.push(line);
    const nextLine = lines[i + 1] ?? '';
    const paragraphBoundary = line.trim() === '' && nextLine.trim() !== '';
    if (currentChunk.join('\n').length >= maxChars && paragraphBoundary) {
      flush(i + 1);
      startLine = i + 2;
    }
  }

  flush(lines.length);

  return chunks;
}