// Reopen and "Cancel and clear decision" must never leave the stored decision and the session
// out of step: when the property write fails, nothing changes (fail closed).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Decision, Session } from '../../src/poker/domain/types';

const setProperty = vi.fn();
const deleteProperty = vi.fn();
const putSession = vi.fn();
const deleteSession = vi.fn();
const deleteVotes = vi.fn();
let session: Session | null = null;

const { JiraError } = vi.hoisted(() => ({
  JiraError: class JiraError extends Error {
    constructor(readonly status: number) {
      super(`status ${status}`);
    }
  },
}));

vi.mock('@forge/kvs', () => ({ kvs: { get: vi.fn(async () => undefined), set: vi.fn(), delete: vi.fn() }, WhereConditions: {}, Filter: {} }));
vi.mock('../../src/infra/jira', () => ({
  jira: {
    myPermissions: async () => ({ EDIT_ISSUES: true, ADMINISTER_PROJECTS: false, BROWSE_PROJECTS: true }),
    getIssue: async () => ({ fields: {} }),
    getProperty: async () => null,
    setProperty: (...a: unknown[]) => setProperty(...a),
    deleteProperty: (...a: unknown[]) => deleteProperty(...a),
  },
  JiraError,
}));
vi.mock('../../src/infra/store', () => ({ loadSettings: async () => ({ lanes: [] }), hashAccount: (s: string) => s }));
vi.mock('../../src/poker/store', () => ({
  getSession: async () => session,
  listVotes: async () => [],
  // Revision-checked write: the test's stored session is the one every call read.
  revOf: (x: Session | null) => (x ? (x.rev ?? 0) : null),
  replaceSession: async (next: Session, expected: number | null) => {
    await putSession(next, expected);
    return { ...next, rev: (expected ?? 0) + 1 };
  },
  deleteSession: (...a: unknown[]) => deleteSession(...a),
  deleteVotes: (...a: unknown[]) => deleteVotes(...a),
}));
vi.mock('../../src/shared/readiness', () => ({ getReadiness: async () => null, gateReadiness: async () => null }));
vi.mock('../../src/outcome/service', () => ({ laneEvidence: async () => ({ available: false, text: '' }) }));

import { registerPokerResolvers } from '../../src/poker/resolvers';

const handlers = new Map<string, (r: { payload?: unknown; context: unknown }) => Promise<any>>();
registerPokerResolvers({ define: (n: string, f: any) => handlers.set(n, f) } as never);
const ctx = { accountId: 'u1', extension: { issue: { id: '1', key: 'KAN-1' }, project: { id: '10' } } };
const call = (name: string, payload?: unknown) => handlers.get(`poker.${name}`)!({ payload, context: ctx });

const at = '2026-12-01T10:00:00.000Z';
const decision: Decision = {
  option: 'agent',
  modelTier: 'medium',
  tokenBudget: 100000,
  iterationLimit: 3,
  reviewer: 'human',
  lane: null,
  note: '',
  consensusPct: 100,
  voteCount: 1,
  round: 1,
  decidedBy: 'u1',
  decidedAt: at,
};
const decided = (): Session => ({
  id: 's1',
  issueId: '1',
  projectId: '10',
  state: 'DECIDED',
  round: 1,
  facilitatorId: 'u1',
  participantIds: ['u1'],
  timerEndsAt: null,
  revealedAt: at,
  result: null,
  decision,
  history: [],
  createdAt: at,
  updatedAt: at,
});

describe('fail closed on the decision property', () => {
  beforeEach(() => {
    session = decided();
    for (const f of [setProperty, deleteProperty, putSession, deleteSession, deleteVotes]) f.mockReset();
  });

  it('reopen stops, and keeps the session decided, when the property write fails', async () => {
    setProperty.mockRejectedValue(new JiraError(500));
    const r = await call('reopen');
    expect(r).toMatchObject({ ok: false, error: { code: 'PROPERTY_WRITE_FAILED' } });
    expect(putSession).not.toHaveBeenCalled();
  });

  it('reopen writes the property first, then the session', async () => {
    const order: string[] = [];
    setProperty.mockImplementation(async () => void order.push('property'));
    putSession.mockImplementation(async () => void order.push('session'));
    const r = await call('reopen');
    expect(r.ok).toBe(true);
    expect(order).toEqual(['property', 'session']);
    expect(setProperty.mock.calls[0]?.[3]).toMatchObject({ status: 'voting' });
  });

  it('cancel and clear keeps the session when the decision could not be cleared', async () => {
    deleteProperty.mockRejectedValue(new JiraError(500));
    const r = await call('cancel', { clearDecision: true });
    expect(r).toMatchObject({ ok: false, error: { code: 'PROPERTY_WRITE_FAILED' } });
    expect(deleteSession).not.toHaveBeenCalled();
  });

  it('cancel and clear goes ahead when the decision is already gone (404)', async () => {
    deleteProperty.mockRejectedValue(new JiraError(404));
    const r = await call('cancel', { clearDecision: true });
    expect(r.ok).toBe(true);
    expect(deleteSession).toHaveBeenCalledTimes(1);
  });

  it('cancelling a reopened session restores the decision and the DECIDED session', async () => {
    const reopenedSession: Session = {
      ...decided(),
      state: 'VOTING',
      round: 2,
      revealedAt: null,
      history: [{ round: 1, result: null, decision, at }],
    };
    session = reopenedSession;
    const r = await call('cancel', { clearDecision: false });
    expect(r.ok).toBe(true);
    expect(setProperty.mock.calls[0]?.[3]).toMatchObject({ status: 'decided' });
    expect(deleteSession).not.toHaveBeenCalled();
    expect(deleteVotes).toHaveBeenCalledWith('s1', 2);
    expect(putSession.mock.calls[0]?.[0]).toMatchObject({ state: 'DECIDED', round: 1, decision, history: [] });
    expect(r.data.session?.state).toBe('DECIDED');
  });

  it('cancelling a reopened session changes nothing when the decision could not be restored', async () => {
    session = { ...decided(), state: 'VOTING', round: 2, history: [{ round: 1, result: null, decision, at }] };
    setProperty.mockRejectedValue(new JiraError(500));
    const r = await call('cancel', { clearDecision: false });
    expect(r).toMatchObject({ ok: false, error: { code: 'PROPERTY_WRITE_FAILED' } });
    expect(deleteSession).not.toHaveBeenCalled();
    expect(putSession).not.toHaveBeenCalled();
  });
});
