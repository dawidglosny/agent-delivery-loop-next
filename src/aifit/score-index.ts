// The JQL copy of a score (QA M3). Pure: no Forge imports.
// The nextAiFitScore, nextAiFitBand, nextAiFitGaps and nextAiFitProjected aliases read `index.*`,
// not the result's own fields. An empty work item (no description, no acceptance criteria) has no
// `index`, so JQL and board averages never count the points it gets for what it does not say.
import type { Band, ScoreResult, StoredResult } from './engine/types';

export type ScoreIndex = { score: number; band: Band; gapCount: number; projectedScore: number };

type Indexable = Pick<ScoreResult, 'score' | 'band' | 'gapCount' | 'projectedScore'> & { isEmpty?: boolean };

/** What JQL should find for this result; undefined for an empty work item. */
export const scoreIndex = (r: Indexable): ScoreIndex | undefined =>
  r.isEmpty ? undefined : { score: r.score, band: r.band, gapCount: r.gapCount, projectedScore: r.projectedScore };

/** The result with its JQL copy set (or removed, for an empty work item). */
export function withIndex<T extends Indexable & { index?: ScoreIndex }>(r: T): T & { index?: ScoreIndex } {
  const { index: _old, ...rest } = r;
  const index = scoreIndex(r);
  return (index ? { ...rest, index } : rest) as T & { index?: ScoreIndex };
}

/**
 * Whether the stored JQL copy matches the result. False for results saved before the copy existed:
 * those are rewritten once (same score), and the board marks them outdated until then.
 */
export const indexCurrent = (r: Indexable & { index?: unknown }): boolean =>
  JSON.stringify(r.index ?? null) === JSON.stringify(scoreIndex(r) ?? null);

/** A stored result as the board and Rovo should count it: null score for an empty work item. */
export const countedScore = (r: Pick<StoredResult, 'score' | 'isEmpty'> | null | undefined): number | null =>
  !r || r.isEmpty ? null : r.score;
