// Task Poker: the revealed votes read segment by segment (who builds, lane, model tier, token
// budget, iterations, reviewer, human effort), the overall effort, who to hear first, and the
// revote of only the split segments. Pure: no Forge imports.
import { snapUp } from './aggregate';
import {
  hasHumanEffort,
  type ConsensusLabel,
  type Focus,
  type Option,
  type PokerSettings,
  type Result,
  type SegmentKey,
  type SegmentValue,
  type Vote,
} from './types';
import type { VoteInput } from './validation';

export const SEGMENT_KEYS: readonly SegmentKey[] = ['option', 'lane', 'modelTier', 'tokenBudget', 'iterationLimit', 'reviewer', 'storyPoints'];
/** Segments that only apply to an agent or hybrid vote. */
const AGENT_KEYS: ReadonlySet<SegmentKey> = new Set(['lane', 'modelTier', 'tokenBudget', 'iterationLimit', 'reviewer']);

export type Bucket = { value: SegmentValue; count: number; voterIds: string[] };

export type Segment = {
  key: SegmentKey;
  /** Categorical: the most voted value. Ordinal: the median, snapped up to the allowed values. */
  kind: 'categorical' | 'ordinal';
  /** Categorical: values with votes, most voted first. Ordinal: every allowed value, in order. */
  buckets: Bucket[];
  /** Voters this segment does not apply to (a human vote has no model tier). */
  na: string[];
  proposal: SegmentValue | null;
  /** False when the proposal does not need this segment (no model tier for a human decision) or nobody voted on it. */
  relevant: boolean;
  agreement: ConsensusLabel;
  /** Share of the counted votes on the proposal, 0–100. */
  pct: number;
  /** Ordinal only: the lowest and highest value voted. */
  range?: { min: number; max: number };
  /** On a split: the voters farthest from the proposal, to hear before a revote. */
  hearFirst: { voterId: string; value: SegmentValue }[];
  /** Why it has this agreement, for the UI. */
  reason: string;
};

const valueOf = (v: Vote, key: SegmentKey): SegmentValue | null => {
  if (key === 'option') return v.option;
  if (key === 'storyPoints') return hasHumanEffort(v) && typeof v.storyPoints === 'number' ? v.storyPoints : null;
  if (v.option === 'human') return null;
  const x = v[key];
  return x === undefined || x === null || x === '' ? null : x;
};

const scaleOf = (key: SegmentKey, s: PokerSettings): readonly SegmentValue[] | null =>
  key === 'modelTier' ? s.modelTiers : key === 'tokenBudget' ? s.tokenBudgets : key === 'iterationLimit' ? s.iterationLimits : key === 'storyPoints' ? s.storyPointDeck : null;

const proposalOf = (r: Result, key: SegmentKey): SegmentValue | null => {
  const x = r.suggested[key];
  return x === undefined || x === null || x === 0 || x === '' ? null : x;
};

/** Whether the proposed decision needs this segment at all. */
function relevantFor(r: Result, key: SegmentKey): boolean {
  const o = r.suggested.option;
  if (key === 'option') return true;
  if (key === 'storyPoints') return o === null || hasHumanEffort({ option: o, reviewer: o === 'human' ? null : r.suggested.reviewer });
  return o !== 'human';
}

/** A segment nobody voted on is not agreed or split: there is nothing to revote. */
const NOBODY = 'Nobody voted on this.';

const pctOf = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** Most voted value; the binding executor's value goes first among equals. */
function categorical(key: SegmentKey, votes: Vote[], r: Result, s: PokerSettings): Segment {
  const counted = votes.filter((v) => valueOf(v, key) !== null);
  const na = votes.filter((v) => valueOf(v, key) === null).map((v) => v.voterId);
  const map = new Map<SegmentValue, string[]>();
  for (const v of counted) map.set(valueOf(v, key)!, [...(map.get(valueOf(v, key)!) ?? []), v.voterId]);
  const buckets = [...map.entries()].map(([value, ids]) => ({ value, count: ids.length, voterIds: ids })).sort((a, b) => b.count - a.count);
  const proposal = proposalOf(r, key);
  const onProposal = buckets.find((b) => b.value === proposal)?.count ?? 0;
  const top = buckets[0]?.count ?? 0;
  const tie = buckets.filter((b) => b.count === top).length > 1;
  const pct = pctOf(onProposal, counted.length);
  const agreement: ConsensusLabel = proposal === null || tie && onProposal === top ? 'split' : pct >= s.consensusStrong ? 'strong' : pct >= s.consensusMajority ? 'majority' : 'split';
  const executor = r.binding?.executorId;
  let hearFirst: Segment['hearFirst'] = [];
  if (agreement === 'split') {
    // The smallest group away from the proposal; the executor first when they differ.
    const others = buckets.filter((b) => b.value !== proposal);
    const least = others[others.length - 1];
    const ids = least ? least.voterIds.map((id) => ({ voterId: id, value: least.value })) : [];
    const ex = executor ? counted.find((v) => v.voterId === executor && valueOf(v, key) !== proposal) : undefined;
    hearFirst = [...(ex ? [{ voterId: ex.voterId, value: valueOf(ex, key)! }] : []), ...ids.filter((x) => x.voterId !== executor)].slice(0, 3);
  }
  const reason =
    proposal === null
      ? 'No proposal: the votes are tied or nobody voted on this.'
      : r.binding?.cappedFrom && key === 'option'
      ? `The executor's binding vote lowers ${r.binding.cappedFrom} to ${proposal}.`
      : `${onProposal} of ${counted.length} counted votes back the proposal.`;
  return { key, kind: 'categorical', buckets, na, proposal, relevant: counted.length > 0 && relevantFor(r, key), agreement, pct, hearFirst, reason: counted.length ? reason : NOBODY };
}

