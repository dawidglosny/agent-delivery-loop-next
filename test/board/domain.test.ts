import { describe, expect, it } from 'vitest';
import { DEFAULT_LANES } from '../../src/aifit/engine/lanes';
import type { StoredResult } from '../../src/aifit/engine/types';
import { toLaneRef, type LaneRef } from '../../src/poker/domain/lanes';
import { toProperty, type DecisionProperty } from '../../src/poker/domain/property';
import type { Decision } from '../../src/poker/domain/types';
import { appendRun, type Run } from '../../src/run/domain';
import { appendReview, type Review } from '../../src/review/domain';
import { toDispatch } from '../../src/dispatch/domain';
import { UNVERIFIED, UNVERIFIED_TEXT } from '../../src/ledger/domain';
import {
  buildBoard,
  COLUMN_LABEL,
  COLUMNS,
  doneDate,
  handedOffIds,
  openBlockers,
  inLandedWindow,
  REMOVED_LANE,
  NO_LANE,
  stateOf,
  SUMMARY_MAX,
  visibleColumns,
  type BoardInput,
  type Card,
} from '../../src/board/domain';

const LANES: LaneRef[] = DEFAULT_LANES.map(toLaneRef); // feature (plan-first), tests (autonomous), ui, docs
const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const D1 = '2026-12-01T10:00:00.000Z';
const D0 = '2026-11-01T10:00:00.000Z';

const decision = (over: Partial<Decision> = {}, status: 'decided' | 'voting' = 'decided'): DecisionProperty =>
  toProperty(
    {
      option: 'agent',
      modelTier: 'medium',
      tokenBudget: 200_000,
      iterationLimit: 5,
      reviewer: 'human',
      lane: 'tests',
      laneMode: 'autonomous-run',
      note: '',
      consensusPct: 100,
      voteCount: 1,
      round: 1,
      decidedBy: 'acc',
      decidedAt: D1,
      ...over,
    },
    status,
  );

const run = (id: string, over: Partial<Run> = {}): Run => ({
  id,
  decidedAt: D1,
  lane: 'tests',
  laneMode: 'autonomous-run',
  status: 'completed',
  summary: 'Done.',
  files: [],
  pullRequest: null,
  gates: [],
  openQuestions: '',
  recordedBy: 'recorder',
  recordedAt: '2026-12-10T10:00:00.000Z',
  ...over,
});
const review = (over: Partial<Review> = {}): Review => ({
  id: 'v',
  runId: 'r1',
  decidedAt: D1,
  pullRequest: null,
  verdict: 'approved',
  note: '',
  reviewedBy: 'reviewer',
  reviewedAt: '2026-12-11T10:00:00.000Z',
  ...over,
});
const runs = (...rs: Run[]) => rs.reduce((p, r) => appendRun(p.runs, r), { schemaVersion: 1, latestStatus: null, runs: [] } as ReturnType<typeof appendRun>);
const reviews = (...vs: Review[]) => vs.reduce((p, v) => appendReview(p.reviews, v), { schemaVersion: 1, reviews: [] } as ReturnType<typeof appendReview>);
const outcome = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  decidedAt: D1,
  option: 'agent',
  state: 'done',
  doneCount: 1,
  reworkCount: 0,
  firstDoneAt: '2026-12-15T10:00:00.000Z',
  lastDoneAt: '2026-12-15T10:00:00.000Z',
  ...over,
});

const input = (over: Partial<BoardInput> = {}): BoardInput => ({
  id: '1',
  key: 'KAN-1',
  summary: 'Export the report',
  done: false,
  decision: decision(),
  readiness: null,
  outcome: undefined,
  runs: undefined,
  reviews: undefined,
  dispatch: undefined,
  ...over,
});
const card = (over: Partial<BoardInput> = {}) => {
  const s = stateOf(input(over), LANES, NOW);
  if (typeof s === 'string') throw new Error(`skipped: ${s}`);
  return s;
};

describe('stateOf: which items get a card', () => {
  it('skips undecided, voting and human decisions', () => {
    expect(stateOf(input({ decision: null }), LANES, NOW)).toBe('undecided');
    expect(stateOf(input({ decision: decision({}, 'voting') }), LANES, NOW)).toBe('voting');
    expect(stateOf(input({ decision: decision({ option: 'human', lane: null, laneMode: null, reviewer: null }) }), LANES, NOW)).toBe('human');
  });
  it('skips Done items outside the Landed window, by the Done date', () => {
    expect(stateOf(input({ done: true, outcome: outcome({ lastDoneAt: '2026-11-20T10:00:00.000Z' }) }), LANES, NOW)).toBe('old');
    expect(stateOf(input({ done: true, outcome: undefined }), LANES, NOW)).toBe('old');
  });
});

