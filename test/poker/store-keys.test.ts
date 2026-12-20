// Account IDs are hashed in KVS keys (CLAUDE.md). The vote value still carries the voter's ID.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const set = vi.fn();
const del = vi.fn();
vi.mock('@forge/kvs', () => ({ kvs: { set: (...a: unknown[]) => set(...a), delete: (...a: unknown[]) => del(...a) }, WhereConditions: {} }));
vi.mock('../../src/infra/store', () => ({ hashAccount: (id: string) => `h(${id})` }));

import { putVote } from '../../src/poker/store';

describe('vote keys', () => {
  beforeEach(() => {
    set.mockReset();
    del.mockReset();
  });

  it('writes the vote under a hashed key and removes the old unhashed one', async () => {
    const vote = { voterId: 'acc-1', option: 'human', round: 2, updatedAt: '2026-12-01T10:00:00.000Z' } as never;
    await putVote('s1', vote);
    expect(set).toHaveBeenCalledWith('tp:vote:s1:2:h(acc-1)', vote);
    expect(set.mock.calls[0]?.[0]).not.toContain(':acc-1');
    expect(del).toHaveBeenCalledWith('tp:vote:s1:2:acc-1');
  });
});
