import { describe, expect, it } from 'vitest';
import {
  appendRun,
  bytesOf,
  claimId,
  lastRun,
  latestRunText,
  matchGate,
  MAX_EVIDENCE,
  MAX_FILE_CHARS,
  MAX_FILES,
  MAX_QUESTIONS,
  MAX_RUNS,
  MAX_SUMMARY,
  NOT_REPORTED,
  parseFiles,
  parsePullRequest,
  parseReport,
  PROPERTY_BUDGET_BYTES,
  readRuns,
  RUN_BUDGET_BYTES,
  runsView,
  toRunView,
  validateRun,
  type Run,
  type RunContext,
} from '../../src/run/domain';

const GATES = ['npm test passes', 'Typecheck is clean', 'Lint has no issues'];
const decision = { option: 'agent', decidedAt: '2026-12-01T10:00:00.000Z', lane: 'tests', laneMode: 'autonomous-run' as const };
const ctx = (over: Partial<RunContext> = {}): RunContext => ({
  decision,
  laneGates: GATES,
  id: 'run-1',
  recordedBy: 'acc-1',
  recordedAt: '2026-12-02T10:00:00.000Z',
  ...over,
});
const input = (over: Record<string, unknown> = {}) => ({
  status: 'completed',
  summary: 'Added tests for the CSV export.',
  files: 'test/export.test.ts\nsrc/export.ts',
  pullRequest: 'https://github.com/acme/app/pull/12',
  gates: [{ name: 'npm test', result: 'pass', evidence: '12 passed' }],
  openQuestions: 'none',
  ...over,
});
const valid = (over: Record<string, unknown> = {}, c: Partial<RunContext> = {}) => {
  const r = validateRun(input(over), ctx(c));
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

describe('validateRun', () => {
  it('stores a valid run against the decision, with every lane gate', () => {
    const { run, droppedGates } = valid();
    expect(run).toMatchObject({
      id: 'run-1',
      decidedAt: decision.decidedAt,
      lane: 'tests',
      laneMode: 'autonomous-run',
      status: 'completed',
      files: ['test/export.test.ts', 'src/export.ts'],
      pullRequest: 'https://github.com/acme/app/pull/12',
      openQuestions: '',
      recordedBy: 'acc-1',
    });
    expect(run.gates).toEqual([
      { name: 'npm test passes', result: 'pass', evidence: '12 passed' },
      { name: 'Typecheck is clean', result: 'not-reported', evidence: '' },
      { name: 'Lint has no issues', result: 'not-reported', evidence: '' },
    ]);
    expect(droppedGates).toEqual([]);
  });

  it('needs an agent or hybrid decision', () => {
    expect(validateRun(input(), ctx({ decision: null })).ok).toBe(false);
    const human = validateRun(input(), ctx({ decision: { ...decision, option: 'human' } }));
    expect(human).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: expect.stringContaining('Finalize') } });
    expect(valid({}, { decision: { ...decision, option: 'hybrid' } }).run.status).toBe('completed');
  });

  it('accepts only the report statuses', () => {
    for (const s of ['completed', 'failed', 'timeout', 'stalled', 'needs-input']) expect(valid({ status: s }).run.status).toBe(s);
    for (const s of ['done', '', undefined, 3]) {
      expect(validateRun(input({ status: s }), ctx())).toMatchObject({ ok: false, error: { field: 'status' } });
    }
  });

  it('caps the text fields', () => {
    expect(validateRun(input({ summary: '' }), ctx())).toMatchObject({ ok: false, error: { field: 'summary' } });
    expect(validateRun(input({ summary: 'none' }), ctx())).toMatchObject({ ok: false, error: { field: 'summary' } });
    expect(validateRun(input({ summary: 'x'.repeat(MAX_SUMMARY + 1) }), ctx())).toMatchObject({ ok: false, error: { field: 'summary' } });
    expect(validateRun(input({ openQuestions: 'x'.repeat(MAX_QUESTIONS + 1) }), ctx())).toMatchObject({
      ok: false,
      error: { field: 'openQuestions' },
    });
    const long = [{ name: 'npm test', result: 'pass', evidence: 'x'.repeat(MAX_EVIDENCE + 1) }];
    expect(validateRun(input({ gates: long }), ctx())).toMatchObject({ ok: false, error: { field: 'gates' } });
  });

  it('cleans control characters and keeps line breaks', () => {
    const { run } = valid({ summary: 'Line one\r\nLine\u0007 two', openQuestions: 'Which locale?' });
    expect(run.summary).toBe('Line one\nLine two');
    expect(run.openQuestions).toBe('Which locale?');
  });

  it('reports gates that are not in the lane and stores only lane gates', () => {
    const { run, droppedGates } = valid({
      gates: [
        { name: 'npm test', result: 'fail', evidence: '2 failed' },
        { name: 'Deploy to prod', result: 'pass' },
        { name: 'npm test passes', result: 'pass' },
        { name: 'typecheck is clean', result: 'weird' },
        null,
        { name: '' },
      ],
    });
    expect(droppedGates).toEqual(['Deploy to prod']);
    expect(run.gates.map((g) => [g.name, g.result])).toEqual([
      ['npm test passes', 'fail'],
      ['Typecheck is clean', 'not-reported'],
      ['Lint has no issues', 'not-reported'],
    ]);
  });

  it('stores no gates without a lane', () => {
    const { run, droppedGates } = valid({}, { laneGates: [], decision: { ...decision, lane: null, laneMode: null } });
    expect(run.gates).toEqual([]);
    expect(run.lane).toBeNull();
    expect(droppedGates).toEqual(['npm test']);
  });

  it('refuses a run larger than the per-run byte budget and names the field', () => {
    // Character caps pass, but 3-byte characters push the files list over the budget.
    const files = Array.from({ length: MAX_FILES }, (_, i) => `${i}`.padEnd(MAX_FILE_CHARS, '界'));
    const r = validateRun(input({ files, summary: '界'.repeat(MAX_SUMMARY) }), ctx());
    expect(r).toMatchObject({ ok: false, error: { field: 'files', message: expect.stringContaining('Shorten the files list') } });
  });
});