describe('stateOf: columns and precedence', () => {
  it('Ready: decided, routable, nothing dispatched; says the hand-off re-checks AI-Fit', () => {
    const c = card();
    expect(c).toMatchObject({ column: 'ready', lane: 'tests', label: expect.stringContaining('Tests') });
    expect(c.reason).toContain('the AI-Fit score is checked again at hand-off');
    expect(card({ decision: decision({ lane: null, laneMode: null }) })).toMatchObject({ column: 'ready', lane: NO_LANE, reason: expect.stringContaining('no lane') });
  });

  it('tags a lane-fit mismatch and run files outside the lane, without moving the card', () => {
    const scored = { score: 90, band: 'agent', bandCapped: false, criteria: [], isEmpty: false } as unknown as StoredResult;
    const mismatch = card({ readiness: { ...scored, paths: [{ path: 'services/export/worker.ts', kind: 'code' }] } as StoredResult });
    expect(mismatch.column).toBe('ready');
    expect(mismatch.tags).toContainEqual({
      label: 'Lane fit?',
      appearance: 'moved',
      tooltip: 'May not fit the Tests lane: it only changes test files, and this work item names services/export/worker.ts.',
      explain: true,
    });
    // Unknown fit (no paths read yet) is never a tag; a fitting item gets none either.
    expect(card({ readiness: scored }).tags.some((t) => t.label === 'Lane fit?')).toBe(false);
    expect(card({ readiness: { ...scored, paths: [{ path: 'test/a.test.ts', kind: 'test' }] } as StoredResult }).tags.some((t) => t.label === 'Lane fit?')).toBe(false);

    const outside = card({ runs: runs(run('r1', { files: ['test/a.test.ts', 'src/pay.ts'] })) });
    expect(outside.column).toBe('review');
    expect(outside.tags).toContainEqual({ label: 'Outside lane', appearance: 'moved', tooltip: '1 file outside the Tests lane: src/pay.ts.', explain: true });
    const relay = card({ runs: runs(run('r1', { files: ['src/pay.ts'], source: { kind: 'delegate-relay', version: 1, tool: 'codex' } })) });
    expect(relay.tags.find((t) => t.label === 'Outside lane')?.tooltip).toContain('(the relay lists the whole working tree)');
    expect(card({ runs: runs(run('r1', { files: ['test/a.test.ts'] })) }).tags.some((t) => t.label === 'Outside lane')).toBe(false);
  });

  it('tags a Ready card that is in progress in Jira, without moving it', () => {
    const c = card({ inProgress: true });
    expect(c.column).toBe('ready');
    expect(c.tags.at(-1)).toEqual({
      label: 'In progress in Jira',
      appearance: 'inprogress',
      tooltip: 'No hand-off recorded. Mark it as dispatched if an agent has it.',
      explain: true,
    });
    expect(card({ inProgress: true, runs: runs(run('r1')) }).tags.some((t) => t.label === 'In progress in Jira')).toBe(false);
  });

  it('Dispatched only for the current decision', () => {
    const dispatch = toDispatch({ decidedAt: D1, lane: 'tests', at: '2026-12-02T10:00:00.000Z', by: 'acc', via: 'brief-comment' });
    expect(card({ dispatch })).toMatchObject({ column: 'dispatched', reason: expect.stringContaining('brief added as a comment') });
    expect(card({ dispatch: { ...dispatch, via: 'relay' } }).reason).toContain('(dispatched)');
    expect(card({ dispatch: { ...dispatch, decidedAt: D0 } }).column).toBe('ready');
  });

  it('In review: completed run awaiting review, or approved and waiting to land', () => {
    expect(card({ runs: runs(run('r1')) })).toMatchObject({ column: 'review', reason: expect.stringContaining('awaiting review') });
    const approved = card({ runs: runs(run('r1')), reviews: reviews(review()) });
    expect(approved).toMatchObject({ column: 'review', reason: expect.stringContaining('waiting for a person to land it') });
    // No score in an autonomous lane is risky (the Task Poker warning), shown as a tag only.
    expect(approved.tags.map((t) => t.label)).toEqual(['Risky', 'Run: Completed', 'Approved']);
  });

  it('Needs attention: run trouble, a blocked lane (before the run) and unreadable data', () => {
    expect(card({ runs: runs(run('r1', { status: 'stalled' })) })).toMatchObject({ column: 'attention', reason: expect.stringContaining('stalled') });
    // Autonomous lane with AI review and no score: the guard blocks it.
    const blocked = card({ decision: decision({ reviewer: 'agent' }), runs: runs(run('r1', { status: 'failed' })) });
    expect(blocked).toMatchObject({ column: 'attention', reason: expect.stringContaining('No AI-Fit score') });
    expect(blocked.tags[0]).toMatchObject({ label: 'Lane blocked' });
    expect(card({ decision: decision({ lane: 'gone' }) })).toMatchObject({ column: 'attention', lane: REMOVED_LANE });
    expect(card({ runs: 'garbled' })).toMatchObject({ column: 'attention', reason: expect.stringContaining('unreadable') });
    expect(card({ reviews: { schemaVersion: 2, reviews: [] } }).column).toBe('attention');
    expect(card({ dispatch: 'x' }).column).toBe('attention');
  });

  it('Rework: changes requested, or reopened after Done (even after an approval)', () => {
    const cr = card({ runs: runs(run('r1')), reviews: reviews(review({ verdict: 'changes-requested', note: 'x' })) });
    expect(cr).toMatchObject({ column: 'rework', reason: 'Changes requested on 2026-12-11.' });
    const reopened = card({ runs: runs(run('r1')), reviews: reviews(review()), outcome: outcome({ state: 'open', reworkCount: 1 }) });
    expect(reopened).toMatchObject({ column: 'rework', reason: 'Reopened after Done (1 time).' });
    // A reopen of an earlier decision does not count against this one.
    expect(card({ outcome: outcome({ decidedAt: D0, state: 'open', reworkCount: 2 }) }).column).toBe('ready');
    // A new completed run after changes were requested goes back to review.
    const again = card({ runs: runs(run('r1'), run('r2')), reviews: reviews(review({ verdict: 'changes-requested', note: 'x' })) });
    expect(again.column).toBe('review');
  });

  it('a blocked lane shows its tag even when precedence puts the card elsewhere', () => {
    const c = card({ decision: decision({ reviewer: 'agent' }), runs: runs(run('r1')), reviews: reviews(review({ verdict: 'changes-requested', note: 'x' })) });
    expect(c.column).toBe('rework');
    expect(c.tags[0]).toMatchObject({ label: 'Lane blocked', tooltip: expect.stringContaining('No AI-Fit score') });
  });

  it('Landed: Done in Jira wins, with the reason', () => {
    const base = { done: true, outcome: outcome() };
    expect(card(base)).toMatchObject({ column: 'landed', reason: 'Done on 2026-12-15, no run recorded.' });
    expect(card({ ...base, runs: runs(run('r1')) }).reason).toBe('Done on 2026-12-15 without review.');
    expect(card({ ...base, runs: runs(run('r1')), reviews: reviews(review()) }).reason).toBe('Done on 2026-12-15, approved by review.');
    expect(card({ ...base, runs: runs(run('r1')), reviews: reviews(review({ verdict: 'changes-requested', note: 'x' })) }).reason).toBe(
      'Done on 2026-12-15 after changes were requested.',
    );
    // Done, then re-decided: still Landed, said so.
    expect(card({ ...base, outcome: outcome({ decidedAt: D0 }) })).toMatchObject({
      column: 'landed',
      reason: 'Done on 2026-12-15, before the current decision (2026-12-01).',
    });
    // Done wins over unreadable data and blocked lanes.
    expect(card({ ...base, runs: 'garbled', decision: decision({ reviewer: 'agent' }) }).column).toBe('landed');
  });

  it('Landed without review says Not reviewed, never Awaiting review; verdict tags stay', () => {
    const base = { done: true, outcome: outcome() };
    const labels = (c: ReturnType<typeof card>) => c.tags.map((t) => t.label);
    const unreviewed = card({ ...base, runs: runs(run('r1')) });
    expect(unreviewed).toMatchObject({ column: 'landed', reason: 'Done on 2026-12-15 without review.' });
    expect(labels(unreviewed)).not.toContain('Awaiting review');
    expect(unreviewed.tags.find((t) => t.label === 'Not reviewed')).toMatchObject({
      appearance: 'default',
      tooltip: 'Done without a review sign-off on the latest run.',
    });
    expect(labels(card({ ...base, runs: runs(run('r1')), reviews: reviews(review()) }))).toContain('Approved');
    const cr = card({ ...base, runs: runs(run('r1')), reviews: reviews(review({ verdict: 'changes-requested', note: 'x' })) });
    expect(labels(cr)).toContain('Changes requested');
    expect(labels(cr)).not.toContain('Not reviewed');
    // An open item with a completed run is still awaiting review.
    const open = card({ runs: runs(run('r1')) });
    expect(open.column).toBe('review');
    expect(labels(open)).toContain('Awaiting review');
    expect(labels(open)).not.toContain('Not reviewed');
  });

  it('tags a risky item in an autonomous lane', () => {
    const readiness = { score: 85, band: 'agent', bandCapped: true, criteria: [{ id: 'risk', domains: ['payments'] }] } as never;
    const c = card({ readiness });
    expect(c.tags.some((t) => t.label === 'Risky')).toBe(true);
    expect(card({ summary: 'x'.repeat(80) }).summary).toHaveLength(80);
    expect(card({ summary: 'x'.repeat(120) }).summary).toHaveLength(SUMMARY_MAX);
  });
});

