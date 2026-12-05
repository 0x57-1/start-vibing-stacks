export interface EvolutionCandidate {
  id: string;
  text: string;
  fitness: number;
}

export interface EvolutionConfig {
  populationSize?: number;
  elitismRate?: number;
}

function fingerprint(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Deterministic local evolutionary selection.
 *
 * This intentionally performs no stochastic mutation and no remote model call:
 * it keeps the fittest unique candidates and preserves stable ordering.
 */
export function runGEPA<T extends EvolutionCandidate>(
  candidates: T[],
  config: EvolutionConfig = {},
): T[] {
  const populationSize = Math.max(1, config.populationSize ?? candidates.length);
  const elitismRate = Math.max(0, Math.min(1, config.elitismRate ?? 0.2));
  const eliteCount = Math.max(1, Math.ceil(populationSize * elitismRate));
  const seen = new Set<string>();
  const ranked = [...candidates].sort(
    (a, b) => b.fitness - a.fitness || a.id.localeCompare(b.id),
  );
  const selected: T[] = [];

  for (const candidate of ranked) {
    const key = fingerprint(candidate.text);
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push(candidate);
    if (selected.length >= Math.max(eliteCount, populationSize)) break;
  }

  return selected.sort((a, b) => a.id.localeCompare(b.id));
}