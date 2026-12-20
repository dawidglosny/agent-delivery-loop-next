// One permission check for every surface that lets a person change a work item.
import { jira } from './jira';

/**
 * Whether the current user can edit the work item, asked of Jira now (no cache). A failed check
 * reads as "no": a write is never allowed on an unknown permission (fail closed).
 */
export const canEditIssue = (issueId: string): Promise<boolean> =>
  jira
    .myPermissions(issueId, ['EDIT_ISSUES'])
    .then((p) => p.EDIT_ISSUES === true)
    .catch(() => false);
