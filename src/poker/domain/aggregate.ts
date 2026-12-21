import { isAutonomous } from '../../aifit/engine/lanes';
import { laneGuard, type GuardReadiness, type LaneRef } from './lanes';
import { hasHumanEffort, type Binding, type ConsensusLabel, type ModelTier, type Option, type PokerSettings, type Result, type Reviewer, type Vote } from './types';

const OPTIONS: Option[] = ['human', 'agent', 'hybrid'];
const TIER_RANK: Record<ModelTier, number> = { small: 0, medium: 1, large: 2 };

/** Median; for an even count, the mean of the two middle values. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Smallest allowed value ≥ v, or the largest allowed value when v is above all of them. */
export function snapUp(v: number, allowed: number[]): number {
  const sorted = [...allowed].sort((a, b) => a - b);
  return sorted.find((a) => a >= v) ?? sorted[sorted.length - 1] ?? 0;
}

/** Most frequent value; ties go to the value ranked highest by `tieBreak`. */
function mode<T extends string>(values: T[], tieBreak: (a: T, b: T) => number): T | null {
  if (values.length === 0) return null;
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || tieBreak(a[0], b[0]))[0]![0];
}

export function consensusLabel(pct: number, isTie: boolean, s: PokerSettings): ConsensusLabel {
  if (isTie) return 'split';
  if (pct >= s.consensusStrong) return 'strong';
  if (pct >= s.consensusMajority) return 'majority';
  return 'split';
}

/**
 * Median of the human-effort estimates cast with `option`, snapped up to the deck; null
 * when nobody estimated or on a tie. Estimates of different options are not mixed:
 * building it (human) is not the same work as reviewing an agent's PR.
 */
export function storyPointsOf(votes: Vote[], s: PokerSettings, option: Option | null): number | null {
  const points = votes
    .filter((v) => v.option === option && hasHumanEffort(v) && typeof v.storyPoints === 'number')
    .map((v) => v.storyPoints as number);
  return points.length ? snapUp(median(points), s.storyPointDeck) : null;
}

/**
 * Suggested lane: the most voted lane among delegated votes that still exists. A tie
 * goes to a supervised lane, then to the admin's order. If that lane fails the risk
 * guard with the suggested reviewer, the best supervised voted lane is used instead,
 * else none. Votes cast before lanes existed carry no lane and are skipped.
 */
export function suggestLane(
  delegated: Vote[],
  option: Option | null,
  reviewer: Reviewer | null,
  lanes: LaneRef[],
  readiness: GuardReadiness,
): string | null {
  const counts = new Map<string, number>();
  for (const v of delegated) if (v.lane && lanes.some((l) => l.key === v.lane)) counts.set(v.lane, (counts.get(v.lane) ?? 0) + 1);
  const ranked = lanes
    .filter((l) => counts.has(l.key))
    .sort((a, b) => counts.get(b.key)! - counts.get(a.key)! || Number(isAutonomous(a)) - Number(isAutonomous(b)));
  const passes = (l: LaneRef) => laneGuard({ option: option === 'hybrid' ? 'hybrid' : 'agent', lane: l, reviewer, readiness }).ok;
  const top = ranked[0];
  if (!top) return null;
  if (passes(top)) return top.key;
  return ranked.find((l) => !isAutonomous(l))?.key ?? null;
}

/** How much an option hands to an agent: the executor's vote can only move down this scale. */
export const AUTONOMY: Record<Option, number> = { human: 0, hybrid: 1, agent: 2 };

/**
 * The executor's binding vote: when they voted for less autonomy than the plurality, their
 * option is proposed instead. A tie stays a tie (the facilitator picks).
 */
export function bindingOf(winner: Option | null, votes: Vote[], executorId: string | null | undefined): Binding | undefined {
  if (!executorId) return undefined;
  const executorOption = votes.find((v) => v.voterId === executorId)?.option ?? null;
  const capped = !!winner && !!executorOption && AUTONOMY[executorOption] < AUTONOMY[winner];
  return { executorId, executorOption, cappedFrom: capped ? winner : null };
}

/**
 * TP-FR-21..23, plus the reviewer (IA-FR-02: most frequent, a tie goes to human), the lane and
 * the executor's binding vote (the assignee; it can only lower autonomy).
 */
export function aggregate(
  votes: Vote[],
  s: PokerSettings,
  lanes: LaneRef[] = [],
  readiness: GuardReadiness = null,
  executorId: string | null = null,
): Result {
  const distribution: Record<Option, number> = { human: 0, agent: 0, hybrid: 0 };
  for (const v of votes) distribution[v.option]++;
  const totalVotes = votes.length;

  const top = Math.max(0, ...OPTIONS.map((o) => distribution[o]));
  const leaders = OPTIONS.filter((o) => distribution[o] === top && top > 0);
  const isTie = leaders.length > 1;
  const winner = leaders.length === 1 ? leaders[0]! : null;
  const consensusPct = winner && totalVotes > 0 ? Math.round((top / totalVotes) * 100) : 0;
  const binding = bindingOf(winner, votes, executorId);
  const proposed = binding?.cappedFrom ? binding.executorOption : winner;

  const delegated = votes.filter((v) => v.option !== 'human');
  const modelTier = mode(
    delegated.map((v) => v.modelTier).filter((t): t is ModelTier => t !== null),
    (a, b) => TIER_RANK[b] - TIER_RANK[a],
  );
  const reviewer = mode(
    delegated.map((v) => v.reviewer).filter((r): r is Reviewer => r !== null),
    (a, b) => (a === 'human' ? -1 : b === 'human' ? 1 : 0),
  );

  return {
    totalVotes,
    distribution,
    winner,
    consensusPct,
    consensusLabel: totalVotes === 0 ? 'split' : consensusLabel(consensusPct, isTie, s),
    suggested: {
      option: proposed,
      modelTier,
      tokenBudget: delegated.length ? snapUp(median(delegated.map((v) => v.tokenBudget)), s.tokenBudgets) : 0,
      iterationLimit: delegated.length ? snapUp(median(delegated.map((v) => v.iterationLimit)), s.iterationLimits) : 0,
      reviewer,
      storyPoints: storyPointsOf(votes, s, proposed),
      lane: suggestLane(delegated, proposed, reviewer, lanes, readiness),
    },
    ...(binding ? { binding } : {}),
  };
}
