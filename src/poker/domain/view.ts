import type { PathHint } from '../../aifit/engine/paths';
import type { RiskDomain } from '../../aifit/engine/types';
import { laneStatus, toGuardReadiness, type LaneRef, type LaneState } from './lanes';
import { missingScoreNote, type MissingScore } from './missing-score';
import type { Decision, Focus, HistoryItem, Result, Role, Session, SessionState, Vote } from './types';

export type ReadinessSummary = {
  score: number;
  band: 'agent' | 'hybrid' | 'human';
  bandCapped: boolean;
  gapCount: number;
  /** Sensitive domains AI-Fit found (C5); the lane guard names them. */
  capDomains?: RiskDomain[];
  /** Files the work item names, for the lane-fit warning. Missing on results saved before the check. */
  paths?: PathHint[];
  isEmpty?: boolean;
  /** Open work items that block this one (C4.1), for the decided view's warning. Missing on older envelopes. */
  blockers?: string[];
} | null;

export type SessionView = {
  serverTime: string;
  issueKey: string;
  me: { accountId: string; role: Role; myVote: Vote | null };
  readiness: ReadinessSummary;
  /** Why there is no score, as the panel's text. Null when there is a score; absent on a background poll with no score (the client keeps the last one). Display only. */
  readinessNote?: string | null;
  /** The admin's lanes, for the lane picker. Empty when none are configured. */
  lanes: LaneRef[];
  session: null | {
    id: string;
    state: SessionState;
    round: number;
    facilitatorId: string;
    participants: { accountId: string; hasVoted: boolean }[];
    votedCount: number;
    participantCount: number;
    timerEndsAt: string | null;
    /** Only when state !== 'VOTING' (TP-FR-14). */
    votes?: Vote[];
    result?: Result;
    decision: Decision | null;
    /** The decision's lane read against current settings and readiness (see laneStatus). */
    laneState: LaneState | null;
    history: HistoryItem[];
    /** A revote of only some segments: which are open and what the others are settled on. */
    focus: Focus | null;
    /** Display names of the voters, for the results tabs. Only once votes are revealed; display only. */
    names?: Record<string, string>;
  };
};

/**
 * Builds the response for one user. Before reveal it never contains other
 * users' vote values: only who has voted, plus the caller's own vote.
 */
export function toSessionView(p: {
  session: Session | null;
  votes: Vote[];
  accountId: string;
  role: Role;
  issueKey: string;
  readiness: ReadinessSummary;
  /** Why the score is missing; unknown when omitted. Ignored when there is a score. */
  missing?: MissingScore;
  /** The work type's name, for the notApplicable note. */
  issueType?: string;
  /** A background poll: leave the note out when there is no score, so no work item read is needed. */
  skipNote?: boolean;
  lanes?: LaneRef[];
  /** Voters' display names (revealed views only). */
  names?: Record<string, string>;
  now: string;
}): SessionView {
  const { session: s, votes, accountId } = p;
  const myVote = s ? (votes.find((v) => v.voterId === accountId) ?? null) : null;
  const lanes = p.lanes ?? [];
  const base = { serverTime: p.now, issueKey: p.issueKey, me: { accountId, role: p.role, myVote }, readiness: p.readiness, ...(p.readiness ? { readinessNote: null } : p.skipNote ? {} : { readinessNote: missingScoreNote(p.missing ?? 'unknown', p.issueType) }), lanes };
  if (!s) return { ...base, session: null };

  const voters = new Set(votes.map((v) => v.voterId));
  const participants = s.participantIds.map((id) => ({ accountId: id, hasVoted: voters.has(id) }));
  const revealed = s.state !== 'VOTING';
  return {
    ...base,
    session: {
      id: s.id,
      state: s.state,
      round: s.round,
      facilitatorId: s.facilitatorId,
      participants,
      votedCount: participants.filter((x) => x.hasVoted).length,
      participantCount: participants.length,
      timerEndsAt: s.timerEndsAt,
      ...(revealed ? { votes, ...(s.result ? { result: s.result } : {}) } : {}),
      decision: s.decision,
      laneState: s.decision ? laneStatus(s.decision, lanes, toGuardReadiness(p.readiness)) : null,
      history: s.history,
      focus: s.focus ?? null,
      ...(revealed && p.names ? { names: p.names } : {}),
    },
  };
}