describe('stateOf: blocked work and rework on Landed (QA M6, L18)', () => {
  const blockedBy = (...keys: string[]) =>
    ({ score: 72, band: 'hybrid', bandCapped: false, criteria: [], isEmpty: false, gaps: [{ id: 'C4.1', missing: 10, params: { keys } }] }) as unknown as StoredResult;

  it('reads open blockers from the C4.1 gap, and nothing from a missing or odd score', () => {
    expect(openBlockers(blockedBy('KAN-28', 'KAN-29'))).toEqual(['KAN-28', 'KAN-29']);
    expect(openBlockers(null)).toEqual([]);
    expect(openBlockers({ gaps: [] } as unknown as StoredResult)).toEqual([]);
    expect(openBlockers({} as StoredResult)).toEqual([]);
    expect(openBlockers({ gaps: [{ id: 'C4.1', params: { keys: 'KAN-28' } }] } as unknown as StoredResult)).toEqual([]);
    expect(openBlockers({ gaps: [{ id: 'C4.1', params: { keys: ['KAN-28', 3, ''] } }] } as unknown as StoredResult)).toEqual(['KAN-28']);
  });

  it('a decided item blocked by open work waits in Needs attention, with the blockers named', () => {
    expect(card({ readiness: blockedBy('KAN-28') })).toMatchObject({
      column: 'attention',
      reason: 'Blocked by KAN-28 (open): finish the blocking work before handing off.',
      blockedBy: ['KAN-28'],
    });
    expect(card({ readiness: blockedBy('KAN-28', 'KAN-29', 'KAN-30') }).reason).toBe(
      'Blocked by KAN-28, KAN-29 and KAN-30 (open): finish the blocking work before handing off.',
    );
  });

  it('a blocked item is not counted as handed off, so Work items does not call it In delivery', () => {
    const blocked = input({ id: '1', readiness: blockedBy('KAN-28') });
    const dispatched = input({ id: '2', readiness: blockedBy('KAN-28'), dispatch: toDispatch({ at: D1, decidedAt: D1, by: 'acc', via: 'marked' }) });
    expect([...handedOffIds([blocked], LANES, NOW)]).toEqual([]);
    // Already handed off: the board keeps tracking it where it is.
    expect(stateOf(dispatched, LANES, NOW)).toMatchObject({ column: 'dispatched' });
    expect([...handedOffIds([dispatched], LANES, NOW)]).toEqual(['2']);
  });

  it('a run, a review or Done outranks a blocker', () => {
    expect(card({ readiness: blockedBy('KAN-28'), runs: runs(run('r1')) }).column).toBe('review');
    expect(card({ readiness: blockedBy('KAN-28'), done: true, outcome: outcome() }).column).toBe('landed');
  });

  it('Landed says how many times the work was reopened for this decision', () => {
    expect(card({ done: true, outcome: outcome({ reworkCount: 1 }) }).reason).toBe(
      'Done on 2026-12-15, no run recorded. Reopened after Done 1 time before this.',
    );
    expect(card({ done: true, runs: runs(run('r1')), outcome: outcome({ reworkCount: 2 }) }).reason).toBe(
      'Done on 2026-12-15 without review. Reopened after Done 2 times before this.',
    );
    expect(card({ done: true, outcome: outcome() }).reason).toBe('Done on 2026-12-15, no run recorded.');
  });
});

