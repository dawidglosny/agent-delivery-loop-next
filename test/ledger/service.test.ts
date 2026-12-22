// Runs and verdicts: the app's stored copy is the truth; a property edited through REST is not.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const kv = vi.hoisted(() => ({ map: new Map<string, unknown>() }));
const props = vi.hoisted(() => ({ map: new Map<string, unknown>(), failWrite: false, search: [] as unknown[] }));
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (k: string) => kv.map.get(k),
    set: async (k: string, v: unknown) => void kv.map.set(k, v),
    delete: async (k: string) => void kv.map.delete(k),
  },
}));
vi.mock('../../src/infra/jira', () => {
  class JiraError extends Error {
    constructor(readonly status: number) {
      super('x');
    }
  }
  return {
    JiraError,
    jira: {
      getProperty: async (_as: string, id: string, key: string) => {
        if (!props.map.has(`${id}:${key}`)) throw new JiraError(404);
        return { value: props.map.get(`${id}:${key}`) };
      },
      setProperty: vi.fn(async (_as: string, id: string, key: string, v: unknown) => {
        if (props.failWrite) throw new JiraError(500);
        props.map.set(`${id}:${key}`, v);
      }),
      search: async () => props.search,
    },
  };
});

import { adoptLedger, forgetIssue, loadTrusted, saveTrusted, trustSearch } from '../../src/ledger/service';
import { loadRuns, saveRun } from '../../src/run/service';
import { loadReviews, saveReview } from '../../src/review/service';

const run = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  decidedAt: '2026-12-20T09:00:00Z',
  status: 'completed',
  summary: 'Done',
  recordedBy: 'agent-person',
  recordedAt: '2026-12-20T10:00:00Z',
  ...over,
});
const runsProp = (...runs: unknown[]) => ({ schemaVersion: 1, runs });

beforeEach(() => {
  kv.map.clear();
  props.map.clear();
  props.failWrite = false;
  props.search = [];
});

