import { describe, expect, it } from 'vitest';
import { AIFIT_SCORED_EVENT, announceScoredAt, isScoredFor, scoredPayload, type ScoredResponse } from '../../src/frontend/scoredEvent';

const scored = (scoredAt: string, propertyWriteFailed = false): ScoredResponse => ({
  ok: true,
  data: { state: 'scored', propertyWriteFailed, result: { scoredAt } },
});

describe('AI-Fit scored event (KAN-14)', () => {
  it('is namespaced and carries only the issue ID', () => {
    expect(AIFIT_SCORED_EVENT).toBe('next.aifit.scored');
    expect(scoredPayload('10016')).toEqual({ issueId: '10016' });
  });

  it('Task Poker reacts only to its own work item', () => {
    expect(isScoredFor({ issueId: '10016' }, '10016')).toBe(true);
    expect(isScoredFor({ issueId: '10017' }, '10016')).toBe(false);
    expect(isScoredFor({ issueId: 10016 }, '10016')).toBe(false);
    expect(isScoredFor({}, '10016')).toBe(false);
    expect(isScoredFor(null, '10016')).toBe(false);
    expect(isScoredFor('10016', '10016')).toBe(false);
    expect(isScoredFor(undefined, '10016')).toBe(false);
    // Until Task Poker knows its own issue ID it ignores every event.
    expect(isScoredFor({ issueId: '10016' }, null)).toBe(false);
    expect(isScoredFor({ issueId: '' }, '')).toBe(false);
  });

  it('announces a first score and every re-score with a new scoredAt, once each', () => {
    const first = announceScoredAt(null, scored('2026-12-19T10:00:00.000Z'));
    expect(first).toBe('2026-12-19T10:00:00.000Z');
    expect(announceScoredAt(first, scored('2026-12-19T10:00:00.000Z'))).toBeNull();
    expect(announceScoredAt(first, scored('2026-12-19T10:05:00.000Z'))).toBe('2026-12-19T10:05:00.000Z');
  });

  it('stays quiet when nothing was stored or nothing was scored', () => {
    expect(announceScoredAt(null, scored('2026-12-19T10:00:00.000Z', true))).toBeNull();
    expect(announceScoredAt(null, { ok: true, data: { state: 'notApplicable' } })).toBeNull();
    expect(announceScoredAt(null, { ok: false })).toBeNull();
    expect(announceScoredAt(null, scored(''))).toBeNull();
  });
});
