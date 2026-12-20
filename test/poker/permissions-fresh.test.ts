// Reads may use the 60 s permission cache; an action that changes something always asks Jira,
// so a permission removed a moment ago stops it at once (Pakiet C).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const myPermissions = vi.fn();

vi.mock('@forge/kvs', () => ({ kvs: { get: vi.fn(async () => undefined), set: vi.fn(), delete: vi.fn() }, WhereConditions: {}, Filter: {} }));
vi.mock('../../src/infra/jira', () => ({
  jira: {
    myPermissions: (...a: unknown[]) => myPermissions(...a),
    getIssue: async () => ({ fields: {} }),
    getProperty: async () => null,
  },
  JiraError: class extends Error {},
}));
vi.mock('../../src/infra/store', () => ({ loadSettings: async () => ({ lanes: [] }), hashAccount: (s: string) => s }));
vi.mock('../../src/poker/store', () => ({ getSession: async () => null, listVotes: async () => [], revOf: () => null }));
vi.mock('../../src/shared/readiness', () => ({ getReadiness: async () => null, gateReadiness: async () => null }));
vi.mock('../../src/outcome/service', () => ({ laneEvidence: async () => ({ available: false, text: '' }) }));

import { registerPokerResolvers } from '../../src/poker/resolvers';

const handlers = new Map<string, (r: { payload?: unknown; context: unknown }) => Promise<any>>();
registerPokerResolvers({ define: (n: string, f: any) => handlers.set(n, f) } as never);
const call = (name: string, issueId: string, payload?: unknown) =>
  handlers.get(`poker.${name}`)!({ payload, context: { accountId: 'u1', extension: { issue: { id: issueId, key: 'KAN-1' }, project: { id: '10' } } } });

const all = { EDIT_ISSUES: true, ADMINISTER_PROJECTS: false, BROWSE_PROJECTS: true };
const none = { EDIT_ISSUES: false, ADMINISTER_PROJECTS: false, BROWSE_PROJECTS: false };

describe('permission checks', () => {
  beforeEach(() => myPermissions.mockReset().mockResolvedValue(all));

  it('reads reuse the cache', async () => {
    await call('getSession', '1');
    await call('getSession', '1');
    expect(myPermissions).toHaveBeenCalledTimes(1);
  });

  it('a write asks Jira again and stops when the permission is gone', async () => {
    await call('getSession', '2');
    myPermissions.mockResolvedValue(none);
    const r = await call('startSession', '2', {});
    expect(myPermissions).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });
});