describe('stateOf: data with no stored copy in the app', () => {
  const tag = { label: 'Run data unverified', appearance: 'moved', tooltip: UNVERIFIED_TEXT, explain: true };
  const reason = 'Run, review or hand-off data was not recorded through the app. Check the work item.';

  it('runs, verdicts or the hand-off marker without a stored copy: Needs attention, tagged, with its own reason', () => {
    for (const over of [{ runs: UNVERIFIED }, { reviews: UNVERIFIED }, { dispatch: UNVERIFIED }] as Partial<BoardInput>[]) {
      const c = card(over);
      expect(c).toMatchObject({ column: 'attention', reason });
      expect(c.tags).toContainEqual(tag);
    }
  });

  it('unverified runs next to trusted verdicts still fail closed', () => {
    const c = card({ runs: UNVERIFIED, reviews: reviews(review()) });
    expect(c).toMatchObject({ column: 'attention', reason });
  });

  it('Done keeps Landed and shows the tag', () => {
    const c = card({ done: true, outcome: outcome(), runs: UNVERIFIED });
    expect(c.column).toBe('landed');
    expect(c.tags).toContainEqual(tag);
  });

  it('garbled data keeps the unreadable reason and no tag', () => {
    const c = card({ runs: 'garbled' });
    expect(c.reason).toContain('unreadable');
    expect(c.tags.some((t) => t.label === 'Run data unverified')).toBe(false);
  });
});

