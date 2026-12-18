// Readiness at the hand-off gates (finalize, brief). Pure, no Forge imports.
import type { StoredResult } from '../../aifit/engine/types';
import { laneGuard, type GuardReadiness, type GuardResult, type LaneRef } from './lanes';
import type { Option, Reviewer } from './types';

/** The shape of scoreForIssue's outcome that the gate needs (kept structural to stay Forge-free). */
export type ScoringOutcome = { status: 'scored'; result: StoredResult } | { status: 'notApplicable' } | { status: string; result?: StoredResult };

/**
 * The readiness a gate may trust: a fresh, non-empty AI-Fit result, or null.
 * Anything else (not applicable, empty, unreadable, or scoring threw) is null, so an
 * autonomous lane with AI review fails closed while supervised lanes still pass.
 */
export function gateReadinessFrom(o: { outcome: ScoringOutcome } | { error: unknown }): StoredResult | null {
  if (!('outcome' in o)) return null;
  const { outcome } = o;
  if (outcome.status !== 'scored' || !outcome.result || outcome.result.isEmpty) return null;
  return outcome.result;
}

export const SCORE_CHANGED = 'The AI-Fit score changed since the vote.';

/**
 * The guard at finalize, on the fresh result. When the stored result (what voters saw)
 * would have passed but a fresh result now blocks, the reason says the score changed.
 */
export function finalizeGuard(p: {
  option: Option;
  lane: Pick<LaneRef, 'mode'> | null;
  reviewer: Reviewer | null;
  /** What the voters saw (the stored result). */
  stored: GuardReadiness;
  /** The fresh result at the gate; null when it could not be computed. */
  fresh: GuardReadiness;
}): GuardResult {
  const base = { option: p.option, lane: p.lane, reviewer: p.reviewer };
  const now = laneGuard({ ...base, readiness: p.fresh });
  if (now.ok) return now;
  const before = laneGuard({ ...base, readiness: p.stored });
  // Only a real new score "changed"; a failed rescore keeps the plain no-score reason.
  return before.ok && p.fresh ? { ok: false, reason: `${now.reason} ${SCORE_CHANGED}` } : now;
}
