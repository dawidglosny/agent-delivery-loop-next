import { describe, expect, it } from 'vitest';
import { bytesOf, PROPERTY_BUDGET_BYTES, appendRun, type Run } from '../../src/run/domain';
import {
  appendReview,
  currentReview,
  latestRun,
  MAX_NOTE,
  MAX_REVIEWS,
  NO_EDIT,
  NOT_COMPLETED,
  NOT_LATEST,
  readReviews,
  reviewBlocker,
  reviewRework,
  reviewState,
  SELF_REVIEW,
  validateReview,
  type Review,
  type ReviewContext,
} from '../../src/review/domain';
import { deliveryStats, reworkSourceText, type Outcome } from '../../src/outcome/domain';

const D1 = '2026-12-01T10:00:00.000Z';
const D2 = '2026-12-05T10:00:00.000Z';

const run = (id: string, over: Partial<Run> = {}): Run => ({
  id,
  decidedAt: D1,
  lane: 'tests',
  laneMode: 'autonomous-run',
  status: 'completed',
  summary: 'Done.',
  files: [],
  pullRequest: 'https://github.com/acme/app/pull/1',
  gates: [],
  openQuestions: '',
  recordedBy: 'recorder',
  recordedAt: `2026-12-02T10:00:00.000Z`,
  ...over,
});

const review = (id: string, over: Partial<Review> = {}): Review => ({
  id,
  runId: 'r1',
  decidedAt: D1,
  pullRequest: null,
  verdict: 'approved',
  note: '',
  reviewedBy: 'reviewer',
  reviewedAt: `2026-12-03T10:00:0${id.length % 10}.000Z`,
  ...over,
});

const ctx = (over: Partial<ReviewContext> = {}): ReviewContext => ({
  decision: { option: 'agent', decidedAt: D1 },
  runs: [run('r0', { status: 'failed' }), run('r1')],
  accountId: 'reviewer',
  canEdit: true,
  id: 'v1',
  now: '2026-12-03T10:00:00.000Z',
  ...over,
});

describe('validateReview', () => {
  it('records a verdict on the latest completed run, with its pull request', () => {
    const r = validateReview({ runId: 'r1', verdict: 'approved' }, ctx());
    expect(r).toEqual({
      ok: true,
      value: {
        id: 'v1',
        runId: 'r1',
        decidedAt: D1,
        pullRequest: 'https://github.com/acme/app/pull/1',
        verdict: 'approved',
        note: '',
        reviewedBy: 'reviewer',
        reviewedAt: '2026-12-03T10:00:00.000Z',
      },
    });
  });

  it('never lets the run recorder sign off, explaining it for one-person teams', () => {
    const r = validateReview({ runId: 'r1', verdict: 'approved' }, ctx({ accountId: 'recorder' }));
    expect(r).toEqual({ ok: false, error: { code: 'FORBIDDEN', message: SELF_REVIEW } });
    expect(SELF_REVIEW).toContain('Another person with edit permission');
  });

  it('needs Edit permission', () => {
    expect(validateReview({ runId: 'r1', verdict: 'approved' }, ctx({ canEdit: false }))).toMatchObject({
      ok: false,
      error: { code: 'FORBIDDEN', message: NO_EDIT },
    });
  });

  it('reviews only the latest, completed run of an agent or hybrid decision', () => {
    expect(validateReview({ runId: 'r0', verdict: 'approved' }, ctx())).toMatchObject({ ok: false, error: { message: NOT_LATEST } });
    expect(validateReview({ runId: 'r1', verdict: 'approved' }, ctx({ runs: [run('r1', { status: 'stalled' })] }))).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', message: NOT_COMPLETED },
    });
    expect(validateReview({ runId: 'r1', verdict: 'approved' }, ctx({ decision: null })).ok).toBe(false);
    expect(validateReview({ runId: 'r1', verdict: 'approved' }, ctx({ decision: { option: 'human', decidedAt: D1 } })).ok).toBe(false);
    // A run of an earlier decision is not the current decision's run.
    expect(validateReview({ runId: 'r1', verdict: 'approved' }, ctx({ decision: { option: 'hybrid', decidedAt: D2 } }))).toMatchObject({
      ok: false,
      error: { message: NOT_LATEST },
    });
    expect(validateReview(null, ctx()).ok).toBe(false);
  });

  it('accepts two verdicts only; changes requested needs a note', () => {
    expect(validateReview({ runId: 'r1', verdict: 'rejected' }, ctx())).toMatchObject({ ok: false, error: { field: 'verdict' } });
    expect(validateReview({ runId: 'r1', verdict: 'changes-requested', note: '  ' }, ctx())).toMatchObject({
      ok: false,
      error: { field: 'note' },
    });
    expect(validateReview({ runId: 'r1', verdict: 'approved', note: 'x'.repeat(MAX_NOTE + 1) }, ctx())).toMatchObject({
      ok: false,
      error: { field: 'note' },
    });
    const r = validateReview({ runId: 'r1', verdict: 'changes-requested', note: 'Fix\r\nthe\u0007 test' }, ctx());
    expect(r).toMatchObject({ ok: true, value: { verdict: 'changes-requested', note: 'Fix\nthe test' } });
  });
});

