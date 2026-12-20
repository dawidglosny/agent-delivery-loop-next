import { describe, expect, it } from 'vitest';
import { appendToDescription, cleanTitle, CRITERIA_TEMPLATE, criteriaToAdf, validateDesignUrl } from '../../src/aifit/actions';
import { DEFAULT_SETTINGS, scoreIssue } from '../../src/aifit/engine';
import { planJobs, retryDecision } from '../../src/aifit/events';
import * as F from './fixtures';

const S = DEFAULT_SETTINGS;

describe('Add criteria (AF-FR-20)', () => {
  const filled = [
    'Acceptance criteria',
    '- Given a new visitor, when they submit a valid email and password, then an account is created',
    '- Given an address that is already registered, when the visitor submits it, then a clear message is shown',
    'Out of scope',
    '- Social login',
  ].join('\n');

  it('rejects the untouched template, empty text and text without list items', () => {
    expect(criteriaToAdf(CRITERIA_TEMPLATE)).toEqual({ ok: false, message: 'Replace the placeholders in < > first.' });
    expect(criteriaToAdf('  \n ').ok).toBe(false);
    expect(criteriaToAdf('Acceptance criteria').ok).toBe(false);
    expect(criteriaToAdf('x'.repeat(5001)).ok).toBe(false);
  });

  it('builds headings and grouped bullet lists', () => {
    const r = criteriaToAdf(filled);
    if (!r.ok) throw new Error(r.message);
    expect(r.nodes.map((n) => n.type)).toEqual(['heading', 'bulletList', 'heading', 'bulletList']);
    expect(r.nodes[1]!.content).toHaveLength(2);
  });

  it('AC-02: appending keeps the original content and raises TP-14 from 72 to 92', () => {
    const r = criteriaToAdf(filled);
    if (!r.ok) throw new Error(r.message);
    const doc = appendToDescription(F.F01.descriptionAdf, r.nodes);
    expect(doc.content!.slice(0, F.F01.descriptionAdf!.content!.length)).toEqual(F.F01.descriptionAdf!.content);
    expect(scoreIssue({ ...F.F01, descriptionAdf: doc }, S).score).toBe(92);
  });

  it('appends to an empty description', () => {
    const r = criteriaToAdf('- Works');
    if (!r.ok) throw new Error(r.message);
    expect(appendToDescription(null, r.nodes)).toMatchObject({ type: 'doc', version: 1, content: [{ type: 'bulletList' }] });
  });
});

describe('Link design (AF-FR-22, §9.2)', () => {
  it('AC-04: only https links on the design domains', () => {
    expect(validateDesignUrl('https://www.figma.com/design/abc', S.designDomains)).toEqual({ ok: true, url: 'https://www.figma.com/design/abc' });
    expect(validateDesignUrl('https://example.com/x', S.designDomains)).toEqual({ ok: false, message: 'Use a figma.com link.' });
    expect(validateDesignUrl('http://figma.com/x', S.designDomains).ok).toBe(false);
    expect(validateDesignUrl('figma.com/x', S.designDomains).ok).toBe(false);
    expect(validateDesignUrl('', S.designDomains).ok).toBe(false);
    expect(validateDesignUrl(`https://figma.com/${'a'.repeat(2001)}`, S.designDomains).ok).toBe(false);
  });

  it('cleans titles', () => {
    expect(cleanTitle('  Form\n')).toBe('Form');
    expect(cleanTitle(undefined)).toBe('Design');
  });
});