describe('parsePullRequest', () => {
  it('accepts https links only', () => {
    expect(parsePullRequest('')).toEqual({ ok: true, value: null });
    expect(parsePullRequest(' https://github.com/a/b/pull/1 ')).toEqual({ ok: true, value: 'https://github.com/a/b/pull/1' });
    for (const bad of [
      'http://github.com/a/b/pull/1',
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'github.com/a/b/pull/1',
      'https://user:pw@github.com/x',
      'https://github.com/a b',
      `https://github.com/${'x'.repeat(300)}`,
      'https://',
    ]) {
      expect(parsePullRequest(bad)).toMatchObject({ ok: false, error: { field: 'pullRequest' } });
    }
  });
});

describe('parseFiles', () => {
  it('splits, trims, dedupes and skips "none"', () => {
    expect(parseFiles('- `a.ts`\n\n* b.ts\na.ts\nnone')).toEqual({ ok: true, value: ['a.ts', 'b.ts'] });
    expect(parseFiles(['a.ts', ' a.ts ', 3])).toEqual({ ok: true, value: ['a.ts'] });
  });
  it('caps count and length', () => {
    expect(parseFiles(Array.from({ length: MAX_FILES + 1 }, (_, i) => `f${i}`)).ok).toBe(false);
    expect(parseFiles(Array.from({ length: MAX_FILES }, (_, i) => `f${i}`)).ok).toBe(true);
    expect(parseFiles('x'.repeat(MAX_FILE_CHARS + 1)).ok).toBe(false);
  });
});

describe('matchGate', () => {
  it('matches the same text or a containing one', () => {
    expect(matchGate('NPM TEST PASSES', GATES)).toBe('npm test passes');
    expect(matchGate('typecheck', GATES)).toBe('Typecheck is clean');
    expect(matchGate('deploy', GATES)).toBeNull();
    expect(matchGate('x', GATES)).toBeNull();
  });
});

