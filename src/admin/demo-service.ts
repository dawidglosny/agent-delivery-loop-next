// Creates the demo work items (IA-FR-23) as the current user, so Jira's Create permission applies.
// Shared by the settings page (Jira admins) and the Delegation board (project admins).
import { enqueue } from '../aifit/jobs';
import { jira } from '../infra/jira';
import { DEMO_ITEMS, DEMO_LABEL, pickType } from './demo';

export const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,9}$/;

export type DemoResult = { ok: true; keys: string[] } | { ok: false; reason: 'NO_TYPE' };

export async function createDemoItems(projectKey: string): Promise<DemoResult> {
  const types = (await jira.projectIssueTypes(projectKey)).filter((t) => !t.subtask).map((t) => t.name);
  // Checked before the first write, so a project without a fitting type gets nothing half-made.
  if (DEMO_ITEMS.some((i) => !pickType(i.type, types))) return { ok: false, reason: 'NO_TYPE' };
  const created = new Map<string, { id: string; key: string }>();
  for (const item of DEMO_ITEMS) {
    const issue = await jira.createIssue('user', {
      project: { key: projectKey },
      issuetype: { name: pickType(item.type, types)! },
      summary: item.summary,
      description: item.description,
      labels: item.labels,
    });
    created.set(item.ref, issue);
    if (item.designUrl) await jira.addRemoteLink('user', issue.id, item.designUrl, 'Design');
  }
  for (const item of DEMO_ITEMS) {
    for (const ref of item.blockedBy ?? []) {
      const blocker = created.get(ref);
      const blocked = created.get(item.ref);
      // POST /issueLink: the inwardIssue takes the outward description ("blocks").
      if (blocker && blocked) await jira.createIssueLink('user', 'Blocks', blocker.key, blocked.key).catch(() => undefined);
    }
  }
  // Score them now so the board and JQL show results right away.
  await enqueue([...created.values()].map((i) => ({ kind: 'rescore' as const, issueId: i.id })));
  return { ok: true, keys: [...created.values()].map((i) => i.key) };
}

/** Demo work items in the project (open or done), so the board can link to them instead of offering duplicates. */
export const demoJql = (projectKey: string) => `project = "${projectKey}" AND labels = ${DEMO_LABEL} ORDER BY created ASC`;
