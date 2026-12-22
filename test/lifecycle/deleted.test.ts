// A deleted work item: the Task Poker session and the ledger copies are both removed, each even if the other fails.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const deleteSession = vi.fn();
const forgetIssue = vi.fn();
vi.mock('../../src/poker/resolvers', () => ({ onIssueDeleted: (id: string) => deleteSession(id) }));
vi.mock('../../src/ledger/service', () => ({ forgetIssue: (id: string) => forgetIssue(id) }));

import { cleanUpDeletedIssue } from '../../src/lifecycle/deleted';

beforeEach(() => {
  deleteSession.mockReset().mockResolvedValue(undefined);
  forgetIssue.mockReset().mockResolvedValue(undefined);
});

describe('cleanUpDeletedIssue', () => {
  it('removes the session and the ledger copies of the work item', async () => {
    expect(await cleanUpDeletedIssue('42')).toEqual({ poker: 'DELETED', ledger: 'DELETED' });
    expect(deleteSession).toHaveBeenCalledWith('42');
    expect(forgetIssue).toHaveBeenCalledWith('42');
  });

  it('still removes the ledger copies when the session delete fails', async () => {
    deleteSession.mockRejectedValue(new Error('kvs down'));
    expect(await cleanUpDeletedIssue('42')).toEqual({ poker: 'FAILED', ledger: 'DELETED' });
    expect(forgetIssue).toHaveBeenCalledWith('42');
  });

  it('still removes the session when the ledger delete fails', async () => {
    forgetIssue.mockRejectedValue(new Error('kvs down'));
    expect(await cleanUpDeletedIssue('42')).toEqual({ poker: 'DELETED', ledger: 'FAILED' });
  });
});
