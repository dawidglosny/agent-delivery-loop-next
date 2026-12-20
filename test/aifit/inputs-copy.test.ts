import { describe, expect, it } from 'vitest';
import {
  criterionReason,
  criterionStatus,
  domainList,
  riskNote,
  gapCopy,
  projectionText,
  relativeTime,
  statusFor,
  thresholdsText,
} from '../../src/aifit/copy';
import { DEFAULT_SETTINGS, scoreIssue } from '../../src/aifit/engine';
import type { StoredResult } from '../../src/aifit/engine/types';
import { fieldText, mapIssueLinks, scoringFields, storedResult, toIssueInputs, type JiraIssue } from '../../src/aifit/inputs';
import * as F from './fixtures';

const S = { ...DEFAULT_SETTINGS, storyPointsFieldId: 'customfield_10016', acFieldId: 'customfield_10050' };

const jiraIssue: JiraIssue = {
  id: '10014',
  key: 'TP-14',
  fields: {
    summary: 'Create user registration functionality',
    description: F.F01.descriptionAdf,
    labels: ['frontend'],
    components: [{ name: 'Auth' }],
    issuetype: { name: 'Story' },
    subtasks: [],
    customfield_10016: 3,
    customfield_10050: F.doc(F.p('First'), F.p('Second')),
    issuelinks: [
      {
        id: '1',
        type: { name: 'Blocks' },
        inwardIssue: { key: 'TP-12', fields: { status: { statusCategory: { key: 'indeterminate' } } } },
      },
      { id: '2', type: { name: 'Relates' }, outwardIssue: { key: 'TP-2', fields: { status: { statusCategory: { key: 'done' } } } } },
      { id: '3', type: { name: 'Blocks' } },
    ],
  },
  properties: { 'next.aifit.result': { score: 72 } },
};

describe('Jira payload mapping', () => {
  it('requests the configured custom fields', () => {
    expect(scoringFields(S)).toContain('customfield_10016');
    expect(scoringFields(DEFAULT_SETTINGS)).not.toContain('customfield_10016');
  });

  it('maps an issue to engine inputs', () => {
    const inputs = toIssueInputs(jiraIssue, [{ object: { url: 'https://www.figma.com/design/x' } }, { object: {} }], 0, S);
    expect(inputs).toMatchObject({
      issueKey: 'TP-14',
      labels: ['frontend'],
      components: ['Auth'],
      issueTypeName: 'Story',
      storyPoints: 3,
      acFieldValue: 'First\nSecond',
      childCount: 0,
      remoteLinkUrls: ['https://www.figma.com/design/x'],
    });
    expect(inputs.issueLinks).toEqual([
      { id: '1', typeName: 'Blocks', direction: 'inward', otherKey: 'TP-12', otherStatusCategory: 'indeterminate' },
      { id: '2', typeName: 'Relates', direction: 'outward', otherKey: 'TP-2', otherStatusCategory: 'done' },
    ]);
  });

  it('handles missing fields', () => {
    const bare = toIssueInputs({ id: '1', key: 'X-1', fields: {} }, [], 2, DEFAULT_SETTINGS);
    expect(bare).toMatchObject({ summary: '', descriptionAdf: null, labels: [], components: [], storyPoints: null, acFieldValue: null });
    expect(mapIssueLinks(undefined)).toEqual([]);
    expect(toIssueInputs({ id: '1', key: 'X', fields: { customfield_10016: 'n/a' } }, [], 0, S).storyPoints).toBeNull();
  });

  it('reads custom field text from strings and ADF', () => {
    expect(fieldText('a')).toBe('a');
    expect(fieldText('  ')).toBeNull();
    expect(fieldText(null)).toBeNull();
    expect(fieldText(42)).toBeNull();
    expect(fieldText(F.doc())).toBeNull();
  });

  it('reads the stored result only when it looks valid', () => {
    expect(storedResult(jiraIssue)?.score).toBe(72);
    expect(storedResult({ ...jiraIssue, properties: { 'next.aifit.result': { foo: 1 } } })).toBeNull();
    expect(storedResult({ ...jiraIssue, properties: undefined })).toBeNull();
  });
});

describe('rubric label', () => {
  it('reads the settings and engine versions from the effective one', async () => {
    const { rubricLabel } = await import('../../src/aifit/copy');
    expect(rubricLabel(1007)).toBe('v1.7');
    expect(rubricLabel(12_013)).toBe('v12.13');
  });
});

