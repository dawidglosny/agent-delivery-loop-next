import { aggregate } from './aggregate';
import { indexDate } from '../../shared/index-date';
import type { DelegationParams, LaneContext } from './validation';
import {
  fail,
  ok,
  type Decision,
  type HistoryItem,
  type Outcome,
  type PokerSettings,
  type Role,
  type Session,
  type SessionState,
  type Vote,
} from './types';

export const MAX_HISTORY = 10;
export const TIMER_SECONDS = [10, 60] as const;

export type Action =
  | 'start'
  | 'vote'
  | 'reveal'
  | 'resetRound'
  | 'revote'
  | 'startTimer'
  | 'finalize'
  | 'reopen'
  | 'cancel'
  | 'updateParticipants';

/** Roles are evaluated per work item at request time (spec §3.1). */
export function resolveRole(p: { accountId: string; facilitatorId: string | null; canEdit: boolean; canAdmin: boolean }): Role {
  if (p.canAdmin) return 'admin';
  if (!p.canEdit) return 'viewer';
  return p.facilitatorId === p.accountId ? 'facilitator' : 'participant';
}

const FACILITATOR_ACTIONS: ReadonlySet<Action> = new Set([
  'reveal',
  'resetRound',
  'revote',
  'startTimer',
  'finalize',
  'reopen',
  'cancel',
  'updateParticipants',
]);

const ALLOWED_STATES: Record<Exclude<Action, 'start' | 'cancel'>, SessionState[]> = {
  vote: ['VOTING'],
  reveal: ['VOTING', 'REVEALED'], // REVEALED = idempotent (TP-FR-20)
  resetRound: ['VOTING'],
  revote: ['REVEALED'],
  startTimer: ['VOTING'],
  finalize: ['REVEALED'],
  reopen: ['DECIDED'],
  updateParticipants: ['VOTING'],
};

/** Server-side guard for every mutating action (spec §9.2 rule 1). */
export function authorize(action: Action, role: Role, state: SessionState | null): Outcome<true> {
  if (role === 'viewer') return fail('FORBIDDEN', "You don't have permission to do this.");
  if (FACILITATOR_ACTIONS.has(action) && role === 'participant') {
    return fail('FORBIDDEN', "You don't have permission to do this.");
  }
  if (action === 'start') return ok(true);
  if (state === null) return fail('NOT_FOUND', 'There is no session for this work item.');
  if (action === 'cancel') return ok(true);
  if (!ALLOWED_STATES[action].includes(state)) return fail('INVALID_STATE', 'This session has changed. Refreshing…');
  return ok(true);
}

const pushHistory = (history: HistoryItem[], item: HistoryItem): HistoryItem[] => [...history, item].slice(-MAX_HISTORY);

export function newSession(p: {
  id: string;
  issueId: string;
  projectId: string;
  facilitatorId: string;
  participantIds: string[];
  now: string;
}): Session {
  return {
    id: p.id,
    issueId: p.issueId,
    projectId: p.projectId,
    state: 'VOTING',
    round: 1,
    facilitatorId: p.facilitatorId,
    participantIds: [...new Set([p.facilitatorId, ...p.participantIds])],
    timerEndsAt: null,
    revealedAt: null,
    result: null,
    decision: null,
    history: [],
    createdAt: p.now,
    updatedAt: p.now,
  };
}

export const timerExpired = (s: Session, now: string): boolean =>
  s.state === 'VOTING' && s.timerEndsAt !== null && now >= s.timerEndsAt;

/** Checks for castVote (TP-FR-13, TP-FR-32) beyond authorization. */
export function checkVote(s: Session, round: number, now: string): Outcome<true> {
  if (s.state !== 'VOTING') return fail('INVALID_STATE', 'This session has changed. Refreshing…');
  if (round !== s.round) return fail('ROUND_MISMATCH', 'This session has changed. Refreshing…');
  if (timerExpired(s, now)) return fail('TIMER_EXPIRED', "Time's up. Votes are being revealed.");
  return ok(true);
}

/** Auto-join on vote (TP-FR-08). */
export const withParticipant = (s: Session, accountId: string): Session =>
  s.participantIds.includes(accountId) ? s : { ...s, participantIds: [...s.participantIds, accountId] };

/** Votes of the current round from people still in the session (TP-FR-62 is applied by the caller via `hasAccess`). */
/**
 * Votes of the current round by participants, one per voter. A voter can have two stored votes
 * for one round while an old (unhashed) key and a new one both exist: the newest one counts.
 */
