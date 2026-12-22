import { describe, expect, it } from 'vitest';
import { DEMO_ITEMS, pickType } from '../../src/admin/demo';
import { DEFAULT_SETTINGS, scoreIssue } from '../../src/aifit/engine';
import type { IssueInputs } from '../../src/aifit/engine/types';
import { laneFit } from '../../src/poker/domain/fit';

const inputs = (i: (typeof DEMO_ITEMS)[number]): IssueInputs => ({
  issueKey: `DEMO-${i.ref}`,
  summary: i.summary,
  descriptionAdf: i.description,
  labels: i.labels,
  components: [],
  issueTypeName: i.type,
  storyPoints: null,
  acFieldValue: null,
  childCount: 0,
  issueLinks: (i.blockedBy ?? []).map((ref, n) => ({
    id: String(n),
    typeName: 'Blocks',
    direction: 'inward' as const,
    otherKey: `DEMO-${ref}`,
    otherStatusCategory: 'new',
  })),
  remoteLinkUrls: i.designUrl ? [i.designUrl] : [],
});

describe('demo work items (IA-FR-23)', () => {
  it.each(DEMO_ITEMS.map((i) => [i.ref, i] as const))('%s lands in its intended band', (_ref, item) => {
    const r = scoreIssue(inputs(item), DEFAULT_SETTINGS);
    expect({ band: r.band, capped: r.bandCapped }).toEqual({ band: item.expect, capped: item.expectCapped ?? false });
  });

  it('covers all three bands', () => {
    expect(new Set(DEMO_ITEMS.map((i) => i.expect))).toEqual(new Set(['agent', 'hybrid', 'human']));
  });

  it('has a clear fit for each lane kind: Tests, Docs and UI', () => {
    const fit = (ref: string, kind: 'tests' | 'docs' | 'ui') => {
      const item = DEMO_ITEMS.find((i) => i.ref === ref)!;
      return laneFit({ name: kind, kind }, scoreIssue(inputs(item), DEFAULT_SETTINGS)).status;
    };
    expect(fit('tests', 'tests')).toBe('fits');
    expect(fit('docs', 'docs')).toBe('fits');
    expect(fit('meter', 'ui')).toBe('fits');
    // The Task Poker walkthrough relies on this one warning in the Tests lane.
    expect(fit('retry', 'tests')).toBe('mismatch');
  });

  it('picks issue types with fallbacks', () => {
    expect(pickType('Bug', ['Task', 'Epic'])).toBe('Task');
    expect(pickType('Story', ['Story', 'Task'])).toBe('Story');
    expect(pickType('Story', ['Epic'])).toBeNull();
  });
});