const run = (i: number, over: Partial<Run> = {}): Run => ({
  ...valid().run,
  id: `run-${i}`,
  recordedAt: `2026-12-02T10:00:${String(i).padStart(2, '0')}.000Z`,
  ...over,
});

/** A run at every character cap, with multi-byte text, just under the per-run budget. */
function maxRun(i: number): Run {
  const r = run(i, {
    summary: 'é'.repeat(MAX_SUMMARY),
    files: Array.from({ length: MAX_FILES }, (_, k) => `${k}`.padEnd(MAX_FILE_CHARS, 'f')),
    openQuestions: 'é'.repeat(MAX_QUESTIONS),
    gates: Array.from({ length: 10 }, (_, k) => ({ name: `${k}`.padEnd(80, 'g'), result: 'pass' as const, evidence: 'é'.repeat(MAX_EVIDENCE) })),
  });
  expect(bytesOf(r)).toBeLessThanOrEqual(RUN_BUDGET_BYTES);
  return r;
}

describe('appendRun', () => {
  it('keeps the newest runs, at most MAX_RUNS', () => {
    let runs: Run[] = [];
    for (let i = 1; i <= MAX_RUNS + 3; i++) runs = appendRun(runs, run(i)).runs;
    expect(runs).toHaveLength(MAX_RUNS);
    expect(runs[0]!.id).toBe('run-4');
    const p = appendRun(runs, run(99, { status: 'stalled' }));
    expect(p).toMatchObject({ schemaVersion: 1, latestStatus: 'stalled' });
  });

  it('replaces a run with the same id (a retried save)', () => {
    const p = appendRun([run(1), run(2)], run(1, { status: 'failed' }));
    expect(p.runs.map((r) => [r.id, r.status])).toEqual([
      ['run-2', 'completed'],
      ['run-1', 'failed'],
    ]);
  });

  it("never replaces another person's run with the same id", () => {
    const mine = run(1);
    const theirs = run(1, { recordedBy: 'acc-2', status: 'failed' });
    const claimed = claimId([mine], theirs, 'fresh-id');
    expect(claimed).toMatchObject({ id: 'fresh-id', recordedBy: 'acc-2' });
    expect(claimId([mine], run(1, { status: 'stalled' }), 'fresh-id').id).toBe('run-1');
    expect(appendRun([mine], claimed).runs.map((r) => [r.id, r.recordedBy])).toEqual([
      ['run-1', 'acc-1'],
      ['fresh-id', 'acc-2'],
    ]);
    // Even without claimId, appendRun keeps the other person's run.
    expect(appendRun([mine], theirs).runs).toHaveLength(2);
  });

  it('never rewrites a run that already has a verdict: the save becomes a new run', () => {
    const mine = run(1);
    const edited = run(1, { summary: 'changed after approval' });
    const claimed = claimId([mine], edited, 'fresh-id', new Set(['run-1']));
    expect(claimed.id).toBe('fresh-id');
    expect(appendRun([mine], claimed).runs.map((r) => r.id)).toEqual(['run-1', 'fresh-id']);
    // Verdicts on other runs do not lock this one.
    expect(claimId([mine], edited, 'fresh-id', new Set(['run-9'])).id).toBe('run-1');
  });

  it('locks every stored run when the verdicts could not be read (fail closed)', () => {
    expect(claimId([run(1)], run(1, { status: 'failed' }), 'fresh-id', null).id).toBe('fresh-id');
    // A brand-new id is still saved as is.
    expect(claimId([run(1)], run(2), 'fresh-id', null).id).toBe('run-2');
  });

  it('drops the oldest runs until maximum-size runs fit the property budget', () => {
    let runs: Run[] = [];
    for (let i = 1; i <= MAX_RUNS; i++) {
      const p = appendRun(runs, maxRun(i));
      expect(bytesOf(p)).toBeLessThanOrEqual(PROPERTY_BUDGET_BYTES);
      expect(p.runs.at(-1)!.id).toBe(`run-${i}`);
      runs = p.runs;
    }
    expect(runs.length).toBeGreaterThanOrEqual(2);
    expect(runs.length).toBeLessThan(MAX_RUNS);
  });
});

