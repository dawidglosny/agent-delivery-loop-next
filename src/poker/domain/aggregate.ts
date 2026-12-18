import type { ConsensusLabel, ModelTier, Option, PokerSettings, Result, Reviewer, Vote } from './types';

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

/** Median of the human estimates, snapped up to the deck; null when nobody estimated. */
export function storyPointsOf(votes: Vote[], s: PokerSettings): number | null {
  const points = votes
    .filter((v) => v.option === 'human' && typeof v.storyPoints === 'number')
    .map((v) => v.storyPoints as number);
  return points.length ? snapUp(median(points), s.storyPointDeck) : null;
}

/** TP-FR-21..23, plus the reviewer (IA-FR-02: most frequent, a tie goes to human). */
export function aggregate(votes: Vote[], s: PokerSettings): Result {
  const distribution: Record<Option, number> = { human: 0, agent: 0, hybrid: 0 };
  for (const v of votes) distribution[v.option]++;
  const totalVotes = votes.length;

  const top = Math.max(0, ...OPTIONS.map((o) => distribution[o]));
  const leaders = OPTIONS.filter((o) => distribution[o] === top && top > 0);
  const isTie = leaders.length > 1;
  const winner = leaders.length === 1 ? leaders[0]! : null;
  const consensusPct = winner && totalVotes > 0 ? Math.round((top / totalVotes) * 100) : 0;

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
      option: winner,
      modelTier,
      tokenBudget: delegated.length ? snapUp(median(delegated.map((v) => v.tokenBudget)), s.tokenBudgets) : 0,
      iterationLimit: delegated.length ? snapUp(median(delegated.map((v) => v.iterationLimit)), s.iterationLimits) : 0,
      reviewer,
      storyPoints: storyPointsOf(votes, s),
    },
  };
}
