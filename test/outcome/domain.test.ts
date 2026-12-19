import { describe, expect, it } from 'vitest';
import { deliveryStats, firstTimeRightPct, nextOutcome, outcomeLine, type Outcome } from '../../src/outcome/domain';
import type { DecisionProperty } from '../../src/poker/domain/property';
import type { StoredResult } from '../../src/aifit/engine/types';
import { planJobs } from '../../src/aifit/events';
import { DEFAULT_SETTINGS } from '../../src/aifit/engine/settings';

const decision = (over: Partial<DecisionProperty> = {}): DecisionProperty => ({
  schemaVersion: 1,
  status: 'decided',
  option: 'agent',
  modelTier: 'medium',
  tokenBudget: 200000,
  iterationLimit: 5,
  reviewer: 'human',
  consensusPct: 100,
  voteCount: 3,
  round: 1,
  decidedBy: 'acc-1',
  decidedAt: '2026-12-18T08:00:00.000Z',
  note: '',
  ...over,
});
const readiness = { score: 92, band: 'agent' } as StoredResult;

const step = (prev: Outcome | null, done: boolean, now: string, d = decision()) =>
  nextOutcome(prev, { decision: d, readiness, done, now });

describe('nextOutcome', () => {
  it('tracks nothing without a final decision', () => {
    expect(nextOutcome(null, { decision: null, readiness, done: true, now: 't' })).toBeNull();
    expect(step(null, true, 't', decision({ status: 'voting' }))).toBeNull();
  });

  it('starts open with an AI-Fit snapshot when work starts', () => {
    const o = step(null, false, 't1')!;
    expect(o).toMatchObject({ state: 'open', doneCount: 0, reworkCount: 0, aiFitScore: 92, aiFitBand: 'agent', option: 'agent' });
  });

  it('counts delivery, then rework when reopened, then a second delivery', () => {
    const started = step(null, false, 't1')!;
    const done = step(started, true, 't2')!;
    expect(done).toMatchObject({ state: 'done', doneCount: 1, firstDoneAt: 't2', lastDoneAt: 't2', reworkCount: 0 });
    const reopened = step(done, false, 't3')!;
    expect(reopened).toMatchObject({ state: 'open', reworkCount: 1, doneCount: 1 });
    const again = step(reopened, true, 't4')!;
    expect(again).toMatchObject({ state: 'done', doneCount: 2, firstDoneAt: 't2', lastDoneAt: 't4', reworkCount: 1 });
  });

  it('returns the same object when the state did not move', () => {
    const started = step(null, false, 't1')!;
    expect(step(started, false, 't2')).toBe(started);
  });

  it('starts over after a new decision', () => {
    const done = step(step(null, false, 't1'), true, 't2')!;
    const next = step(done, false, 't3', decision({ decidedAt: '2026-12-19T00:00:00.000Z', option: 'human' }))!;
    expect(next).toMatchObject({ option: 'human', doneCount: 0, reworkCount: 0, state: 'open' });
  });
});

const outcome = (over: Partial<Outcome>): Outcome => ({
  ...step(null, false, 't')!,
  ...over,
});

describe('deliveryStats', () => {
  it('aggregates delivered items by option and by AI-Fit band (delegated only)', () => {
    const s = deliveryStats([
      outcome({ doneCount: 1 }),
      outcome({ doneCount: 2, reworkCount: 1, aiFitBand: 'hybrid', aiFitScore: 70 }),
      outcome({ doneCount: 1, option: 'hybrid' }),
      outcome({ doneCount: 1, option: 'human', aiFitBand: 'human' }),
      outcome({ doneCount: 0 }), // not delivered yet
    ]);
    expect(s.delivered).toBe(4);
    expect(s.reworked).toBe(1);
    expect(s.byOption).toEqual([
      { option: 'agent', delivered: 2, reworked: 1 },
      { option: 'hybrid', delivered: 1, reworked: 0 },
      { option: 'human', delivered: 1, reworked: 0 },
    ]);
    expect(s.byBand).toEqual([
      { band: 'agent', delivered: 2, reworked: 0 },
      { band: 'hybrid', delivered: 1, reworked: 1 },
    ]);
  });

  it('computes first-time-right share', () => {
    expect(firstTimeRightPct({ delivered: 4, reworked: 1 })).toBe(75);
    expect(firstTimeRightPct({ delivered: 0, reworked: 0 })).toBe(0);
    // One wording on every outcome line of the board (board review).
    expect(outcomeLine({ delivered: 8, reworked: 1 })).toBe('8 delivered · 1 reworked (13%)');
    expect(outcomeLine({ delivered: 0, reworked: 0 })).toBe('0 delivered · 0 reworked (0%)');
  });
});

describe('planJobs outcome', () => {
  it('queues an outcome job on a status change', () => {
    const plan = planJobs(
      { eventType: 'avi:jira:updated:issue', issue: { id: '10', key: 'TP-1' }, changelog: { items: [{ field: 'status' }] } },
      DEFAULT_SETTINGS,
    );
    expect(plan.jobs).toContainEqual({ kind: 'outcome', issueId: '10' });
  });
});
