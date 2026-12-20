import { describe, expect, it } from 'vitest';
import { classifyMissingScore, missingScoreNote } from '../../src/poker/domain/missing-score';
import { isEmptyWorkItem } from '../../src/aifit/engine/empty';
import { laneGuard } from '../../src/poker/domain/lanes';
import { toSessionView } from '../../src/poker/domain/view';
import type { AdfNode } from '../../src/aifit/engine/types';

const doc = (text: string): AdfNode => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] }) as AdfNode;

describe('why the AI-Fit score is missing', () => {
  it('no description and no AC: known empty, asks for both', () => {
    for (const descriptionAdf of [null, doc(''), doc('   ')]) {
      const k = classifyMissingScore({ descriptionAdf, acFieldValue: null });
      expect(k).toBe('empty');
      expect(missingScoreNote(k)).toBe('No AI-Fit score yet. Add a description and acceptance criteria first.');
    }
  });

  it('a description only: has content, says not scored yet and how to score', () => {
    const k = classifyMissingScore({ descriptionAdf: doc('Do the thing'), acFieldValue: null });
    expect(k).toBe('unscored');
    const note = missingScoreNote(k);
    expect(note).toMatch(/has not been scored yet/);
    expect(note).toMatch(/AI-Fit panel/);
    expect(note).toMatch(/"Score … unscored" button/);
    expect(note).toMatch(/Delegation board/);
  });

  it('AC only, no description: has content, so unscored', () => {
    expect(classifyMissingScore({ descriptionAdf: null, acFieldValue: 'Given x then y' })).toBe('unscored');
  });

  it('blank AC and no description: still empty', () => {
    expect(classifyMissingScore({ descriptionAdf: null, acFieldValue: '  ' })).toBe('empty');
  });

  it('agrees with the scorer for every combination', () => {
    for (const descriptionAdf of [null, doc(''), doc('x')])
      for (const acFieldValue of [null, ' ', 'ac']) {
        const c = { descriptionAdf, acFieldValue };
        expect(classifyMissingScore(c) === 'empty').toBe(isEmptyWorkItem(c));
      }
  });

  it('a work type AI-Fit skips: says so by name, never "not scored yet", and names the admin setting', () => {
    const note = missingScoreNote('notApplicable', 'Epic');
    expect(note).toBe("AI-Fit doesn't score Epic work items, so there is no score to delegate on. A Jira admin can enable the type in Agent Delivery Loop settings (Next).");
    expect(note).not.toMatch(/not been scored yet|Score … unscored/);
    expect(missingScoreNote('notApplicable')).toMatch(/^AI-Fit doesn't score this work type/);
  });

  it('could not read the work item: unknown, neutral text that does not blame the description', () => {
    const k = classifyMissingScore(null);
    expect(k).toBe('unknown');
    expect(missingScoreNote(k)).toBe('No AI-Fit score yet.');
    expect(missingScoreNote(k)).not.toMatch(/description/i);
  });
});

describe('view carries the note', () => {
  const now = '2026-12-17T10:00:00.000Z';
  const base = { session: null, votes: [], accountId: 'a', role: 'participant' as const, issueKey: 'TP-1', now };
  it('sets the note when there is no score, neutral by default', () => {
    expect(toSessionView({ ...base, readiness: null }).readinessNote).toBe('No AI-Fit score yet.');
    expect(toSessionView({ ...base, readiness: null, missing: 'unscored' }).readinessNote).toMatch(/not been scored yet/);
  });
  it('passes the work type to the note', () => {
    expect(toSessionView({ ...base, readiness: null, missing: 'notApplicable', issueType: 'Epic' }).readinessNote).toMatch(/^AI-Fit doesn't score Epic work items/);
  });
  it('a background poll with no score omits the note', () => {
    expect('readinessNote' in toSessionView({ ...base, readiness: null, skipNote: true })).toBe(false);
  });
  it('is null when there is a score', () => {
    const readiness = { score: 80, band: 'agent' as const, bandCapped: false, gapCount: 0 };
    expect(toSessionView({ ...base, readiness, missing: 'unscored' }).readinessNote).toBeNull();
  });
  it('a missing score still fails closed for an autonomous lane', () => {
    const r = laneGuard({ option: 'agent', lane: { mode: 'autonomous-run' as const }, reviewer: 'agent' as const, readiness: null });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/^No AI-Fit score/);
  });
});
