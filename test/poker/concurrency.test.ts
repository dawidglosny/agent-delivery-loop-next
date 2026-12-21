// Two calls on one Task Poker session must not overwrite each other's change: every session
// write is checked against the revision the call read.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '../../src/poker/domain/types';

// `onSessionRead[n]` runs before the n-th read of the session key: it plays another call's write.
const kv = vi.hoisted(() => ({ map: new Map<string, unknown>(), reads: 0, onSessionRead: {} as Record<number, () => void> }));
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (k: string) => {
      if (k === 'tp:session:1') kv.onSessionRead[++kv.reads]?.();
      return kv.map.get(k);
    },
    set: async (k: string, v: unknown) => void kv.map.set(k, v),
    delete: async (k: string) => void kv.map.delete(k),
    batchDelete: async (ks: { key: string }[]) => ks.forEach((k) => kv.map.delete(k.key)),
    query: () => {
      let prefix = '';
      const q = {
        where: (_: string, c: { prefix: string }) => ((prefix = c.prefix), q),
        limit: () => q,
        cursor: () => q,
        getMany: async () => ({ results: [...kv.map.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value })) }),
      };
      return q;
    },
  },
  WhereConditions: { beginsWith: (prefix: string) => ({ prefix }) },
}));
vi.mock('../../src/infra/jira', () => ({
  jira: {
    myPermissions: async () => ({ EDIT_ISSUES: true, ADMINISTER_PROJECTS: false, BROWSE_PROJECTS: true }),
    getIssue: vi.fn(async () => ({ fields: {} })),
    displayName: async (id: string) => `Name ${id}`,
    getProperty: async () => null,
    setProperty: vi.fn(async () => undefined),
    // TP-FR-62: 'gone' lost Edit permission since voting.
    userCanEdit: vi.fn(async (_issue: string, accountId: string) => accountId !== 'gone'),
  },
  JiraError: class extends Error {},
}));
vi.mock('../../src/infra/store', () => ({ loadSettings: async () => ({ lanes: [] }), hashAccount: (s: string) => `h-${s}` }));
vi.mock('../../src/shared/readiness', () => ({ getReadiness: async () => null, gateReadiness: async () => null }));

import { registerPokerResolvers } from '../../src/poker/resolvers';
import { getSession, replaceSession } from '../../src/poker/store';
import { jira } from '../../src/infra/jira';

const handlers = new Map<string, (r: { payload?: unknown; context: unknown }) => Promise<any>>();
registerPokerResolvers({ define: (n: string, f: any) => handlers.set(n, f) } as never);
const ctx = (accountId: string) => ({ accountId, extension: { issue: { id: '1', key: 'KAN-1' }, project: { id: '10' } } });
const call = (name: string, accountId: string, payload?: unknown) => handlers.get(`poker.${name}`)!({ payload, context: ctx(accountId) });

const at = '2026-12-01T10:00:00.000Z';
const voting = (over: Partial<Session> = {}): Session => ({
  id: 's1',
  issueId: '1',
  projectId: '10',
  state: 'VOTING',
  round: 1,
  facilitatorId: 'fac',
  participantIds: ['fac'],
  timerEndsAt: null,
  revealedAt: null,
  result: null,
  decision: null,
  history: [],
  createdAt: at,
  updatedAt: at,
  ...over,
});

