// Queue consumer: what is retried, what is dropped, and that an unknown job kind is never guessed.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const searchIds = vi.fn();
const linkTypeOutward = vi.fn(async (_as: string, _name: string): Promise<string | null> => 'blocks');
const push = vi.fn();
const trackOutcome = vi.fn();

vi.mock('@forge/events', () => ({
  Queue: class {
    push = (...a: unknown[]) => push(...a);
  },
  InvocationError: class {
    constructor(readonly opts: unknown) {}
  },
  InvocationErrorCode: { FUNCTION_UPSTREAM_RATE_LIMITED: 'RATE', FUNCTION_RETRY_REQUEST: 'RETRY' },
}));
vi.mock('../../src/infra/jira', () => ({
  jira: { searchIds: (...a: unknown[]) => searchIds(...a), linkTypeOutward: (as: string, name: string) => linkTypeOutward(as, name) },
  JiraError: class JiraError extends Error {
    constructor(readonly status: number) {
      super(`status ${status}`);
    }
  },
}));
vi.mock('../../src/infra/store', () => ({ loadSettings: async () => ({ blockingLinkTypeName: 'Blocks' }) }));
vi.mock('../../src/aifit/service', () => ({ scoreForIssue: vi.fn() }));
vi.mock('../../src/outcome/service', () => ({ trackOutcome: (...a: unknown[]) => trackOutcome(...a) }));

import { jobsConsumer } from '../../src/aifit/jobs';
import { JiraError } from '../../src/infra/jira';

describe('jobsConsumer', () => {
  beforeEach(() => {
    for (const f of [searchIds, push, trackOutcome]) f.mockReset();
    linkTypeOutward.mockClear();
  });

  it('never treats an unknown job kind as a dependents job', async () => {
    const r = await jobsConsumer({ body: { kind: 'something-new', issueId: '1' } as never });
    expect(r).toBeUndefined();
    expect(searchIds).not.toHaveBeenCalled();
  });

  it('retries an error without an HTTP status (storage, network)', async () => {
    trackOutcome.mockRejectedValue(new Error('kvs down'));
    const r = await jobsConsumer({ body: { kind: 'outcome', issueId: '1' } });
    expect(r).toMatchObject({ opts: { retryAfter: 5 } });
  });

  it('drops a final Jira error and a deleted work item', async () => {
    trackOutcome.mockRejectedValue(new (JiraError as never as new (s: number) => Error)(400));
    expect(await jobsConsumer({ body: { kind: 'outcome', issueId: '1' } })).toBeUndefined();
    trackOutcome.mockRejectedValue(new (JiraError as never as new (s: number) => Error)(404));
    expect(await jobsConsumer({ body: { kind: 'outcome', issueId: '1' } })).toBeUndefined();
  });

  it('queues a rescore for each dependent', async () => {
    searchIds.mockResolvedValue(['7', '8']);
    await jobsConsumer({ body: { kind: 'dependents', issueKey: 'KAN-1' } });
    expect(push).toHaveBeenCalledWith([{ body: { kind: 'rescore', issueId: '7' } }, { body: { kind: 'rescore', issueId: '8' } }]);
  });

  it('finds dependents by the outward name of the blocking link type in settings', async () => {
    linkTypeOutward.mockResolvedValueOnce('stops "work" on');
    searchIds.mockResolvedValue([]);
    await jobsConsumer({ body: { kind: 'dependents', issueKey: 'KAN-1' } });
    expect(linkTypeOutward).toHaveBeenCalledWith('app', 'Blocks');
    expect(searchIds).toHaveBeenCalledWith('app', 'issue in linkedIssues("KAN-1", "stops \\"work\\" on")', 100);
  });

  it('queues nothing when the blocking link type does not exist', async () => {
    linkTypeOutward.mockResolvedValueOnce(null);
    await jobsConsumer({ body: { kind: 'dependents', issueKey: 'KAN-1' } });
    expect(searchIds).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
