// trackOutcome reads the status history through the Jira wrapper and maps it to Done / not Done.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getIssue = vi.fn();
const statusChanges = vi.fn();
const doneStatusIds = vi.fn();
const setProperty = vi.fn();
vi.mock('../../src/infra/jira', () => ({
  jira: {
    getIssue: (...a: unknown[]) => getIssue(...a),
    statusChanges: (...a: unknown[]) => statusChanges(...a),
    doneStatusIds: (...a: unknown[]) => doneStatusIds(...a),
    setProperty: (...a: unknown[]) => setProperty(...a),
  },
}));

import { trackOutcome } from '../../src/outcome/service';

const decision = { schemaVersion: 1, status: 'decided', option: 'agent', modelTier: 'small', reviewer: 'human', decidedAt: '2026-12-18T08:00:00.000Z' };

describe('trackOutcome', () => {
  beforeEach(() => {
    for (const f of [getIssue, statusChanges, doneStatusIds, setProperty]) f.mockReset();
    doneStatusIds.mockResolvedValue(new Set(['10002']));
  });

  it('writes the outcome rebuilt from the history', async () => {
    getIssue.mockResolvedValue({ properties: { 'next.taskpoker.decision': decision } });
    statusChanges.mockResolvedValue([
      { at: '2026-12-18T09:00:00.000Z', to: '10002' },
      { at: '2026-12-18T09:00:05.000Z', to: '10001' },
    ]);
    expect(await trackOutcome('1')).toBe('WRITTEN');
    expect(setProperty.mock.calls[0]?.[3]).toMatchObject({ state: 'open', doneCount: 1, reworkCount: 1 });
  });

  it('does not write when nothing changed, and reads no history without a decision', async () => {
    getIssue.mockResolvedValue({ properties: { 'next.taskpoker.decision': decision } });
    statusChanges.mockResolvedValue([{ at: '2026-12-18T09:00:00.000Z', to: '10002' }]);
    await trackOutcome('1');
    const written = setProperty.mock.calls[0]?.[3];
    getIssue.mockResolvedValue({ properties: { 'next.taskpoker.decision': decision, 'next.adl.outcome': written } });
    expect(await trackOutcome('1')).toBe('UNCHANGED');

    statusChanges.mockClear();
    getIssue.mockResolvedValue({ properties: {} });
    expect(await trackOutcome('1')).toBe('NO_DECISION');
    expect(statusChanges).not.toHaveBeenCalled();
  });
});
