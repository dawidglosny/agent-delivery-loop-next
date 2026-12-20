// Rovo / MCP actions: input checks, permission checks and fail-closed refusals, with Jira mocked.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getIssue = vi.fn();
const search = vi.fn();
const canEditIssue = vi.fn();
const loadDecision = vi.fn();
const saveRun = vi.fn();
const takeRateLimit = vi.fn();
const briefFor = vi.fn();
const getReadiness = vi.fn();

vi.mock('../../src/infra/jira', () => ({
  jira: { getIssue: (...a: unknown[]) => getIssue(...a), search: (...a: unknown[]) => search(...a) },
  JiraError: class JiraError extends Error {
    constructor(readonly status: number) {
      super(`status ${status}`);
    }
  },
}));
vi.mock('../../src/infra/store', () => ({
  loadSettings: async () => ({ lanes: [{ key: 'feature', name: 'Feature', mode: 'plan-first', implementer: 'claude-code', kind: 'feature', scope: [], gates: ['Unit tests pass'] }] }),
  hashAccount: (id: string) => `h:${id}`,
  takeRateLimit: (...a: unknown[]) => takeRateLimit(...a),
}));
vi.mock('../../src/infra/permissions', () => ({ canEditIssue: (...a: unknown[]) => canEditIssue(...a) }));
vi.mock('../../src/run/service', () => ({
  loadDecision: (...a: unknown[]) => loadDecision(...a),
  saveRun: (...a: unknown[]) => saveRun(...a),
}));
vi.mock('../../src/ledger/service', () => ({ trustSearch: async (x: unknown[]) => x }));
vi.mock('../../src/brief/service', () => ({ briefFor: (...a: unknown[]) => briefFor(...a) }));
vi.mock('../../src/shared/readiness', () => ({ getReadiness: (...a: unknown[]) => getReadiness(...a) }));

import { rovoGetAgentBrief, rovoGetReadiness, rovoListCandidates, rovoReportAgentRun } from '../../src/rovo/actions';
import { JiraError } from '../../src/infra/jira';

const decision = { status: 'decided', option: 'agent', decidedAt: '2026-12-20T10:00:00.000Z', lane: 'feature', laneMode: 'plan-first' };
const REPORT = '- Status: completed\n- Summary: Added retries.\n- Gates:\n  - Unit tests pass: pass (npm test)';
const ctx = { principal: { accountId: 'acc-1' } };

