import { beforeEach, describe, expect, it, vi } from 'vitest';

const kv = vi.hoisted(() => ({ store: new Map<string, unknown>(), set: vi.fn(), get: vi.fn() }));

vi.mock('@forge/kvs', () => ({
  kvs: {
    get: kv.get,
    set: kv.set,
  },
}));

import { RATE_LIMIT_TTL, hashAccount, takeRateLimit } from '../../src/infra/store';

describe('takeRateLimit', () => {
  beforeEach(() => {
    kv.store.clear();
    kv.get.mockReset().mockImplementation(async (k: string) => kv.store.get(k));
    kv.set.mockReset().mockImplementation(async (k: string, v: unknown, o?: { keyPolicy?: string }) => {
      // Like KVS: FAIL_IF_EXISTS refuses a key that is already there.
      if (o?.keyPolicy === 'FAIL_IF_EXISTS' && kv.store.has(k)) {
        throw Object.assign(new Error('exists'), { responseDetails: { status: 409 }, code: 'KEY_ALREADY_EXISTS' });
      }
      kv.store.set(k, v);
    });
  });

  it('records the attempt with a one-hour lifetime', async () => {
    const key = `run:rl:10016:${hashAccount('acc-1')}`;
    expect(await takeRateLimit(key, 10_000, 1_000)).toBe(true);
    expect(kv.set).toHaveBeenCalledWith(key, { at: 1_000 }, { ttl: { value: 1, unit: 'HOURS' } });
    expect(RATE_LIMIT_TTL).toEqual({ value: 1, unit: 'HOURS' });
  });

  it('refuses a second attempt inside the window and allows one after it', async () => {
    expect(await takeRateLimit('k', 10_000, 1_000)).toBe(true);
    const writes = kv.set.mock.calls.length;
    expect(await takeRateLimit('k', 10_000, 5_000)).toBe(false);
    expect(kv.set).toHaveBeenCalledTimes(writes);
    expect(await takeRateLimit('k', 10_000, 11_000)).toBe(true);
  });

  it('lets only one of several simultaneous attempts through (Pakiet C)', async () => {
    // All read "no attempt yet" before any of them writes: the window claim decides.
    const results = await Promise.all([1, 2, 3, 4].map(() => takeRateLimit('k', 10_000, 1_000)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(kv.set).toHaveBeenCalledWith('k:w0', { at: 1_000 }, { ttl: { value: 1, unit: 'HOURS' }, keyPolicy: 'FAIL_IF_EXISTS' });
  });

  it('a storage failure other than "exists" is not read as "already taken"', async () => {
    kv.set.mockRejectedValueOnce(Object.assign(new Error('boom'), { responseDetails: { status: 500 }, code: 'INTERNAL' }));
    await expect(takeRateLimit('k', 10_000, 1_000)).rejects.toThrow('boom');
  });

  it('keeps the account ID out of the key', () => {
    const h = hashAccount('557058:abc-def');
    expect(h).toMatch(/^[0-9a-f]{16}$/);
    expect(h).not.toContain('557058');
  });
});

