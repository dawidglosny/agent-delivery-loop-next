import { beforeEach, describe, expect, it, vi } from 'vitest';

const getIssue = vi.fn();
const getProperty = vi.fn();
vi.mock('@forge/kvs', () => ({ kvs: { get: vi.fn(async () => undefined), set: vi.fn(), delete: vi.fn(), query: vi.fn(() => ({ where: () => ({ limit: () => ({ getMany: async () => ({ results: [] }) }) }) })) }, WhereConditions: {}, Filter: {} }));
vi.mock('../../src/infra/jira', () => ({
  jira: {
    myPermissions: async () => ({ EDIT_ISSUES: true, ADMINISTER_PROJECTS: false, BROWSE_PROJECTS: true }),
    getIssue: (...a: unknown[]) => getIssue(...a),
    getProperty: (...a: unknown[]) => getProperty(...a),
  },
  JiraError: class extends Error {},
}));
vi.mock('../../src/infra/store', () => ({
  loadSettings: async () => ({ lanes: [], acFieldId: undefined }),
  hashAccount: (s: string) => s,
}));
vi.mock('../../src/poker/store', () => ({ getSession: async () => null, listVotes: async () => [], putSession: vi.fn() }));
vi.mock('../../src/shared/readiness', () => ({
  getReadiness: (...a: unknown[]) => getProperty(...a),
  gateReadiness: async () => null,
}));

import { registerPokerResolvers } from '../../src/poker/resolvers';

const handlers = new Map<string, (r: { payload?: unknown; context: unknown }) => Promise<any>>();
registerPokerResolvers({ define: (n: string, f: any) => handlers.set(n, f) } as never);
const ctx = { accountId: 'u1', extension: { issue: { id: '1', key: 'KAN-1' }, project: { id: '10' } } };
const getSession = (payload?: unknown) => handlers.get('poker.getSession')!({ payload, context: ctx });

describe('why-no-score read', () => {
  beforeEach(() => {
    getIssue.mockReset();
    getProperty.mockReset();
    getProperty.mockResolvedValue(null); // no stored score
    getIssue.mockResolvedValue({ fields: { description: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] } } });
  });

  it('a normal load reads the work item once and explains the missing score', async () => {
    const r = await getSession();
    expect(getIssue).toHaveBeenCalledTimes(1);
    expect(r.data.readinessNote).toMatch(/not been scored yet/);
  });

  it('the background poll does not read the work item and omits the note', async () => {
    const r = await getSession({ background: true });
    expect(getIssue).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    expect(r.data.readinessNote).toBeUndefined();
  });

  it('a stored empty result is known empty: no read', async () => {
    getProperty.mockResolvedValue({ score: 0, band: 'human', bandCapped: false, gapCount: 0, criteria: [], isEmpty: true });
    const r = await getSession();
    expect(getIssue).not.toHaveBeenCalled();
    expect(r.data.readinessNote).toMatch(/Add a description and acceptance criteria/);
  });

  it('the readiness summary names open blockers for the decided view (M6)', async () => {
    getProperty.mockResolvedValue({
      score: 90,
      band: 'agent',
      bandCapped: false,
      gapCount: 1,
      criteria: [],
      gaps: [{ id: 'C4.1', missing: 10, action: null, params: { keys: ['KAN-28', 'KAN-29'] } }],
    });
    const r = await getSession();
    expect(r.data.readiness.blockers).toEqual(['KAN-28', 'KAN-29']);
  });

  it('a failed read is unknown, with neutral text', async () => {
    getIssue.mockRejectedValue(new Error('boom'));
    const r = await getSession();
    expect(r.data.readinessNote).toBe('No AI-Fit score yet.');
  });
});
