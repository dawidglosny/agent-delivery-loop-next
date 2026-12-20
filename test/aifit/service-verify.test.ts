// The hand-off gates must not trust the stored next.aifit.result: anyone with Edit permission
// can write it through REST, keeping inputHash and rubricVersion and clearing the risk cap.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredResult } from '../../src/aifit/engine/types';
import { DEFAULT_SETTINGS } from '../../src/aifit/engine/settings';
import { doc, p } from './fixtures';

const getIssue = vi.fn();
const setProperty = vi.fn(async () => undefined);
vi.mock('../../src/infra/jira', () => ({
  jira: {
    getIssue: (...a: unknown[]) => getIssue(...a),
    getRemoteLinks: async () => [],
    childCount: async () => 0,
    setProperty: (...a: unknown[]) => setProperty(...(a as [])),
  },
  JiraError: class extends Error {},
}));

import { scoreForIssue } from '../../src/aifit/service';
import { withIndex } from '../../src/aifit/score-index';

const issue = (stored?: StoredResult) => ({
  id: '1',
  key: 'KAN-1',
  fields: {
    summary: 'Migrate card payments and stored tokens to the new provider',
    description: doc(p('Move payment card tokens and credentials to the new vault.')),
    labels: [],
    components: [],
    issuetype: { name: 'Story' },
    issuelinks: [],
    subtasks: [],
  },
  properties: stored ? { 'next.aifit.result': stored } : {},
});

describe('scoreForIssue verify (hand-off gates)', () => {
  let honest: StoredResult;
  let forged: StoredResult;

  beforeEach(async () => {
    getIssue.mockReset();
    setProperty.mockClear();
    getIssue.mockResolvedValue(issue());
    const first = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    if (first.status !== 'scored') throw new Error('expected a score');
    honest = first.result;
    expect(honest.score).toBeLessThan(80);
    // Forged through REST: same inputHash and rubricVersion, risk cap and domains cleared.
    forged = withIndex({
      ...honest,
      score: 100,
      band: 'agent',
      bandCapped: false,
      criteria: honest.criteria.map((c) => ({ ...c, domains: [] })),
    } as StoredResult);
    setProperty.mockClear();
  });

  it('a normal read trusts a stored result whose hash matches (the panel fast path)', async () => {
    getIssue.mockResolvedValue(issue(forged));
    const out = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'user' });
    expect(out.status === 'scored' && out.result.score).toBe(100);
  });

  it('verify recomputes, ignores the forged result and writes the real one back', async () => {
    getIssue.mockResolvedValue(issue(forged));
    const out = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'user', verify: true });
    if (out.status !== 'scored') throw new Error('expected a score');
    expect(out.result.score).toBe(honest.score);
    expect(out.result.band).toBe(honest.band);
    expect(out.result.bandCapped).toBe(honest.bandCapped);
    expect(out.result.criteria).toEqual(honest.criteria);
    expect(setProperty).toHaveBeenCalledTimes(1);
  });

  it('verify on an honest stored result does not write', async () => {
    getIssue.mockResolvedValue(issue(honest));
    const out = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'user', verify: true });
    expect(out.status === 'scored' && out.changed).toBe(false);
    expect(setProperty).not.toHaveBeenCalled();
  });
});

describe('scoredAt in the indexable form (QA H2)', () => {
  it('a result stored with milliseconds is rewritten once to the second, then left alone', async () => {
    setProperty.mockClear();
    getIssue.mockResolvedValue(issue());
    const first = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    if (first.status !== 'scored') throw new Error('expected a score');
    expect(first.result.scoredAt).toMatch(/:\d{2}Z$/);

    const old = { ...first.result, scoredAt: '2026-12-19T23:20:50.642Z' };
    getIssue.mockResolvedValue(issue(old));
    setProperty.mockClear();
    const again = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    expect(setProperty).toHaveBeenCalledTimes(1);
    expect(again.status === 'scored' && again.result.scoredAt).toMatch(/:\d{2}Z$/);

    getIssue.mockResolvedValue(issue(again.status === 'scored' ? again.result : undefined));
    setProperty.mockClear();
    await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    expect(setProperty).not.toHaveBeenCalled();
  });
});

describe('the JQL copy of the score (QA M3)', () => {
  const emptyIssue = (stored?: StoredResult) => {
    const i = issue(stored);
    return { ...i, fields: { ...i.fields, summary: 'Something', description: null } };
  };

  it('an empty work item is saved without a JQL copy, so nextAiFitScore does not find it', async () => {
    setProperty.mockClear();
    getIssue.mockResolvedValue(emptyIssue());
    const out = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    if (out.status !== 'scored') throw new Error('expected a score');
    expect(out.result.isEmpty).toBe(true);
    expect(out.result.index).toBeUndefined();
    expect((setProperty.mock.calls[0] as unknown[])[3]).not.toHaveProperty('index');
  });

  it('a work item with content gets a JQL copy equal to its score', async () => {
    getIssue.mockResolvedValue(issue());
    const out = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    if (out.status !== 'scored') throw new Error('expected a score');
    const r = out.result;
    expect(r.index).toEqual({ score: r.score, band: r.band, gapCount: r.gapCount, projectedScore: r.projectedScore });
  });

  it('a result saved before the copy still reads, and is rewritten once with it (old shape)', async () => {
    getIssue.mockResolvedValue(issue());
    const first = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    if (first.status !== 'scored') throw new Error('expected a score');
    const { index: _, ...old } = first.result;

    getIssue.mockResolvedValue(issue(old as StoredResult));
    setProperty.mockClear();
    const again = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    if (again.status !== 'scored') throw new Error('expected a score');
    expect(again.result.score).toBe(first.result.score);
    expect(again.result.index).toEqual(first.result.index);
    expect(setProperty).toHaveBeenCalledTimes(1);

    getIssue.mockResolvedValue(issue(again.result));
    setProperty.mockClear();
    await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    expect(setProperty).not.toHaveBeenCalled();
  });

  it('an empty result that still carries a copy (or the old top-level score only) loses it once', async () => {
    getIssue.mockResolvedValue(emptyIssue());
    const first = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    if (first.status !== 'scored') throw new Error('expected a score');
    const withCopy = { ...first.result, index: { score: 52, band: 'human', gapCount: 5, projectedScore: 90 } } as StoredResult;

    getIssue.mockResolvedValue(emptyIssue(withCopy));
    setProperty.mockClear();
    const again = await scoreForIssue('1', DEFAULT_SETTINGS, { as: 'app' });
    expect(setProperty).toHaveBeenCalledTimes(1);
    expect(again.status === 'scored' && again.result.index).toBeUndefined();
  });
});
