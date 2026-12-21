import { beforeEach, describe, expect, it, vi } from 'vitest';

const { jira, enqueue } = vi.hoisted(() => ({
  jira: { projectIssueTypes: vi.fn(), createIssue: vi.fn(), addRemoteLink: vi.fn(), createIssueLink: vi.fn() },
  enqueue: vi.fn(),
}));
vi.mock('../../src/infra/jira', () => ({ jira }));
vi.mock('../../src/aifit/jobs', () => ({ enqueue }));

import { createDemoItems, demoJql } from '../../src/admin/demo-service';
import { DEMO_ITEMS } from '../../src/admin/demo';

describe('createDemoItems', () => {
  beforeEach(() => vi.resetAllMocks());

  it('creates every demo item, links blockers and queues scoring', async () => {
    jira.projectIssueTypes.mockResolvedValue([{ id: '1', name: 'Task' }, { id: '2', name: 'Story' }, { id: '3', name: 'Bug' }]);
    let n = 0;
    jira.createIssue.mockImplementation(async () => ({ id: String(++n), key: `KAN-${n}` }));
    jira.addRemoteLink.mockResolvedValue(undefined);
    jira.createIssueLink.mockResolvedValue(undefined);
    const r = await createDemoItems('KAN');
    expect(r).toEqual({ ok: true, keys: DEMO_ITEMS.map((_, i) => `KAN-${i + 1}`) });
    expect(enqueue).toHaveBeenCalledWith(DEMO_ITEMS.map((_, i) => ({ kind: 'rescore', issueId: String(i + 1) })));
    expect(jira.createIssueLink).toHaveBeenCalledTimes(DEMO_ITEMS.reduce((a, i) => a + (i.blockedBy?.length ?? 0), 0));
  });

  it('writes nothing when the project has no fitting work type', async () => {
    jira.projectIssueTypes.mockResolvedValue([{ id: '1', name: 'Epic' }]);
    expect(await createDemoItems('KAN')).toEqual({ ok: false, reason: 'NO_TYPE' });
    expect(jira.createIssue).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('demoJql', () => {
  it('finds the demo label in one project', () => {
    expect(demoJql('KAN')).toBe('project = "KAN" AND labels = demo-adl ORDER BY created ASC');
  });
});
