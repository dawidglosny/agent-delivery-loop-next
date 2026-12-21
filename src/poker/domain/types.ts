// Pure types for the Task Poker domain. No Forge imports in src/poker/domain/**.
import type { LaneMode } from '../../aifit/engine/types';

export type Option = 'human' | 'agent' | 'hybrid';
export type ModelTier = 'small' | 'medium' | 'large';
/** Who reviews the agent's work (IA-FR-01). */
export type Reviewer = 'human' | 'agent';
export type SessionState = 'VOTING' | 'REVEALED' | 'DECIDED';
export type Role = 'viewer' | 'participant' | 'facilitator' | 'admin';

export type Vote = {
  voterId: string;
  option: Option;
  modelTier: ModelTier | null;
  tokenBudget: number; // 0 for human
  iterationLimit: number; // 0 for human
  reviewer: Reviewer | null; // null for human
  /**
   * Planning poker estimate of the human effort: building it for human votes, reviewing
   * (agent) or finishing and reviewing (hybrid) when a person reviews. Null when skipped.
   */
  storyPoints?: number | null;
  /** Lane key for agent and hybrid votes; absent in votes cast before lanes existed. */
  lane?: string | null;
};

/** A person does part of the work, so the vote carries a story point estimate. */
export const hasHumanEffort = (v: { option: Option | null; reviewer: Reviewer | null }): boolean =>
  v.option === 'human' || ((v.option === 'agent' || v.option === 'hybrid') && v.reviewer === 'human');

export type ConsensusLabel = 'strong' | 'majority' | 'split';

export type Result = {
  totalVotes: number;
  distribution: Record<Option, number>;
  winner: Option | null; // null = tie
  consensusPct: number; // 0 on tie
  consensusLabel: ConsensusLabel;
  suggested: {
    option: Option | null;
    modelTier: ModelTier | null;
    tokenBudget: number;
    iterationLimit: number;
    reviewer: Reviewer | null;
    /** Median of the human-effort estimates of the winning option, snapped up to the deck. */
    storyPoints: number | null;
    /** Most voted lane that passes the risk guard; null when none (the facilitator picks). */
    lane?: string | null;
  };
  /**
   * Voters whose vote was left out at reveal because they no longer had Edit permission on the
   * work item (TP-FR-62). Missing on results saved before the check, which read as none left out.
   */
  notCounted?: string[];
  /**
   * The executor's binding vote (the assignee at reveal): it can only lower autonomy. Missing on
   * results saved before binding votes, which read as no executor.
   */
  binding?: Binding;
};

/** The executor's binding vote and whether it lowered the plurality's option. */
export type Binding = {
  executorId: string;
  /** Null when the executor did not vote: then nothing is capped. */
  executorOption: Option | null;
  /** The plurality's option when the executor's vote lowered it; null otherwise. */
  cappedFrom: Option | null;
};

/** One part of a vote that is agreed or split on its own (the results table's rows). */
export type SegmentKey = 'option' | 'lane' | 'modelTier' | 'tokenBudget' | 'iterationLimit' | 'reviewer' | 'storyPoints';
export type SegmentValue = string | number;

/**
 * A revote of only the split segments: the settled segments keep the proposal's value for
 * everyone, the open ones are voted again.
 */
export type Focus = {
  fromRound: number;
  open: SegmentKey[];
  settled: Partial<Record<SegmentKey, SegmentValue>>;
};

export type Decision = {
  option: Option;
  modelTier: ModelTier | null;
  tokenBudget: number;
  iterationLimit: number;
  reviewer: Reviewer | null;
  storyPoints?: number | null;
  /** Lane key; null for human decisions or when no lanes are configured. */
  lane?: string | null;
  /** The lane's mode when decided, to detect a lane changed afterwards. */
  laneMode?: LaneMode | null;
  note: string;
  consensusPct: number;
  voteCount: number;
  round: number;
  decidedBy: string;
  decidedAt: string;
};

export type HistoryItem = { round: number; result: Result | null; decision: Decision | null; at: string };

export type Session = {
  id: string;
  issueId: string;
  projectId: string;
  state: SessionState;
  round: number;
  facilitatorId: string;
  participantIds: string[];
  /** From the removed vote timer: older sessions may carry one; it is ignored. Always null now. */
  timerEndsAt: string | null;
  revealedAt: string | null;
  result: Result | null;
  decision: Decision | null;
  history: HistoryItem[];
  createdAt: string;
  updatedAt: string;
  /**
   * Write counter: a write only lands when the stored session still has the revision the call
   * read, so two calls never overwrite each other's change. Missing on older sessions (= 0).
   */
  rev?: number;
  /** This round revotes only some segments. Missing on older sessions and on full rounds. */
  focus?: Focus | null;
};

export type PokerSettings = {
  schemaVersion: 1;
  tokenBudgets: number[];
  iterationLimits: number[];
  modelTiers: ModelTier[];
  consensusStrong: number;
  consensusMajority: number;
  maxParticipants: number;
  /** Planning poker deck for human estimates. */
  storyPointDeck: number[];
};

export const DEFAULT_POKER_SETTINGS: PokerSettings = {
  schemaVersion: 1,
  tokenBudgets: [50_000, 100_000, 200_000, 500_000, 1_000_000],
  iterationLimits: [1, 3, 5, 10],
  modelTiers: ['small', 'medium', 'large'],
  consensusStrong: 80,
  consensusMajority: 50,
  maxParticipants: 20,
  storyPointDeck: [1, 2, 3, 5, 8, 13, 21],
};

/** Defaults when a user first picks Agent or Hybrid (TP-FR-12, IA-FR-01). */
export const DEFAULT_AGENT_VOTE = {
  modelTier: 'medium' as ModelTier,
  tokenBudget: 200_000,
  iterationLimit: 5,
  reviewer: 'human' as Reviewer,
};

export type ErrorCode =
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'ROUND_MISMATCH'
  | 'VALIDATION'
  | 'NO_VOTES'
  | 'PROPERTY_WRITE_FAILED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export type DomainError = { code: ErrorCode; message: string; field?: string };
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: DomainError };

export const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
export const fail = <T = never>(code: ErrorCode, message: string, field?: string): Outcome<T> => ({
  ok: false,
  error: { code, message, ...(field ? { field } : {}) },
});