/**
 * Median on an ordered scale. Strong: at least the strong share within one step of the proposal
 * and a majority on it. Majority: one of the two. Split: neither, or two values far apart tie.
 */
function ordinal(key: SegmentKey, votes: Vote[], r: Result, s: PokerSettings, scale: readonly SegmentValue[]): Segment {
  const counted = votes.filter((v) => valueOf(v, key) !== null);
  const na = votes.filter((v) => valueOf(v, key) === null).map((v) => v.voterId);
  const indexOf = (x: SegmentValue) => {
    const i = scale.indexOf(x);
    return i >= 0 || typeof x !== 'number' ? i : scale.indexOf(snapUp(x, scale as number[]));
  };
  const buckets = scale.map((value) => {
    const ids = counted.filter((v) => indexOf(valueOf(v, key)!) === indexOf(value)).map((v) => v.voterId);
    return { value, count: ids.length, voterIds: ids };
  });
  const proposal = proposalOf(r, key);
  const p = proposal === null ? -1 : indexOf(proposal);
  const n = counted.length;
  const idx = counted.map((v) => indexOf(valueOf(v, key)!));
  const exact = idx.filter((i) => i === p).length;
  const near = idx.filter((i) => p >= 0 && Math.abs(i - p) <= 1).length;
  const top = Math.max(0, ...buckets.map((b) => b.count));
  const leaders = buckets.map((b, i) => (b.count === top && top > 0 ? i : -1)).filter((i) => i >= 0);
  const farTie = leaders.length > 1 && leaders[leaders.length - 1]! - leaders[0]! > 1;
  const nearOk = pctOf(near, n) >= s.consensusStrong;
  const exactOk = pctOf(exact, n) >= s.consensusMajority;
  const agreement: ConsensusLabel = p < 0 || n === 0 || farTie ? 'split' : nearOk && exactOk ? 'strong' : nearOk || exactOk ? 'majority' : 'split';
  const nums = counted.map((v) => valueOf(v, key)).filter((x): x is number => typeof x === 'number');
  const range = nums.length ? { min: Math.min(...nums), max: Math.max(...nums) } : undefined;
  let hearFirst: Segment['hearFirst'] = [];
  if (agreement === 'split' && n > 0) {
    // The lowest and the highest vote, when they differ from the proposal; the executor first among equals.
    const lo = Math.min(...idx);
    const hi = Math.max(...idx);
    const executor = r.binding?.executorId;
    const pick = (i: number) => {
      const at = counted.filter((v) => indexOf(valueOf(v, key)!) === i);
      const v = at.find((x) => x.voterId === executor) ?? at[0];
      return v && i !== p ? [{ voterId: v.voterId, value: valueOf(v, key)! }] : [];
    };
    hearFirst = [...pick(hi), ...(lo !== hi ? pick(lo) : [])];
  }
  const reason =
    proposal === null
      ? 'No proposal: nobody voted on this.'
      : `${near} of ${n} votes are within one step of the proposal, ${exact} on it.`;
  return { key, kind: 'ordinal', buckets, na, proposal, relevant: n > 0 && relevantFor(r, key), agreement, pct: pctOf(exact, n), ...(range ? { range } : {}), hearFirst, reason: n ? reason : NOBODY };
}

/**
 * The results table, one row per segment. Human effort counts only the estimates cast with the
 * proposed option (building it is not the same work as reviewing an agent's PR). The lane row
 * is left out when no lanes are configured.
 */
export function segmentsOf(votes: Vote[], r: Result, s: PokerSettings, hasLanes: boolean): Segment[] {
  return SEGMENT_KEYS.filter((k) => k !== 'lane' || hasLanes).map((key) => {
    const pool = key === 'storyPoints' && r.suggested.option ? votes.map((v) => (v.option === r.suggested.option ? v : { ...v, storyPoints: null })) : votes;
    const scale = scaleOf(key, s);
    return scale ? ordinal(key, pool, r, s, scale) : categorical(key, pool, r, s);
  });
}

/** Segments the proposal needs that are split: the ones a revote asks about again. */
export const splitSegments = (segments: Segment[]): Segment[] => segments.filter((x) => x.relevant && x.agreement === 'split');

// ---------- overall effort