describe('event planning (AF-FR-03, AF-FR-04)', () => {
  const issue = { id: '10014', key: 'TP-14', fields: { issuetype: { name: 'Story' } } };

  it('re-scores on relevant field changes only', () => {
    expect(planJobs({ eventType: 'avi:jira:updated:issue', issue, changelog: { items: [{ fieldId: 'description' }] } }, S)).toEqual({
      jobs: [{ kind: 'rescore', issueId: '10014' }],
    });
    expect(planJobs({ eventType: 'avi:jira:updated:issue', issue, changelog: { items: [{ field: 'Component' }] } }, S).jobs).toHaveLength(1);
    // AC-07: an assignee change is skipped
    expect(planJobs({ eventType: 'avi:jira:updated:issue', issue, changelog: { items: [{ fieldId: 'assignee' }] } }, S)).toEqual({
      jobs: [],
      skipped: 'irrelevant change',
    });
  });

  it('watches the configured story points and AC fields', () => {
    const s = { ...S, storyPointsFieldId: 'customfield_10016' };
    expect(planJobs({ eventType: 'avi:jira:updated:issue', issue, changelog: { items: [{ fieldId: 'customfield_10016' }] } }, s).jobs).toHaveLength(1);
  });

  it('a status change queues the dependents check (AC-08) and the outcome, but no re-score', () => {
    expect(planJobs({ eventType: 'avi:jira:updated:issue', issue, changelog: { items: [{ fieldId: 'status' }] } }, S)).toEqual({
      jobs: [
        { kind: 'dependents', issueKey: 'TP-14' },
        { kind: 'outcome', issueId: '10014' },
      ],
    });
  });

  it('skips disabled issue types, except when the type itself changes', () => {
    const epic = { ...issue, fields: { issuetype: { name: 'Epic' } } };
    expect(planJobs({ eventType: 'avi:jira:created:issue', issue: epic }, S).skipped).toBe('type not enabled');
    expect(planJobs({ eventType: 'avi:jira:updated:issue', issue: epic, changelog: { items: [{ fieldId: 'description' }] } }, S).skipped).toBe(
      'type not enabled',
    );
    expect(planJobs({ eventType: 'avi:jira:updated:issue', issue: epic, changelog: { items: [{ fieldId: 'issuetype' }] } }, S).jobs).toHaveLength(1);
    expect(planJobs({ eventType: 'avi:jira:created:issue', issue }, S).jobs).toEqual([{ kind: 'rescore', issueId: '10014' }]);
  });

  it('issue link events re-score both ends', () => {
    expect(
      planJobs({ eventType: 'avi:jira:created:issuelink', issueLink: { sourceIssueId: 1, destinationIssueId: 2 } }, S).jobs,
    ).toEqual([
      { kind: 'rescore', issueId: '1' },
      { kind: 'rescore', issueId: '2' },
    ]);
  });

  it('issue link events: Forge sends the ids at the top level (QA H1)', () => {
    const forge = { eventType: 'avi:jira:deleted:issuelink', id: '10000', sourceIssueId: '10031', destinationIssueId: '10027', sourceProjectId: '10000' };
    expect(planJobs(forge, S).jobs).toEqual([
      { kind: 'rescore', issueId: '10031' },
      { kind: 'rescore', issueId: '10027' },
    ]);
    expect(planJobs({ eventType: 'avi:jira:created:issuelink' }, S)).toEqual({ jobs: [], skipped: 'no issue' });
  });

  it('ignores other events and events without an issue', () => {
    expect(planJobs({ eventType: 'avi:jira:deleted:issue', issue }, S).jobs).toEqual([]);
    expect(planJobs({ eventType: 'avi:jira:updated:issue' }, S).skipped).toBe('no issue');
  });

  it('retries 429 and 5xx with backoff, up to 5 attempts', () => {
    expect(retryDecision(429, 1)).toEqual({ retry: true, afterSeconds: 5 });
    expect(retryDecision(503, 3)).toEqual({ retry: true, afterSeconds: 20 });
    expect(retryDecision(503, 5).retry).toBe(false);
    expect(retryDecision(400, 1).retry).toBe(false);
    // No HTTP status (storage, network): transient, retried until the attempt limit.
    expect(retryDecision(undefined, 1)).toEqual({ retry: true, afterSeconds: 5 });
    expect(retryDecision(undefined, 5).retry).toBe(false);
    expect(retryDecision(404, 1).retry).toBe(false);
  });
});