describe('readRuns (stored data)', () => {
  it('reads a missing property as no runs', () => {
    expect(readRuns(undefined)).toEqual({ ok: true, runs: [] });
    expect(readRuns(null)).toEqual({ ok: true, runs: [] });
  });

  it('refuses unreadable or newer data so it is never overwritten', () => {
    expect(readRuns('x')).toEqual({ ok: false });
    expect(readRuns([])).toEqual({ ok: false });
    expect(readRuns({ schemaVersion: 1 })).toEqual({ ok: false });
    expect(readRuns({ schemaVersion: 2, runs: [] })).toEqual({ ok: false });
  });

  it('round-trips a stored property and tolerates unknown statuses and missing fields', () => {
    const stored = appendRun([], run(1));
    expect(readRuns(JSON.parse(JSON.stringify(stored)))).toEqual({ ok: true, runs: stored.runs });
    const odd = readRuns({
      schemaVersion: 1,
      runs: [{ id: 'a', recordedAt: 't', status: 'paused', gates: [{ name: 'g' }, { result: 'pass' }], files: ['a', 1] }],
    });
    // An entry without an id or time, or not an object, makes the value unreadable: a save would drop it.
    expect(readRuns({ schemaVersion: 1, runs: [{ id: 'a', recordedAt: 't' }, { id: 'no-date' }] })).toEqual({ ok: false });
    expect(readRuns({ schemaVersion: 1, runs: [{ id: 'a', recordedAt: 't' }, 5] })).toEqual({ ok: false });
    expect(odd).toEqual({
      ok: true,
      runs: [
        {
          id: 'a',
          decidedAt: '',
          lane: null,
          laneMode: null,
          status: 'paused',
          summary: '',
          files: ['a'],
          pullRequest: null,
          gates: [{ name: 'g', result: 'not-reported', evidence: '' }],
          openQuestions: '',
          recordedBy: '',
          recordedAt: 't',
        },
      ],
    });
  });
});

describe('views', () => {
  it('shows the current decision newest first and counts earlier ones', () => {
    const runs = [run(1, { decidedAt: 'old' }), run(2), run(3, { status: 'needs-input' })];
    const v = runsView(runs, decision.decidedAt);
    expect(v.current.map((r) => r.id)).toEqual(['run-3', 'run-2']);
    expect(v.current[0]).toMatchObject({ statusLabel: 'Needs input', appearance: 'inprogress' });
    expect(v.earlierText).toBe('1 run for an earlier decision');
    expect(runsView(runs, null)).toMatchObject({ current: [], earlierText: '3 runs for an earlier decision' });
    expect(runsView([], decision.decidedAt)).toEqual({ current: [], earlierCount: 0, earlierText: null });
  });

  it('says what is missing and never shows an unreported gate as passed', () => {
    const v = toRunView(run(1, { summary: '', files: [], pullRequest: null, openQuestions: '', status: 'paused' }));
    expect(v).toMatchObject({ statusLabel: 'Unknown status', appearance: 'default', summary: NOT_REPORTED, filesText: NOT_REPORTED, openQuestions: null });
    expect(v.gates.map((g) => g.text)).toEqual(['pass · 12 passed', 'not reported', 'not reported']);
    const many = toRunView(run(2, { files: Array.from({ length: 13 }, (_, i) => `f${i}`) }));
    expect(many).toMatchObject({ moreFiles: 3, filesText: null });
    expect(many.files).toHaveLength(10);
    const failed = toRunView(run(3, { gates: [{ name: 'g', result: 'fail', evidence: '' }] }));
    expect(failed.gates).toEqual([{ name: 'g', text: 'fail', failed: true }]);
  });

  it('gives the board the latest run of the current decision', () => {
    expect(lastRun([run(1), run(2, { status: 'stalled' })], decision.decidedAt)).toEqual({ status: 'stalled', label: 'Stalled', appearance: 'moved' });
    expect(lastRun([run(1, { decidedAt: 'old' })], decision.decidedAt)).toBeNull();
    expect(lastRun([run(1)], null)).toBeNull();
  });
});