describe('reviewBlocker', () => {
  it('gives no blocker without a run, and the reason otherwise', () => {
    expect(reviewBlocker({ run: null, accountId: 'a', canEdit: true })).toBeNull();
    expect(reviewBlocker({ run: run('r1'), accountId: 'a', canEdit: true })).toBeNull();
    expect(reviewBlocker({ run: run('r1', { status: 'failed' }), accountId: 'a', canEdit: true })).toBe(NOT_COMPLETED);
  });
});

describe('reviewState (computed, never stored)', () => {
  const runs = [run('r1')];
  it('awaits review on the latest completed run', () => {
    expect(reviewState(runs[0]!, runs, [], D1)).toMatchObject({ kind: 'awaiting', label: 'Awaiting review', appearance: 'inprogress' });
  });

  it('after Done says "Not reviewed", and the run can still be reviewed (kind stays awaiting)', () => {
    const s = reviewState(runs[0]!, runs, [], D1, true);
    expect(s).toMatchObject({ kind: 'awaiting', label: 'Not reviewed', appearance: 'default' });
    expect(s.text).toMatch(/^Moved to Done without a review sign-off/);
  });

  it('shows the latest verdict and counts superseded ones', () => {
    const reviews = [review('a', { verdict: 'changes-requested', note: 'Add a test' }), review('bb')];
    expect(reviewState(runs[0]!, runs, reviews, D1)).toMatchObject({ kind: 'approved', label: 'Approved', earlier: 1, reviewedBy: 'reviewer' });
    const cr = reviewState(runs[0]!, runs, [review('a', { verdict: 'changes-requested', note: 'Add a test' })], D1);
    expect(cr).toMatchObject({ kind: 'changes-requested', appearance: 'removed', note: 'Add a test', earlier: 0 });
  });

  it('makes an approval out of date after a newer run or a re-decide', () => {
    const two = [run('r1'), run('r2', { status: 'stalled' })];
    const s = reviewState(two[0]!, two, [review('a')], D1);
    expect(s).toMatchObject({ kind: 'out-of-date', text: expect.stringContaining('a newer run was recorded') });
    expect(reviewState(runs[0]!, runs, [review('a')], D2)).toMatchObject({ kind: 'out-of-date', text: expect.stringContaining('decision changed') });
    expect(reviewState(two[0]!, two, [], D1)).toMatchObject({ kind: 'none' });
  });

  it('has nothing to review on a run that did not complete', () => {
    const r = [run('r1', { status: 'needs-input' })];
    expect(reviewState(r[0]!, r, [], D1)).toMatchObject({ kind: 'nothing-to-review', text: 'The run did not complete.' });
  });

  it('ignores verdicts of another decision and shows unknown verdicts as not counting', () => {
    expect(reviewState(runs[0]!, runs, [review('a', { decidedAt: D2 })], D1).kind).toBe('awaiting');
    expect(reviewState(runs[0]!, runs, [review('a', { verdict: 'lgtm' })], D1)).toMatchObject({ kind: 'unknown', label: 'Unknown verdict' });
  });

  it('gives the board and Rovo the latest run state, or null', () => {
    const storedRuns = appendRun([], run('r1'));
    expect(currentReview(storedRuns, { schemaVersion: 1, reviews: [review('a')] }, D1)).toMatchObject({ kind: 'approved' });
    expect(currentReview(storedRuns, undefined, D1)).toMatchObject({ kind: 'awaiting' });
    expect(currentReview(storedRuns, 'garbled', D1)).toBeNull();
    expect(currentReview(undefined, undefined, D1)).toBeNull();
    expect(latestRun([run('r1')], null)).toBeNull();
  });
});