describe('panel copy', () => {
  const r: StoredResult = { ...scoreIssue(F.F01, DEFAULT_SETTINGS), scoredAt: '2026-12-17T10:00:00Z' };

  it('AC-19: collapsed status reads "72 · Ready with gaps"', () => {
    expect(statusFor(r)).toEqual({ label: '72 · Ready with gaps', appearance: 'moved' });
    expect(statusFor(null)).toEqual({ label: 'Not scored', appearance: 'default' });
  });

  it('criterion reasons match the mockup', () => {
    const reasons = r.criteria.map(criterionReason);
    expect(reasons).toEqual([
      'None found in description',
      'Single deliverable, fits one PR',
      'Design link missing',
      'No blocking links or open questions',
      'Touches auth, human review required',
    ]);
    expect(r.criteria.map(criterionStatus)).toEqual(['fail', 'pass', 'partial', 'pass', 'partial']);
    expect(criterionReason({ id: 'C5', points: 20, max: 20, failed: [], domains: [] })).toBe('No sensitive areas detected');
    expect(criterionStatus({ id: 'C5', points: 0, max: 0, failed: [] })).toBe('pass');
    expect(criterionReason({ id: 'C3', points: 0, max: 20, failed: ['C3.1', 'C3.2', 'C3.3'] })).toBe(
      'Description too short, No technical anchor, No reference links',
    );
    expect(gapCopy({ id: 'C3.1', missing: 5, action: null, params: { n: 0 } }).title).toBe(
      'Description too short (0 words outside the acceptance criteria)',
    );
    expect(gapCopy({ id: 'C3.3', missing: 5, action: null }).description).toMatch(/"relates to"/);
  });

  it('gap copy and projection', () => {
    expect(r.gaps.map((g) => gapCopy(g).title)).toEqual(['No acceptance criteria', 'No design or Figma link']);
    expect(projectionText(r)).toBe('Fixing both raises the score to about 95 (Agent-ready)');
    expect(projectionText({ ...r, gapCount: 0 })).toBeNull();
    expect(projectionText({ ...r, gapCount: 1 })).toMatch(/^Fixing this gap/);
    expect(projectionText({ ...r, gapCount: 3 })).toMatch(/^Fixing all gaps/);
    const ids = ['C1.2', 'C1.3', 'C2.1', 'C2.2', 'C2.3', 'C3.1', 'C3.2', 'C3.3', 'C4.1', 'C4.2', 'X'];
    for (const id of ids) expect(gapCopy({ id, missing: 1, action: null, params: { terms: ['tbd'], keys: ['TP-1'], n: 3, x: 8, max: 5 } }).title).toBeTruthy();
    expect(gapCopy({ id: 'C4.1', missing: 10, action: null, params: { keys: ['TP-1', 'TP-2'] } }).title).toBe('Blocked by TP-1, TP-2');
  });

  it('domain lists and thresholds', () => {
    expect(domainList(['auth'])).toBe('auth');
    expect(domainList(['auth', 'payments', 'personal-data'])).toBe('auth, payments and personal data');
    expect(thresholdsText({ agent: 80, hybrid: 60 })).toBe('Not ready < 60 · Ready with gaps 60–79 · Agent-ready ≥ 80');
  });

  it('relative time', () => {
    const now = new Date('2026-12-17T12:00:00Z');
    expect(relativeTime('2026-12-17T11:59:30Z', now)).toBe('just now');
    expect(relativeTime('2026-12-17T11:58:00Z', now)).toBe('2 min ago');
    expect(relativeTime('2026-12-17T09:00:00Z', now)).toBe('3 h ago');
    expect(relativeTime('2026-12-13T12:00:00Z', now)).toBe('4 d ago');
    expect(relativeTime('garbage', now)).toBe('just now');
  });
});

describe('riskNote: the band cap and the lane guard, said together', () => {
  it('capped: says it cannot be Agent-ready', () => {
    expect(riskNote(['payments', 'auth', 'personal-data'], true)).toMatch(/so it can't be Agent-ready: a person reviews it\.$/);
  });
  it('below the cap: names both rules so they never look inconsistent', () => {
    const n = riskNote(['payments'], false)!;
    expect(n).toMatch(/^Touches payments\./);
    expect(n).toMatch(/capped only from 3 sensitive areas/);
    expect(n).toMatch(/autonomous lane only with a human reviewer/);
  });
  it('no sensitive areas: no note', () => {
    expect(riskNote([], false)).toBeNull();
  });
});
