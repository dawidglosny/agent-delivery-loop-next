import { describe, expect, it } from 'vitest';
import { deliveryStats, firstTimeRightPct, nextOutcome, outcomeFromHistory, outcomeLine, type Outcome } from '../../src/outcome/domain';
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
  decidedAt: '2026-12-18T08:00:00Z',
  note: '',
  ...over,
});
const readiness = { score: 92, band: 'agent' } as StoredResult;

const step = (prev: Outcome | null, done: boolean, now: string, d = decision()) =>
  nextOutcome(prev, { decision: d, readiness, done, now });

describe('outcomeFromHistory', () => {
  const at = (h: number) => `2026-12-18T${String(h).padStart(2, '0')}:00:00.000Z`;
  /** Done dates are stored to the second, as Jira's date index reads them. */
  const day = (h: number) => at(h).replace('.000Z', 'Z');
  const build = (changes: { at: string; toDone: boolean }[], prev: Outcome | null = null) =>
    outcomeFromHistory(prev, { decision: decision(), readiness, changes, now: at(23) });

  it('counts a quick Done → In Progress even when every job reads the later status', () => {
    const o = build([
      { at: at(10), toDone: true },
      { at: at(11), toDone: false },
    ]);
    expect(o).toMatchObject({ state: 'open', doneCount: 1, reworkCount: 1, firstDoneAt: day(10), lastDoneAt: day(10) });
  });

  it('gives the same outcome for the same history, in any order and any number of runs', () => {
    const changes = [
      { at: at(10), toDone: true },
      { at: at(12), toDone: false },
      { at: at(14), toDone: true },
    ];
    const once = build(changes);
    expect(build([...changes].reverse())).toEqual(once);
    expect(build(changes, once)).toEqual(once);
    expect(once).toMatchObject({ state: 'done', doneCount: 2, reworkCount: 1, firstDoneAt: day(10), lastDoneAt: day(14) });
  });

  it('ignores changes before the decision and moves between two open statuses', () => {
    const o = build([
      { at: at(6), toDone: true },
      { at: at(7), toDone: false },
      { at: at(9), toDone: false },
    ]);
    expect(o).toMatchObject({ state: 'open', doneCount: 0, reworkCount: 0, firstDoneAt: null });
  });

  it('keeps the tracking fields of the same decision and starts over for a new one', () => {
    const prev = { ...build([{ at: at(10), toDone: true }])!, aiFitScore: 61, trackedAt: at(9) };
    expect(build([{ at: at(10), toDone: true }], prev)).toMatchObject({ aiFitScore: 61, trackedAt: at(9), doneCount: 1 });
    const fresh = outcomeFromHistory(prev, { decision: decision({ decidedAt: at(20) }), readiness, changes: [{ at: at(10), toDone: true }], now: at(23) });
    expect(fresh).toMatchObject({ decidedAt: at(20), aiFitScore: 92, doneCount: 0, trackedAt: at(23) });
  });

  it('tracks nothing without a final decision', () => {
    expect(outcomeFromHistory(null, { decision: null, readiness, changes: [], now: at(1) })).toBeNull();
  });
});

describe('nextOutcome', () => {
  it('tracks nothing without a final decision', () => {
    expect(nextOutcome(null, { decision: null, readiness, done: true, now: 't' })).toBeNull();
    expect(step(null, true, 't', decision({ status: 'voting' }))).toBeNull();
  });

  it('starts open with an AI-Fit snapshot when work starts', () => {
    const o = step(null, false, 't1')!;
    expect(o).toMatchObject({ state: 'open', doneCount: 0, reworkCount: 0, aiFitScore: 92, aiFitBand: 'agent', option: 'agent' });
  });

  it('an empty work item has no AI-Fit snapshot (QA M3)', () => {
    const o = nextOutcome(null, { decision: decision(), readiness: { ...readiness, isEmpty: true }, done: false, now: 't1' })!;
    expect(o).toMatchObject({ aiFitScore: null, aiFitBand: null });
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
    const next = step(done, false, 't3', decision({ decidedAt: '2026-12-19T00:00:00Z', option: 'human' }))!;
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