describe('ledger service', () => {
  it('a forged property does not change what the app reads', async () => {
    await saveTrusted('runs', '1', runsProp(run()));
    props.map.set('1:next.adl.runs', runsProp(run({ recordedBy: 'someone-else' })));
    const r = await loadRuns('1');
    expect(r.ok && r.runs[0]!.recordedBy).toBe('agent-person');
  });

  it('runs written only through REST are unverified: not counted, never overwritten', async () => {
    props.map.set('1:next.adl.runs', runsProp(run()));
    expect(await loadRuns('1')).toEqual({ ok: false, unverified: true });
    expect(await saveRun('1', run({ id: 'r2' }) as never)).toBeNull();
    expect(kv.map.size).toBe(0);
  });

  it('a verdict written only through REST is unverified', async () => {
    props.map.set('1:next.adl.reviews', { schemaVersion: 1, reviews: [{ id: 'v', runId: 'r1', reviewedAt: 'x', verdict: 'approved' }] });
    expect(await loadReviews('1')).toEqual({ ok: false, unverified: true });
  });

  it('a save writes the stored copy and the JQL index; a failed index write keeps the save', async () => {
    const saved = await saveRun('1', run() as never);
    expect(saved?.runs).toHaveLength(1);
    expect(kv.map.get('adl:runs:1')).toEqual(saved);
    expect(props.map.get('1:next.adl.runs')).toEqual(saved);

    props.failWrite = true;
    const v = await saveReview('1', { id: 'v1', runId: 'r1', decidedAt: 'd', pullRequest: null, verdict: 'approved', note: '', reviewedBy: 'b', reviewedAt: 'now' });
    expect(v?.reviews).toHaveLength(1);
    expect(kv.map.get('adl:reviews:1')).toEqual(v);
    expect(await loadTrusted('reviews', '1')).toEqual(v);
  });

  it('nothing stored anywhere is no runs', async () => {
    expect(await loadRuns('1')).toEqual({ ok: true, runs: [] });
  });

  it('search results carry the trusted values', async () => {
    await saveTrusted('runs', '1', runsProp(run()));
    const forged = runsProp(run({ status: 'failed' }));
    const [a, b, c] = await trustSearch([
      { id: '1', properties: { 'next.adl.runs': forged } },
      { id: 2, properties: { 'next.adl.runs': forged } },
      { id: '3', properties: {} },
    ]);
    expect(a!.properties!['next.adl.runs']).toEqual(runsProp(run()));
    expect(b!.properties!['next.adl.runs']).toEqual({ unverified: true });
    expect(c!.properties).toEqual({});
  });

  it('adoption copies readable values once and never replaces a stored copy', async () => {
    await saveTrusted('runs', '1', runsProp(run()));
    props.search = [
      { id: '1', properties: { 'next.adl.runs': runsProp(run({ status: 'failed' })) } },
      { id: '2', properties: { 'next.adl.runs': runsProp(run()), 'next.adl.reviews': { schemaVersion: 1, reviews: [{ id: 'v', runId: 'r1', reviewedAt: 't' }] } } },
      { id: '3', properties: { 'next.adl.runs': { runs: 'garbage' } } },
    ];
    expect(await adoptLedger()).toEqual({ adopted: 2, alreadyStored: 1, unreadable: 1, truncated: false });
    expect(kv.map.get('adl:runs:1')).toEqual(runsProp(run()));
    expect((await loadRuns('2')).ok).toBe(true);
    expect((await loadReviews('2')).ok).toBe(true);
    expect(kv.map.has('adl:runs:3')).toBe(false); // unreadable: left out
  });

  it('the hand-off marker: the stored copy counts, one written only through REST does not (Pakiet C)', async () => {
    const marker = { schemaVersion: 1, decidedAt: '2026-12-20T09:00:00Z', lane: null, at: '2026-12-20T10:00:00Z', by: 'acc', via: 'marked' };
    await saveTrusted('dispatch', '1', marker);
    expect(props.map.get('1:next.adl.dispatch')).toEqual(marker); // the JQL index follows
    const forged = { ...marker, via: 'brief-comment' };
    const [a, b, c] = await trustSearch(
      [
        { id: '1', properties: { 'next.adl.dispatch': forged } },
        { id: '2', properties: { 'next.adl.dispatch': forged } },
        { id: '3', properties: {} },
      ],
      ['dispatch'],
    );
    expect(a!.properties!['next.adl.dispatch']).toEqual(marker);
    expect(b!.properties!['next.adl.dispatch']).toEqual({ unverified: true });
    expect(c!.properties).toEqual({});
    expect(await loadTrusted('dispatch', '1')).toEqual(marker);
    props.map.set('2:next.adl.dispatch', forged);
    expect(await loadTrusted('dispatch', '2')).toEqual({ unverified: true });
  });

  it('a search for runs and reviews leaves the marker alone (it was not asked for)', async () => {
    const [a] = await trustSearch([{ id: '9', properties: { 'next.adl.runs': runsProp(run()) } }]);
    expect(a!.properties).not.toHaveProperty('next.adl.dispatch');
  });

  it('adoption copies a readable marker and skips a garbled one', async () => {
    const marker = { schemaVersion: 1, decidedAt: '2026-12-20T09:00:00Z', lane: null, at: '2026-12-20T10:00:00Z', by: 'acc', via: 'marked' };
    props.search = [
      { id: '5', properties: { 'next.adl.dispatch': marker } },
      { id: '6', properties: { 'next.adl.dispatch': { via: 'marked' } } },
    ];
    expect(await adoptLedger()).toEqual({ adopted: 1, alreadyStored: 0, unreadable: 1, truncated: false });
    expect(kv.map.get('adl:dispatch:5')).toEqual(marker);
    expect(kv.map.has('adl:dispatch:6')).toBe(false);
  });

  it('forgetting a deleted work item removes its runs, verdicts and hand-off copies, and only its own', async () => {
    await saveTrusted('runs', '1', runsProp(run()));
    await saveTrusted('reviews', '1', { schemaVersion: 1, reviews: [] });
    await saveTrusted('dispatch', '1', { schemaVersion: 1 });
    await saveTrusted('runs', '2', runsProp(run()));
    await forgetIssue('1');
    expect([...kv.map.keys()]).toEqual(['adl:runs:2']);
  });
});