describe('revision-checked session writes', () => {
  beforeEach(() => {
    kv.map.clear();
    kv.reads = 0;
    kv.onSessionRead = {};
  });
  const stored = () => kv.map.get('tp:session:1') as Session;

  it('replaceSession writes only on the expected revision and bumps it', async () => {
    expect(await replaceSession(voting(), null)).toMatchObject({ rev: 1 });
    expect(await replaceSession(voting({ round: 2 }), null)).toBeNull(); // one exists already
    expect(await replaceSession(voting({ round: 2 }), 0)).toBeNull(); // stale revision
    expect(await replaceSession(voting({ round: 2 }), 1)).toMatchObject({ round: 2, rev: 2 });
    // Older sessions without a revision read as revision 0.
    kv.map.set('tp:session:1', voting());
    expect(await replaceSession(voting({ round: 3 }), 0)).toMatchObject({ rev: 1 });
  });

  it('a vote that arrives after a reveal is refused and stores nothing', async () => {
    kv.map.set('tp:session:1', voting({ participantIds: ['fac', 'voter'] }));
    // Read 1 is the call's load (VOTING); before read 2 (the re-check) the facilitator reveals.
    kv.onSessionRead[2] = () => kv.map.set('tp:session:1', { ...stored(), state: 'REVEALED', rev: 1 });
    const r = await call('castVote', 'voter', { option: 'human', round: 1 });
    expect(r).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
    expect([...kv.map.keys()].some((k) => k.startsWith('tp:vote:'))).toBe(false);
    expect(stored().state).toBe('REVEALED');
  });

  it('a new voter joins without undoing a change that landed first', async () => {
    kv.map.set('tp:session:1', voting());
    // Before the join's revision check (read 3), someone else joins: the join retries on a fresh read.
    kv.onSessionRead[3] = () => kv.map.set('tp:session:1', { ...stored(), participantIds: ['fac', 'other'], rev: 1 });
    const r = await call('castVote', 'voter', { option: 'human', round: 1 });
    expect(r.ok).toBe(true);
    expect(stored().participantIds).toEqual(['fac', 'other', 'voter']);
    expect(kv.map.has('tp:vote:s1:1:h-voter')).toBe(true);
  });

  it('a reveal on a session changed since the read asks to refresh and keeps that change', async () => {
    kv.map.set('tp:session:1', voting({ rev: 4 }));
    await kv.map.set('tp:vote:s1:1:h-fac', { voterId: 'fac', option: 'human', round: 1, updatedAt: at });
    // Before the reveal's revision check, a reset starts round 2.
    kv.onSessionRead[2] = () => kv.map.set('tp:session:1', { ...stored(), round: 2, rev: 5 });
    const r = await call('reveal', 'fac', { round: 1 });
    expect(r).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
    expect(stored()).toMatchObject({ state: 'VOTING', round: 2, rev: 5 });
  });

  it('two people starting a session at once: the second one is asked to refresh', async () => {
    // Both calls read "no session"; the other one writes first, before this call's revision check.
    kv.onSessionRead[2] = () => kv.map.set('tp:session:1', { ...voting({ id: 'other' }), rev: 1 });
    const r = await call('startSession', 'fac', { participantIds: [] });
    expect(r).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
    expect(stored().id).toBe('other');
  });
});

