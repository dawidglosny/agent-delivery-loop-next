// "Add criteria" appends to the description. Jira has no conditional write for it, so the resolver
// checks that nothing changed since its read, and says so when another edit landed around the write.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getIssue = vi.fn();
const setDescription = vi.fn(async () => undefined);
const descriptionEditsSince = vi.fn();
const myPermissions = vi.fn();

vi.mock('../../src/infra/jira', () => ({
  jira: {
    getIssue: (...a: unknown[]) => getIssue(...a),
    setDescription: (...a: unknown[]) => setDescription(...(a as [])),
    descriptionEditsSince: (...a: unknown[]) => descriptionEditsSince(...a),
    myPermissions: (...a: unknown[]) => myPermissions(...a),
  },
  JiraError: class extends Error {},
}));
vi.mock('../../src/infra/store', () => ({
  loadSettings: async () => (await import('../../src/aifit/engine/settings')).DEFAULT_SETTINGS,
  hashAccount: (s: string) => s,
  takeRateLimit: async () => true,
}));
vi.mock('../../src/aifit/service', () => ({
  scoreForIssue: async () => ({ status: 'scored', issueKey: 'KAN-1', result: { score: 80 }, propertyWriteFailed: false, changed: true, isEmpty: false }),
}));

import { OVERLAP_NOTICE, registerAifitResolvers } from '../../src/aifit/resolvers';

const handlers = new Map<string, (r: { payload?: unknown; context: unknown }) => Promise<any>>();
registerAifitResolvers({ define: (n: string, f: any) => handlers.set(n, f) } as never);
const ctx = { accountId: 'u1', extension: { issue: { id: '1', key: 'KAN-1' } } };
const append = () => handlers.get('aifit.appendCriteria')!({ payload: { text: '- It exports a CSV' }, context: ctx });

const desc = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Goal' }] }] };
const T0 = '2026-12-20T09:00:00.000+0000';

describe('appendCriteria against concurrent edits (Pakiet C)', () => {
  beforeEach(() => {
    getIssue.mockReset();
    setDescription.mockClear();
    descriptionEditsSince.mockReset().mockResolvedValue([T0.replace('09:00:00', '09:00:05')]);
    myPermissions.mockReset().mockResolvedValue({ EDIT_ISSUES: true });
  });

  it('appends when nothing changed since the read', async () => {
    getIssue.mockResolvedValueOnce({ fields: { description: desc, updated: T0 } }).mockResolvedValueOnce({ fields: { updated: T0 } });
    const r = await append();
    expect(r.ok).toBe(true);
    expect(r.data.notice).toBeUndefined();
    expect(setDescription).toHaveBeenCalledTimes(1);
    expect(descriptionEditsSince).toHaveBeenCalledWith('user', '1', T0);
  });

  it('writes nothing when the work item changed between the read and the write', async () => {
    getIssue
      .mockResolvedValueOnce({ fields: { description: desc, updated: T0 } })
      .mockResolvedValueOnce({ fields: { updated: '2026-12-20T09:00:01.000+0000' } });
    const r = await append();
    expect(r).toEqual({ ok: false, error: { code: 'DESCRIPTION_CONFLICT', message: 'The work item changed while saving. Nothing was added: retry.' } });
    expect(setDescription).not.toHaveBeenCalled();
  });

  it('fails closed without an updated time to compare', async () => {
    getIssue.mockResolvedValueOnce({ fields: { description: desc } }).mockResolvedValueOnce({ fields: {} });
    const r = await append();
    expect(r.ok).toBe(false);
    expect(setDescription).not.toHaveBeenCalled();
  });

  it('says so when another description edit landed around the write (never an error: a retry would duplicate)', async () => {
    getIssue.mockResolvedValueOnce({ fields: { description: desc, updated: T0 } }).mockResolvedValueOnce({ fields: { updated: T0 } });
    descriptionEditsSince.mockResolvedValue([T0.replace('09:00:00', '09:00:05'), T0.replace('09:00:00', '09:00:06')]);
    const r = await append();
    expect(r.ok).toBe(true);
    expect(r.data.notice).toBe(OVERLAP_NOTICE);
  });

  it('an unreadable changelog does not fail a saved append', async () => {
    getIssue.mockResolvedValueOnce({ fields: { description: desc, updated: T0 } }).mockResolvedValueOnce({ fields: { updated: T0 } });
    descriptionEditsSince.mockRejectedValue(new Error('403'));
    const r = await append();
    expect(r.ok).toBe(true);
    expect(r.data.notice).toBeUndefined();
  });

  it('checks Edit permission fresh for every write, not from the display cache', async () => {
    getIssue.mockResolvedValue({ fields: { description: desc, updated: T0 } });
    await append();
    myPermissions.mockResolvedValue({ EDIT_ISSUES: false });
    const r = await append();
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('FORBIDDEN');
    expect(myPermissions).toHaveBeenCalledTimes(2);
  });
});