export function currentVotes<V extends Vote & { round: number; updatedAt?: string }>(s: Session, votes: V[]): V[] {
  const byVoter = new Map<string, V>();
  for (const v of votes) {
    if (v.round !== s.round || !s.participantIds.includes(v.voterId)) continue;
    const seen = byVoter.get(v.voterId);
    if (!seen || (v.updatedAt ?? '') > (seen.updatedAt ?? '')) byVoter.set(v.voterId, v);
  }
  return [...byVoter.values()];
}

export function reveal(s: Session, votes: Vote[], settings: PokerSettings, now: string, ctx?: LaneContext): Outcome<Session> {
  if (s.state === 'REVEALED') return ok(s);
  if (votes.length === 0) return fail('NO_VOTES', 'Wait for at least one vote.');
  const result = aggregate(votes, settings, ctx?.lanes ?? [], ctx?.readiness ?? null);
  return ok({ ...s, state: 'REVEALED', result, revealedAt: now, timerEndsAt: null, updatedAt: now });
}

/**
 * Lazy auto-reveal (TP-FR-32/33), run on getSession and castVote.
 * Returns the session unchanged when nothing is due.
 */
export function applyTimer(s: Session, votes: Vote[], settings: PokerSettings, now: string, ctx?: LaneContext): Session {
  if (!timerExpired(s, now)) return s;
  if (votes.length === 0) return { ...s, timerEndsAt: null, updatedAt: now };
  const r = reveal(s, votes, settings, now, ctx);
  return r.ok ? r.value : s;
}

/** Reset in VOTING or revote from REVEALED: new round, votes no longer counted (TP-FR-05/06). */
export function nextRound(s: Session, now: string): Session {
  const history =
    s.state === 'REVEALED' ? pushHistory(s.history, { round: s.round, result: s.result, decision: null, at: now }) : s.history;
  return { ...s, state: 'VOTING', round: s.round + 1, result: null, revealedAt: null, timerEndsAt: null, history, updatedAt: now };
}

export function startTimer(s: Session, seconds: number, now: string): Outcome<Session> {
  if (!(TIMER_SECONDS as readonly number[]).includes(seconds)) {
    return fail('VALIDATION', 'Use a 10 second or 1 minute timer.', 'seconds');
  }
  const endsAt = new Date(Date.parse(now) + seconds * 1000).toISOString();
  return ok({ ...s, timerEndsAt: endsAt, updatedAt: now });
}

export function buildDecision(
  s: Session,
  params: DelegationParams,
  note: string,
  decidedBy: string,
  now: string,
): Decision {
  return {
    ...params,
    note,
    consensusPct: s.result?.consensusPct ?? 0,
    voteCount: s.result?.totalVotes ?? 0,
    round: s.round,
    decidedBy,
    // Indexed as a JQL date (nextTpDecidedAt): to the second. Also the decision's identity everywhere.
    decidedAt: indexDate(now),
  };
}

/** Call only after the issue property write succeeded (TP-FR-26). */
export const markDecided = (s: Session, decision: Decision, now: string): Session => ({
  ...s,
  state: 'DECIDED',
  decision,
  updatedAt: now,
});

/** TP-FR-07: back to VOTING; the previous decision goes to history but stays on the session until replaced. */
export function reopen(s: Session, now: string): Session {
  const history = pushHistory(s.history, { round: s.round, result: s.result, decision: s.decision, at: now });
  return { ...s, state: 'VOTING', round: s.round + 1, result: null, revealedAt: null, timerEndsAt: null, history, updatedAt: now };
}

/**
 * Cancelling a reopened session goes back to the earlier decision, so the panel shows it again
 * (the issue property already says "decided"). The decided round and its result come back from
 * history; later rounds are dropped (the caller deletes their votes). Null when the decided round
 * is no longer in history: the caller then deletes the session as before.
 */
export function restoreDecided(s: Session, now: string): Session | null {
  if (!s.decision) return null;
  if (s.state === 'DECIDED') return s;
  let i = s.history.length - 1;
  while (i >= 0 && s.history[i]!.decision?.decidedAt !== s.decision.decidedAt) i--;
  if (i < 0) return null;
  const h = s.history[i]!;
  return { ...s, state: 'DECIDED', round: h.round, result: h.result, revealedAt: null, timerEndsAt: null, history: s.history.slice(0, i), updatedAt: now };
}

/** TP-FR-09: removing a participant drops their current-round vote (the caller deletes it). */
export function setParticipants(s: Session, ids: string[], now: string): { session: Session; removed: string[] } {
  const next = [...new Set([s.facilitatorId, ...ids])];
  const removed = s.participantIds.filter((id) => !next.includes(id));
  return { session: { ...s, participantIds: next, updatedAt: now }, removed };
}