describe('appendReview and readReviews', () => {
  it('keeps history, at most MAX_REVIEWS, within the property budget with max-size reviews', () => {
    let reviews: Review[] = [];
    for (let i = 0; i < MAX_REVIEWS + 5; i++) {
      const p = appendReview(reviews, review(`v${i}`, { note: 'é'.repeat(MAX_NOTE), pullRequest: `https://x.org/${'p'.repeat(280)}` }));
      expect(bytesOf(p)).toBeLessThanOrEqual(PROPERTY_BUDGET_BYTES);
      reviews = p.reviews;
    }
    // Max-size reviews hit the byte budget just before the count cap; the oldest go first.
    expect(reviews.length).toBeLessThanOrEqual(MAX_REVIEWS);
    expect(reviews.length).toBeGreaterThanOrEqual(MAX_REVIEWS - 2);
    let small: Review[] = [];
    for (let i = 0; i < MAX_REVIEWS + 5; i++) small = appendReview(small, review(`s${i}`)).reviews;
    expect(small).toHaveLength(MAX_REVIEWS);
    expect(reviews.at(-1)!.id).toBe(`v${MAX_REVIEWS + 4}`);
  });

  it("replaces only the same person's retried verdict", () => {
    const mine = review('v1');
    expect(appendReview([mine], { ...mine, note: 'again' }).reviews).toHaveLength(1);
    expect(appendReview([mine], { ...mine, reviewedBy: 'someone-else' }).reviews).toHaveLength(2);
  });

  it('reads old and odd data, and refuses unreadable or newer data', () => {
    expect(readReviews(undefined)).toEqual({ ok: true, reviews: [] });
    expect(readReviews('x')).toEqual({ ok: false });
    expect(readReviews([])).toEqual({ ok: false });
    expect(readReviews({ schemaVersion: 1 })).toEqual({ ok: false });
    expect(readReviews({ schemaVersion: 2, reviews: [] })).toEqual({ ok: false });
    const stored = appendReview([], review('v1'));
    expect(readReviews(JSON.parse(JSON.stringify(stored)))).toEqual({ ok: true, reviews: stored.reviews });
    expect(readReviews({ schemaVersion: 1, reviews: [{ id: 'a', runId: 'r', reviewedAt: 't' }, { id: 'no-run' }] })).toEqual({ ok: false });
    expect(readReviews({ schemaVersion: 1, reviews: [{ id: 'a', runId: 'r', reviewedAt: 't' }, 3] })).toEqual({ ok: false });
    expect(readReviews({ schemaVersion: 1, reviews: [{ id: 'a', runId: 'r', reviewedAt: 't' }] })).toEqual({
      ok: true,
      reviews: [{ id: 'a', runId: 'r', decidedAt: '', pullRequest: null, verdict: '', note: '', reviewedBy: '', reviewedAt: 't' }],
    });
  });
});

describe('review rework in delivery outcomes', () => {
  const outcome = (over: Partial<Outcome> = {}): Outcome => ({
    schemaVersion: 1,
    decidedAt: D1,
    option: 'agent',
    modelTier: 'medium',
    reviewer: 'human',
    aiFitScore: 85,
    aiFitBand: 'agent',
    state: 'done',
    trackedAt: D1,
    firstDoneAt: D1,
    lastDoneAt: D1,
    doneCount: 1,
    reworkCount: 0,
    ...over,
  });

  it('derives review rework for the outcome decision only', () => {
    const stored = { schemaVersion: 1, reviews: [review('a', { verdict: 'changes-requested', note: 'x' })] };
    expect(reviewRework(stored, D1)).toBe(true);
    expect(reviewRework(stored, D2)).toBe(false);
    expect(reviewRework({ schemaVersion: 1, reviews: [review('a')] }, D1)).toBe(false);
    expect(reviewRework('garbled', D1)).toBe(false);
  });

  it('counts an item once when it was both reopened and had changes requested', () => {
    const s = deliveryStats([
      { outcome: outcome({ reworkCount: 1 }), reviewRework: true },
      { outcome: outcome(), reviewRework: true },
      { outcome: outcome({ reworkCount: 2 }) },
      { outcome: outcome() },
      outcome(),
    ]);
    expect(s.delivered).toBe(5);
    expect(s.reworked).toBe(3);
    expect(s.reworkSources).toEqual({ review: 2, reopened: 2 });
    expect(reworkSourceText(s.reworkSources)).toBe('(2 by review, 2 reopened)');
    expect(reworkSourceText({ review: 0, reopened: 1 })).toBe('(1 reopened)');
    expect(reworkSourceText({ review: 0, reopened: 0 })).toBe('');
  });

  it('reads old outcomes without review data as before', () => {
    const s = deliveryStats([outcome({ reworkCount: 1 }), outcome()]);
    expect(s).toMatchObject({ delivered: 2, reworked: 1, reworkSources: { review: 0, reopened: 1 } });
  });
});
