// The Jira wrapper's status history: pages through the changelog and normalises Jira's
// "+0000" timestamps to ISO, so they compare with decision times.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const requestJira = vi.fn();
vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestJira }), asUser: () => ({ requestJira }) },
  route: (parts: TemplateStringsArray, ...values: unknown[]) => parts.reduce((a, p, i) => a + p + (i < values.length ? String(values[i]) : ''), ''),
}));

import { jira } from '../../src/infra/jira';

const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });

describe('jira.statusChanges', () => {
  beforeEach(() => requestJira.mockReset());

  it('collects status changes from every page, oldest first, as ISO times', async () => {
    requestJira
      .mockResolvedValueOnce(
        ok({
          isLast: false,
          values: [
            { created: '2026-12-18T09:00:00.000+0000', items: [{ fieldId: 'status', from: '1', to: '3' }] },
            { created: '2026-12-18T09:30:00.000+0100', items: [{ fieldId: 'summary', to: 'x' }] },
          ],
        }),
      )
      .mockResolvedValueOnce(ok({ isLast: true, values: [{ created: '2026-12-18T10:00:00.000+0100', items: [{ field: 'status', to: '1' }] }] }));
    expect(await jira.statusChanges('app', '7')).toEqual([
      { at: '2026-12-18T09:00:00.000Z', to: '3' },
      { at: '2026-12-18T09:00:00.000Z', to: '1' },
    ]);
    expect(String(requestJira.mock.calls[1]?.[0])).toContain('startAt=2');
  });

  it('lists the Done status ids', async () => {
    requestJira.mockResolvedValueOnce(ok([{ id: '1', statusCategory: { key: 'new' } }, { id: '3', statusCategory: { key: 'done' } }]));
    expect([...(await jira.doneStatusIds('app'))]).toEqual(['3']);
  });
});
