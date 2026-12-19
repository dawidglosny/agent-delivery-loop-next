import { describe, expect, it } from 'vitest';
import { fitBriefNote, laneFit, runFit } from '../../src/poker/domain/fit';
import type { PathHint } from '../../src/aifit/engine/paths';

const tests = { name: 'Tests', kind: 'tests' as const };
const docs = { name: 'Docs', kind: 'docs' as const };
const ui = { name: 'UI', kind: 'ui' as const };
const any = { name: 'Feature', kind: 'any' as const };
const p = (...paths: [string, PathHint['kind']][]) => ({ paths: paths.map(([path, kind]) => ({ path, kind })) });

describe('laneFit', () => {
  it('checks nothing for any, no lane or a lane without a kind', () => {
    expect(laneFit(any, p(['src/a.ts', 'code']))).toEqual({ status: 'na' });
    expect(laneFit(null, p(['src/a.ts', 'code']))).toEqual({ status: 'na' });
    expect(laneFit({ name: 'Old' }, p(['src/a.ts', 'code']))).toEqual({ status: 'na' });
  });

  it('is unknown, never fits, without paths', () => {
    expect(laneFit(tests, null)).toMatchObject({ status: 'unknown', reason: expect.stringContaining('not checked yet') });
    expect(laneFit(tests, { isEmpty: false })).toMatchObject({ status: 'unknown', reason: expect.stringContaining('not checked yet') });
    expect(laneFit(tests, { paths: [] })).toEqual({ status: 'unknown', reason: 'Fit with the Tests lane unknown: this work item names no files.', outside: [] });
    expect(laneFit(tests, { paths: [{ path: 'a/b.test.ts', kind: 'test' }], isEmpty: true }).status).toBe('unknown');
  });

  it('fits cautiously when every named file is in the lane', () => {
    expect(laneFit(tests, p(['test/a.test.ts', 'test']))).toMatchObject({ status: 'fits', reason: 'The file named in the description fits the Tests lane.' });
    expect(laneFit(ui, p(['src/components/A.tsx', 'ui'], ['src/A.test.tsx', 'test']))).toMatchObject({
      status: 'fits',
      reason: 'The 2 files named in the description fit the UI lane.',
    });
    expect(laneFit(docs, p(['docs/a.md', 'docs'])).status).toBe('fits');
  });

  it('names the files outside the lane', () => {
    const f = laneFit(tests, p(['services/export/worker.ts', 'code'], ['test/w.test.ts', 'test']));
    expect(f).toEqual({
      status: 'mismatch',
      reason: 'May not fit the Tests lane: it only changes test files, and this work item names services/export/worker.ts.',
      outside: ['services/export/worker.ts'],
    });
    expect(fitBriefNote(f)).toBe("This work item names files outside the lane's scope (services/export/worker.ts). If they must change, stop and ask.");
    const many = laneFit(docs, p(['a/1.ts', 'code'], ['a/2.ts', 'code'], ['a/3.tsx', 'ui'], ['a/4.ts', 'code']));
    expect(many).toMatchObject({ reason: 'May not fit the Docs lane: it only changes documentation, and this work item names a/1.ts, a/2.ts, a/3.tsx and 1 more.' });
    expect(laneFit(ui, p(['src/api.ts', 'code']))).toMatchObject({ reason: expect.stringContaining('it only changes UI files and their tests') });
    expect(fitBriefNote(laneFit(tests, p(['test/a.test.ts', 'test'])))).toBeNull();
  });
});

describe('runFit', () => {
  it('lists run files outside the lane, noting a relay tree', () => {
    expect(runFit(tests, ['src/pay.ts', 'test/pay.test.ts', 'src/api.ts'])).toEqual({
      outside: ['src/pay.ts', 'src/api.ts'],
      text: '2 files outside the Tests lane: src/pay.ts, src/api.ts.',
    });
    expect(runFit(tests, ['src/pay.ts'], true)?.text).toBe('1 file outside the Tests lane (the relay lists the whole working tree): src/pay.ts.');
  });

  it('says nothing when the lane checks nothing, no files are listed or all fit', () => {
    expect(runFit(any, ['src/pay.ts'])).toBeNull();
    expect(runFit(null, ['src/pay.ts'])).toBeNull();
    expect(runFit(tests, [])).toBeNull();
    expect(runFit(ui, ['src/components/A.tsx', 'src/A.test.tsx'])).toBeNull();
  });
});

describe('run views', () => {
  it('carry the outside-lane line for the run’s lane', async () => {
    const { runsView } = await import('../../src/run/domain');
    const run = {
      id: 'r',
      decidedAt: 'd',
      lane: 'tests',
      laneMode: null,
      status: 'completed',
      summary: 's',
      files: ['src/pay.ts'],
      pullRequest: null,
      gates: [],
      openQuestions: '',
      recordedBy: 'a',
      recordedAt: '2026-12-01T00:00:00.000Z',
    };
    expect(runsView([run], 'd', tests).current[0]!.outsideText).toBe('1 file outside the Tests lane: src/pay.ts.');
    expect(runsView([run], 'd').current[0]!.outsideText).toBeNull();
  });
});
