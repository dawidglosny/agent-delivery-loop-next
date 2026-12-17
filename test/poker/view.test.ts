import { describe, expect, it } from 'vitest';
import { newSession, reveal } from '../../src/poker/domain/session';
import { DEFAULT_POKER_SETTINGS, type Vote } from '../../src/poker/domain/types';
import { toSessionView } from '../../src/poker/domain/view';

const now = '2026-12-17T10:00:00.000Z';
const s = newSession({ id: 's1', issueId: '1', projectId: 'p', facilitatorId: 'fac', participantIds: ['fac', 'bob', 'ann'], now });
const votes: Vote[] = [
  { voterId: 'fac', option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human' },
  { voterId: 'bob', option: 'human', modelTier: null, tokenBudget: 0, iterationLimit: 0, reviewer: null },
];
const base = { accountId: 'bob', role: 'participant' as const, issueKey: 'TP-1', readiness: null, now };

describe('session view (TP-FR-14)', () => {
  it('hides other vote values before reveal', () => {
    const v = toSessionView({ ...base, session: s, votes });
    expect(v.session?.votes).toBeUndefined();
    expect(v.session?.result).toBeUndefined();
    expect(JSON.stringify(v)).not.toContain('"agent"');
    expect(v.me.myVote?.option).toBe('human');
    expect(v.session?.votedCount).toBe(2);
    expect(v.session?.participants.find((p) => p.accountId === 'ann')?.hasVoted).toBe(false);
  });

  it('shows votes and the result after reveal', () => {
    const r = reveal(s, votes, DEFAULT_POKER_SETTINGS, now);
    if (!r.ok) throw new Error('reveal failed');
    const v = toSessionView({ ...base, session: r.value, votes });
    expect(v.session?.votes).toHaveLength(2);
    expect(v.session?.result?.totalVotes).toBe(2);
  });

  it('no session', () => {
    expect(toSessionView({ ...base, session: null, votes: [] })).toMatchObject({ session: null, me: { myVote: null } });
  });
});
