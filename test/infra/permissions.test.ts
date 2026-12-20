import { describe, expect, it, vi } from 'vitest';

const myPermissions = vi.hoisted(() => vi.fn());
vi.mock('../../src/infra/jira', () => ({ jira: { myPermissions } }));

import { canEditIssue } from '../../src/infra/permissions';

describe('canEditIssue', () => {
  it('is true only when Jira says the user can edit', async () => {
    myPermissions.mockResolvedValueOnce({ EDIT_ISSUES: true });
    expect(await canEditIssue('1')).toBe(true);
    myPermissions.mockResolvedValueOnce({ EDIT_ISSUES: false });
    expect(await canEditIssue('1')).toBe(false);
    myPermissions.mockResolvedValueOnce({});
    expect(await canEditIssue('1')).toBe(false);
    expect(myPermissions).toHaveBeenCalledWith('1', ['EDIT_ISSUES']);
  });

  it('fails closed: a failed check reads as no', async () => {
    myPermissions.mockRejectedValueOnce(new Error('429'));
    expect(await canEditIssue('1')).toBe(false);
  });
});