describe('Done date', () => {
  it('uses lastDoneAt, then firstDoneAt for older outcomes', () => {
    expect(doneDate(outcome())).toBe('2026-12-15T10:00:00.000Z');
    expect(doneDate(outcome({ lastDoneAt: undefined, firstDoneAt: '2026-12-14T10:00:00.000Z' }))).toBe('2026-12-14T10:00:00.000Z');
    expect(doneDate(null)).toBeNull();
    expect(doneDate({})).toBeNull();
    // Reopened and done again: the latest Done date counts.
    expect(inLandedWindow(outcome({ firstDoneAt: '2026-10-01T10:00:00.000Z', lastDoneAt: '2026-12-18T10:00:00.000Z' }), NOW)).toBe(true);
  });
});

describe('buildBoard', () => {
  it('groups by lane in settings order, caps cells and counts skipped items', () => {
    const many = Array.from({ length: 10 }, (_, k) => input({ id: `${k}`, key: `KAN-${k}` }));
    const b = buildBoard(
      [
        ...many,
        input({ id: 'f', decision: decision({ lane: 'feature', laneMode: 'plan-first' }) }),
        input({ id: 'g', decision: decision({ lane: 'gone' }) }),
        input({ id: 'n', decision: decision({ lane: null, laneMode: null }) }),
        input({ id: 'h', decision: decision({ option: 'human', lane: null, laneMode: null, reviewer: null }) }),
        input({ id: 'v', decision: decision({}, 'voting') }),
      ],
      LANES,
      NOW,
      8,
    );
    expect(b.lanes.map((l) => l.name)).toEqual(['Feature', 'Tests', 'No lane', 'Removed lane']);
    const tests = b.lanes.find((l) => l.key === 'tests')!;
    expect(tests.cells.ready.cards).toHaveLength(8);
    expect(tests.cells.ready.more).toBe(2);
    expect(b.counts).toMatchObject({ ready: 12, attention: 1 });
    expect(b.emptyLanes).toEqual(['UI', 'Docs']);
    expect(b.skipped).toEqual({ human: 1, voting: 1, undecided: 0, old: 0 });
    const c: Card = tests.cells.ready.cards[0]!;
    expect(c.key).toBe('KAN-0');
  });
});

describe('Work items and the board agree (board review)', () => {
  it('names the first column To hand off', () => {
    expect(COLUMN_LABEL.ready).toBe('To hand off');
  });

  it('handedOffIds lists open items past To hand off, not ready, landed or undecided ones', () => {
    const ready = input({ id: '1' });
    const inReview = input({ id: '2', runs: runs(run('r1')) });
    const undecided = input({ id: '3', decision: null });
    expect([...handedOffIds([ready, inReview, undecided], LANES, NOW)]).toEqual(['2']);
  });

  it('shows only columns with cards, or all six on an empty board', () => {
    const counts = Object.fromEntries(COLUMNS.map((c) => [c, 0])) as Parameters<typeof visibleColumns>[0];
    expect(visibleColumns(counts)).toEqual(COLUMNS);
    expect(visibleColumns({ ...counts, landed: 3, review: 1 })).toEqual(['review', 'landed']);
  });
});
