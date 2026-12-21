import { describe, expect, it, vi } from 'vitest';

const { myPermissions, hasProjectPermission, hasGlobalPermission } = vi.hoisted(() => ({
  myPermissions: vi.fn(),
  hasProjectPermission: vi.fn(),
  hasGlobalPermission: vi.fn(),
}));
vi.mock('../../src/infra/jira', () => ({ jira: { myPermissions, hasProjectPermission, hasGlobalPermission } }));

import { canAdministerProject, canEditIssue } from '../../src/infra/permissions';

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

describe('canAdministerProject', () => {
  it('is true for a project admin, without asking about Jira admin', async () => {
    hasGlobalPermission.mockClear();
    hasProjectPermission.mockResolvedValueOnce(true);
    expect(await canAdministerProject('KAN')).toBe(true);
    expect(hasProjectPermission).toHaveBeenCalledWith('KAN', 'ADMINISTER_PROJECTS');
    expect(hasGlobalPermission).not.toHaveBeenCalled();
  });

  it('falls back to Jira admin', async () => {
    hasProjectPermission.mockResolvedValueOnce(false);
    hasGlobalPermission.mockResolvedValueOnce(true);
    expect(await canAdministerProject('KAN')).toBe(true);
    hasProjectPermission.mockResolvedValueOnce(false);
    hasGlobalPermission.mockResolvedValueOnce(false);
    expect(await canAdministerProject('KAN')).toBe(false);
  });

  it('fails closed: a failed check reads as no', async () => {
    hasProjectPermission.mockRejectedValueOnce(new Error('500'));
    expect(await canAdministerProject('KAN')).toBe(false);
  });
});
