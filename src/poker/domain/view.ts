import type { Decision, HistoryItem, Result, Role, Session, SessionState, Vote } from './types';

export type ReadinessSummary = { score: number; band: 'agent' | 'hybrid' | 'human'; bandCapped: boolean; gapCount: number } | null;

export type SessionView = {
  serverTime: string;
  issueKey: string;
  me: { accountId: string; role: Role; myVote: Vote | null };
  readiness: ReadinessSummary;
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
    history: HistoryItem[];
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
  now: string;
}): SessionView {
  const { session: s, votes, accountId } = p;
  const myVote = s ? (votes.find((v) => v.voterId === accountId) ?? null) : null;
  const base = { serverTime: p.now, issueKey: p.issueKey, me: { accountId, role: p.role, myVote }, readiness: p.readiness };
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
      history: s.history,
    },
  };
}