describe('TP-FR-62: a vote counts only while its voter can edit the work item', () => {
  beforeEach(() => {
    kv.map.clear();
    kv.reads = 0;
    kv.onSessionRead = {};
  });
  const stored = () => kv.map.get('tp:session:1') as Session;
  const twoVotes = () => {
    kv.map.set('tp:vote:s1:1:h-fac', { voterId: 'fac', option: 'human', round: 1, updatedAt: at });
    kv.map.set('tp:vote:s1:1:h-gone', { voterId: 'gone', option: 'agent', modelTier: 'small', tokenBudget: 50_000, iterationLimit: 1, reviewer: 'human', round: 1, updatedAt: at });
  };

  it('reveal leaves out the vote of someone who lost Edit, and says whose', async () => {
    kv.map.set('tp:session:1', voting({ participantIds: ['fac', 'gone'], rev: 1 }));
    twoVotes();
    const r = await call('reveal', 'fac', { round: 1 });
    expect(r.ok).toBe(true);
    expect(r.data.session.result).toMatchObject({ totalVotes: 1, winner: 'human', notCounted: ['gone'] });
    expect(r.data.session.votes.map((v: { voterId: string }) => v.voterId)).toEqual(['fac']);
    expect(jira.userCanEdit).toHaveBeenCalledWith('KAN-1', 'gone'); // by key: Jira answers 404 for an id
    // A later read shows the same votes as the reveal did.
    const again = await call('getSession', 'fac');
    expect(again.data.session.votes.map((v: { voterId: string }) => v.voterId)).toEqual(['fac']);
  });

  it('when Jira cannot say who can edit, nothing is revealed', async () => {
    kv.map.set('tp:session:1', voting({ participantIds: ['fac', 'gone'], rev: 1 }));
    twoVotes();
    vi.mocked(jira.userCanEdit).mockRejectedValueOnce(Object.assign(new Error('x'), { status: 403 }));
    const r = await call('reveal', 'fac', { round: 1 });
    expect(r).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(stored()).toMatchObject({ state: 'VOTING', rev: 1 });
  });

  it('reveal stores the assignee as the binding executor and lowers the option to theirs', async () => {
    kv.map.set('tp:session:1', voting({ participantIds: ['fac', 'gone', 'ann'], rev: 1 }));
    kv.map.set('tp:vote:s1:1:h-ann', { voterId: 'ann', option: 'agent', modelTier: 'small', tokenBudget: 50_000, iterationLimit: 1, reviewer: 'human', round: 1, updatedAt: at });
    kv.map.set('tp:vote:s1:1:h-bob', { voterId: 'fac', option: 'hybrid', modelTier: 'small', tokenBudget: 50_000, iterationLimit: 1, reviewer: 'human', round: 1, updatedAt: at });
    vi.mocked(jira.getIssue).mockResolvedValueOnce({ fields: { assignee: { accountId: 'fac' } } } as never);
    const r = await call('reveal', 'fac', { round: 1 });
    expect(r.ok).toBe(true);
    expect(r.data.session.result.binding).toEqual({ executorId: 'fac', executorOption: 'hybrid', cappedFrom: null });
    expect(r.data.session.names).toEqual({ fac: 'Name fac', ann: 'Name ann' });
  });

  it('when Jira cannot say who the assignee is, nothing is revealed', async () => {
    kv.map.set('tp:session:1', voting({ participantIds: ['fac'], rev: 1 }));
    kv.map.set('tp:vote:s1:1:h-fac', { voterId: 'fac', option: 'human', round: 1, updatedAt: at });
    vi.mocked(jira.getIssue).mockRejectedValueOnce(Object.assign(new Error('x'), { status: 500 }));
    const r = await call('reveal', 'fac', { round: 1 });
    expect(r).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(stored()).toMatchObject({ state: 'VOTING', rev: 1 });
  });

  it('a revote of the split segments settles the rest, and a vote cannot change them', async () => {
    kv.map.set('tp:session:1', voting({ participantIds: ['fac', 'ann'], rev: 1 }));
    kv.map.set('tp:vote:s1:1:h-fac', { voterId: 'fac', option: 'agent', modelTier: 'small', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'agent', round: 1, updatedAt: at });
    kv.map.set('tp:vote:s1:1:h-ann', { voterId: 'ann', option: 'agent', modelTier: 'large', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'agent', round: 1, updatedAt: at });
    expect((await call('reveal', 'fac', { round: 1 })).ok).toBe(true);
    const r = await call('revote', 'fac', { segments: 'split' });
    expect(r.ok).toBe(true);
    expect(r.data.session.focus).toMatchObject({ open: ['modelTier'], settled: { option: 'agent', tokenBudget: 200_000, reviewer: 'agent' } });
    const v = await call('castVote', 'ann', { round: 2, option: 'human', modelTier: 'medium', tokenBudget: 1_000_000, iterationLimit: 1, reviewer: 'human' });
    expect(v.ok).toBe(true);
    expect(v.data.me.myVote).toMatchObject({ option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'agent' });
  });

  it('a revote of the split segments with nothing split is refused', async () => {
    kv.map.set('tp:session:1', voting({ participantIds: ['fac'], rev: 1 }));
    kv.map.set('tp:vote:s1:1:h-fac', { voterId: 'fac', option: 'human', storyPoints: 3, round: 1, updatedAt: at });
    expect((await call('reveal', 'fac', { round: 1 })).ok).toBe(true);
    const r = await call('revote', 'fac', { segments: 'split' });
    expect(r).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it('an expired timer on an older session reveals nothing: the facilitator reveals', async () => {
    kv.map.set('tp:session:1', voting({ participantIds: ['fac', 'gone'], timerEndsAt: '2026-01-01T00:00:00.000Z', rev: 1 }));
    twoVotes();
    const r = await call('getSession', 'fac');
    expect(r.data.session).toMatchObject({ state: 'VOTING', votedCount: 2 });
    expect(stored()).toMatchObject({ state: 'VOTING', rev: 1 });
  });
});
