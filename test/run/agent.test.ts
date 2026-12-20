import { describe, expect, it } from 'vitest';
import { AGENT_REPORT_SOURCE, reportedText, runFromAgentReport } from '../../src/run/agent';
import { readRuns, sourceText, toRunView, type RunContext } from '../../src/run/domain';

const decision = { option: 'agent', decidedAt: '2026-12-20T10:00:00.000Z', lane: 'feature', laneMode: 'plan-first' as const };
const ctx = (over: Partial<RunContext> = {}): RunContext => ({
  decision,
  laneGates: ['Unit tests pass', 'Type check passes'],
  id: 'run-00000001',
  recordedBy: 'acc-1',
  recordedAt: '2026-12-20T12:00:00.000Z',
  ...over,
});

const REPORT = [
  '## Report back',
  '- Status: completed',
  '- Summary: Added retries with backoff for 503 responses.',
  '- Gates:',
  '  - Unit tests pass: pass (npm test, 42 passed)',
  '  - Type check passes: pass (npm run typecheck)',
  '  - Lint clean: pass',
  '- Files touched:',
  '  - services/export/worker.ts',
  '- Pull request: https://github.com/example/tally/pull/101',
  '- Open questions: none',
].join('\n');

describe('runFromAgentReport', () => {
  it('turns a Report back section into an unverified run recorded as the caller, tagged as an agent report', () => {
    const r = runFromAgentReport(REPORT, ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.run).toMatchObject({
      id: 'run-00000001',
      decidedAt: decision.decidedAt,
      lane: 'feature',
      status: 'completed',
      recordedBy: 'acc-1',
      files: ['services/export/worker.ts'],
      pullRequest: 'https://github.com/example/tally/pull/101',
      openQuestions: '',
      source: AGENT_REPORT_SOURCE,
    });
    expect(r.run.gates.map((g) => [g.name, g.result])).toEqual([
      ['Unit tests pass', 'pass'],
      ['Type check passes', 'pass'],
    ]);
    expect(r.droppedGates).toEqual(['Lint clean']);
  });

  it('refuses without an agent or hybrid decision (fail closed)', () => {
    for (const d of [null, { ...decision, option: 'human' }]) {
      const r = runFromAgentReport(REPORT, ctx({ decision: d }));
      expect(r).toEqual({ ok: false, message: 'Finalize an agent or hybrid decision before recording a run.' });
    }
  });

  it('never reads a missing or unknown status as completed', () => {
    for (const status of ['', 'done', 'success']) {
      const r = runFromAgentReport(REPORT.replace('completed', status), ctx());
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/^The report has no status the app knows/);
    }
  });

  it('refuses text with no Report back fields, and bad relay JSON', () => {
    const none = runFromAgentReport('All done, merged it.', ctx());
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.message).toMatch(/No "Report back" section/);
    const json = runFromAgentReport('{ not json', ctx());
    expect(json.ok).toBe(false);
  });

  it('passes validation errors through (summary is required)', () => {
    const r = runFromAgentReport('- Status: failed\n- Summary: none', ctx());
    expect(r).toEqual({ ok: false, message: 'Add a summary of what the agent reported.' });
  });

  it('keeps the delegate-relay provenance for a relay result.json', () => {
    const relay = JSON.stringify({
      schema: 'delegate-relay.result.v1',
      tool: 'claude',
      status: 'failed',
      finalMessage: '- Status: failed\n- Summary: Tests fail on CI.',
      touchedFiles: [' M services/export/worker.ts'],
    });
    const r = runFromAgentReport(relay, ctx());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.run.source).toEqual({ kind: 'delegate-relay', version: 1, tool: 'claude' });
  });

  it('stored agent-report runs read back with their provenance text', () => {
    const r = runFromAgentReport(REPORT, ctx());
    if (!r.ok) throw new Error('expected ok');
    const read = readRuns({ schemaVersion: 1, latestStatus: 'completed', runs: [r.run] });
    expect(read.ok && read.runs[0]!.source).toEqual(AGENT_REPORT_SOURCE);
    expect(sourceText(AGENT_REPORT_SOURCE)).toBe('Reported by the agent itself through Rovo or MCP.');
    expect(toRunView(r.run).sourceText).toBe('Reported by the agent itself through Rovo or MCP.');
  });
});

describe('reportedText', () => {
  it('says what was stored and that a person still reviews it', () => {
    const r = runFromAgentReport(REPORT, ctx());
    if (!r.ok) throw new Error('expected ok');
    const t = reportedText('TD-1', 'Feature', r);
    expect(t).toContain('Recorded an agent run on TD-1: Completed (Feature lane).');
    expect(t).toContain('Gates: Unit tests pass: pass; Type check passes: pass.');
    expect(t).toContain('Not lane gates, left out: Lint clean.');
    expect(t).toContain('Pull request: https://github.com/example/tally/pull/101');
    expect(t).toContain('not verified');
    expect(t).toContain('other than the one it was recorded as');
  });

  it('omits the lane, gates and PR when there are none', () => {
    const r = runFromAgentReport('- Status: needs-input\n- Summary: Which retry limit?', ctx({ laneGates: [] }));
    if (!r.ok) throw new Error('expected ok');
    const t = reportedText('TD-1', null, r);
    expect(t.split('\n')[0]).toBe('Recorded an agent run on TD-1: Needs input.');
    expect(t).not.toContain('Gates:');
    expect(t).not.toContain('Pull request');
  });
});