export type Size = 'XS' | 'S' | 'M' | 'L' | 'XL';
export const SIZES: readonly { size: Size; max: number }[] = [
  { size: 'XS', max: 2 },
  { size: 'S', max: 5 },
  { size: 'M', max: 13 },
  { size: 'L', max: 34 },
  { size: 'XL', max: Infinity },
];
export const sizeOf = (points: number): Size => SIZES.find((x) => points <= x.max)!.size;

const FIB = [1, 2, 3, 5, 8, 13, 21, 34];
/**
 * Agent effort in points: the token budget's step in the budget list, on the Fibonacci scale
 * (≤ 50k → 1, ≤ 100k → 2, ≤ 200k → 3, ≤ 500k → 5, ≤ 1M → 8 with the default list).
 */
export function agentPoints(tokenBudget: number, s: PokerSettings): number {
  const sorted = [...s.tokenBudgets].sort((a, b) => a - b);
  const i = Math.max(0, sorted.indexOf(snapUp(tokenBudget, sorted)));
  return FIB[Math.min(i, FIB.length - 1)]!;
}

export type EffortParts = { human: number | null; agent: number | null; points: number };

/**
 * Effort of one vote or of the proposal: the human estimate plus the agent's points. Null when
 * a person works on it but nobody estimated their part: the effort is then unknown.
 */
export function effortOf(
  v: { option: Option | null; reviewer: Vote['reviewer']; tokenBudget: number; storyPoints?: number | null },
  s: PokerSettings,
): EffortParts | null {
  if (!v.option) return null;
  const needsHuman = hasHumanEffort({ option: v.option, reviewer: v.reviewer });
  if (needsHuman && typeof v.storyPoints !== 'number') return null;
  const human = needsHuman ? (v.storyPoints as number) : null;
  const agent = v.option === 'human' || !v.tokenBudget ? null : agentPoints(v.tokenBudget, s);
  return { human, agent, points: (human ?? 0) + (agent ?? 0) };
}

/** Lower and upper quartile: the middle half of the values. */
export function middleHalf(values: number[]): { from: number; to: number } | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]!;
  return { from: at(0.25), to: at(0.75) };
}

export type Overall = {
  proposal: (EffortParts & { size: Size }) | null;
  /** Each vote's effort; votes whose effort is unknown are left out. */
  votes: { voterId: string; points: number; size: Size }[];
  middle: { from: number; to: number } | null;
  splitCount: number;
  segmentCount: number;
  /** High: no split segment. Medium: one. Low: two or more. */
  agreement: 'high' | 'medium' | 'low';
};

export function overallOf(votes: Vote[], r: Result, segments: Segment[], s: PokerSettings): Overall {
  const parts = effortOf(r.suggested, s);
  const known = votes
    .map((v) => ({ voterId: v.voterId, e: effortOf(v, s) }))
    .filter((x): x is { voterId: string; e: EffortParts } => x.e !== null)
    .map((x) => ({ voterId: x.voterId, points: x.e.points, size: sizeOf(x.e.points) }));
  const relevant = segments.filter((x) => x.relevant);
  const splitCount = splitSegments(segments).length;
  return {
    proposal: parts ? { ...parts, size: sizeOf(parts.points) } : null,
    votes: known,
    middle: middleHalf(known.map((x) => x.points)),
    splitCount,
    segmentCount: relevant.length,
    agreement: splitCount === 0 ? 'high' : splitCount === 1 ? 'medium' : 'low',
  };
}

// ---------- revote of the split segments

/**
 * The focus for a revote of only the split segments: they are open, every other segment keeps
 * the proposal's value (segments the proposal does not need stay free). Human effort depends on who builds it, so it is open whenever that is.
 * Null when nothing is split, or when everything would be open (that is a full revote).
 */
export function focusFor(segments: Segment[], round: number): Focus | null {
  const open = new Set(splitSegments(segments).map((x) => x.key));
  if (open.size === 0) return null;
  if (open.has('option')) open.add('storyPoints');
  const settled: Focus['settled'] = {};
  for (const x of segments) if (!open.has(x.key) && x.relevant && x.proposal !== null) settled[x.key] = x.proposal;
  if (Object.keys(settled).length === 0) return null;
  return { fromRound: round, open: SEGMENT_KEYS.filter((k) => open.has(k)), settled };
}

/**
 * A vote cast in a focused round: the settled segments take the agreed value whatever the
 * client sent (the server is the authority). Agent segments apply to agent and hybrid votes
 * only; the human estimate is settled only together with who builds it.
 */
export function applyFocus(input: VoteInput, focus: Focus | null | undefined): VoteInput {
  if (!focus) return input;
  const out: Record<string, unknown> = { ...input };
  const set = (k: SegmentKey) => {
    if (k in focus.settled && !focus.open.includes(k)) out[k] = focus.settled[k];
  };
  set('option');
  if (out.option !== 'human') for (const k of AGENT_KEYS) set(k);
  if (!focus.open.includes('option')) set('storyPoints');
  return out as VoteInput;
}

/** Segments the vote form locks in a focused round. */
export const lockedSegments = (focus: Focus | null | undefined): ReadonlySet<SegmentKey> =>
  new Set(focus ? SEGMENT_KEYS.filter((k) => k in focus.settled && !focus.open.includes(k)) : []);