beforeEach(() => {
  for (const f of [getIssue, search, canEditIssue, loadDecision, saveRun, takeRateLimit, briefFor, getReadiness]) f.mockReset();
  getIssue.mockResolvedValue({ id: '10001' });
  canEditIssue.mockResolvedValue(true);
  loadDecision.mockResolvedValue(decision);
  takeRateLimit.mockResolvedValue(true);
  saveRun.mockImplementation(async (_id: string, run: unknown) => ({ schemaVersion: 1, latestStatus: 'completed', runs: [run] }));
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('rovoReportAgentRun', () => {
  it('stores the report as an unverified run recorded as the calling user, by issue id', async () => {
    const t = await rovoReportAgentRun({ issueKey: ' td-1 ', report: REPORT }, ctx);
    expect(getIssue).toHaveBeenCalledWith('user', 'TD-1', ['summary'], []);
    expect(canEditIssue).toHaveBeenCalledWith('10001');
    expect(takeRateLimit).toHaveBeenCalledWith('run:rl:10001:h:acc-1', 10_000);
    const [id, run] = saveRun.mock.calls[0]!;
    expect(id).toBe('10001');
    expect(run).toMatchObject({ status: 'completed', recordedBy: 'acc-1', lane: 'feature', source: { kind: 'agent-report' } });
    expect(t).toContain('Recorded an agent run on TD-1: Completed (Feature lane).');
  });

  it('takes the account from the context, never from the inputs', async () => {
    const t = await rovoReportAgentRun({ issueKey: 'TD-1', report: REPORT, accountId: 'acc-9' } as never, {});
    expect(t).toBe("I can't tell who is reporting this run, so nothing was recorded.");
    expect(saveRun).not.toHaveBeenCalled();
    await rovoReportAgentRun({ issueKey: 'TD-1', report: REPORT }, { accountId: 'acc-2' });
    expect(saveRun.mock.calls[0]![1]).toMatchObject({ recordedBy: 'acc-2' });
  });

  it('refuses a bad key or an empty report before reading Jira', async () => {
    expect(await rovoReportAgentRun({ issueKey: 'nope', report: REPORT }, ctx)).toBe('Give me a work item key such as ABC-123.');
    expect(await rovoReportAgentRun({ issueKey: 'TD-1', report: '  ' }, ctx)).toMatch(/^Send the agent's "Report back"/);
    expect(await rovoReportAgentRun({ issueKey: 'TD-1' }, ctx)).toMatch(/^Send the agent's "Report back"/);
    expect(getIssue).not.toHaveBeenCalled();
  });

  it('needs edit permission (fail closed)', async () => {
    canEditIssue.mockResolvedValue(false);
    expect(await rovoReportAgentRun({ issueKey: 'TD-1', report: REPORT }, ctx)).toBe(
      'You need edit permission on TD-1 to record a run. Nothing was recorded.',
    );
    expect(saveRun).not.toHaveBeenCalled();
  });

  it('refuses without a decision and says nothing was recorded', async () => {
    loadDecision.mockResolvedValue(null);
    expect(await rovoReportAgentRun({ issueKey: 'TD-1', report: REPORT }, ctx)).toBe(
      'TD-1: Finalize an agent or hybrid decision before recording a run. Nothing was recorded.',
    );
    expect(saveRun).not.toHaveBeenCalled();
  });

  it('is rate limited per work item and person', async () => {
    takeRateLimit.mockResolvedValue(false);
    expect(await rovoReportAgentRun({ issueKey: 'TD-1', report: REPORT }, ctx)).toMatch(/^A run was just recorded on TD-1/);
    expect(saveRun).not.toHaveBeenCalled();
  });

  it('never overwrites run history it cannot read', async () => {
    saveRun.mockResolvedValue(null);
    expect(await rovoReportAgentRun({ issueKey: 'TD-1', report: REPORT }, ctx)).toMatch(/nothing was recorded \(stored runs are never overwritten\)/);
  });

  it('maps Jira errors to a plain answer', async () => {
    getIssue.mockRejectedValue(new JiraError(404, 'x'));
    expect(await rovoReportAgentRun({ issueKey: 'TD-1', report: REPORT }, ctx)).toBe("I can't see TD-1, or it doesn't exist.");
    getIssue.mockRejectedValue(new JiraError(500, 'x'));
    expect(await rovoReportAgentRun({ issueKey: 'TD-1', report: REPORT }, ctx)).toBe("I couldn't read TD-1 right now. Try again in a moment.");
  });
});

describe('read actions', () => {
  it('get-agent-brief refuses without a decision and names the next step', async () => {
    briefFor.mockResolvedValue({ ok: false, reason: 'NO_DECISION', message: 'No delegation decision yet.' });
    expect(await rovoGetAgentBrief({ issueKey: 'TD-1' })).toBe(
      'TD-1: No delegation decision yet. Open the work item, run Task Poker and finalize an agent or hybrid decision, then ask again.',
    );
    briefFor.mockResolvedValue({ ok: true, text: '# Agent brief' });
    expect(await rovoGetAgentBrief({ issueKey: 'TD-1' })).toBe('# Agent brief');
  });

  it('get-readiness validates the key and hides 403 as not visible', async () => {
    expect(await rovoGetReadiness({ issueKey: 'TD 1' })).toBe('Give me a work item key such as ABC-123.');
    getReadiness.mockRejectedValue(new JiraError(403, 'x'));
    expect(await rovoGetReadiness({ issueKey: 'TD-1' })).toBe("I can't see TD-1, or it doesn't exist.");
  });

  it('list-delegation-candidates falls back to all open items when there is no sprint', async () => {
    search.mockRejectedValueOnce(new JiraError(400, 'x')).mockResolvedValueOnce([]);
    const t = await rovoListCandidates({ projectKey: 'td' });
    expect(search.mock.calls[0]![1]).toContain('sprint in openSprints()');
    expect(search.mock.calls[1]![1]).not.toContain('openSprints');
    expect(t).toContain('all open work items');
    expect(await rovoListCandidates({ projectKey: '1x' })).toBe('Give me a project key such as TP.');
  });
});