describe('parseReport', () => {
  it('reads several gates written on one line, split at the next gate only', () => {
    const r = parseReport(
      '- Status: needs-input\n- Summary: x\n- Gates: Unit tests pass: pass (npm test; 18 passed); No production code changed: pass (tests only)',
      ['Unit tests pass', 'No production code changed'],
    );
    expect(r.draft.gates).toEqual([
      { name: 'Unit tests pass', result: 'pass', evidence: 'npm test; 18 passed' },
      { name: 'No production code changed', result: 'pass', evidence: 'tests only' },
    ]);
  });

  const report = [
    '## Report back',
    '- Status: needs input',
    '- Summary: Added the CSV export test.',
    'The locale question is open.',
    '- Gates:',
    '  - npm test passes: pass (12 passed)',
    '  - Typecheck is clean — failed: 2 errors',
    '  - Deploy preview: skipped',
    '- Files touched:',
    '  - `test/export.test.ts`',
    '  - src/export.ts',
    '- Pull request: see https://github.com/acme/app/pull/12.',
    '- Open questions: Which locale for dates?',
  ].join('\n');

  it('fills the draft from the brief template', () => {
    const { draft, droppedGates, found } = parseReport(report, GATES);
    expect(found).toBe(true);
    expect(draft).toEqual({
      status: 'needs-input',
      summary: 'Added the CSV export test.\nThe locale question is open.',
      files: 'test/export.test.ts\nsrc/export.ts',
      pullRequest: 'https://github.com/acme/app/pull/12',
      gates: [
        { name: 'npm test passes', result: 'pass', evidence: '12 passed' },
        { name: 'Typecheck is clean', result: 'fail', evidence: '2 errors' },
        { name: 'Lint has no issues', result: 'not-reported', evidence: '' },
      ],
      openQuestions: 'Which locale for dates?',
    });
    expect(droppedGates).toEqual(['Deploy preview']);
  });

  it('reads bold labels, comma lists, checks and "none"', () => {
    const { draft } = parseReport(
      '**Status:** completed\n**Summary:** Done.\nChecks:\n- npm test: ok\nFiles touched: a.ts, b.ts\nOpen questions: none\nPull request: n/a',
      GATES,
    );
    expect(draft).toMatchObject({ status: 'completed', summary: 'Done.', files: 'a.ts\nb.ts', openQuestions: '', pullRequest: '' });
    expect(draft.gates[0]).toEqual({ name: 'npm test passes', result: 'pass', evidence: '' });
  });

  it('gives a partial or empty draft for garbled text, never a throw', () => {
    expect(parseReport('nothing useful here', GATES)).toMatchObject({ found: false, draft: { status: '', summary: '' } });
    expect(parseReport('Status: unknown-thing\n### Other\nSummary', []).draft.status).toBe('');
    expect(() => parseReport(undefined as unknown as string, GATES)).not.toThrow();
  });
});

describe('latestRunText (Rovo)', () => {
  it('names the latest status only, never the agent text', () => {
    const stored = appendRun([], run(1, { status: 'needs-input', summary: 'secret detail' }));
    const t = latestRunText(stored, decision.decidedAt)!;
    expect(t).toBe('Latest agent run: Needs input, recorded 2026-12-02 (reported by the agent, not verified).');
    expect(t).not.toContain('secret');
    expect(latestRunText(stored, 'other')).toBeNull();
    expect(latestRunText('garbled', decision.decidedAt)).toBeNull();
  });
});
