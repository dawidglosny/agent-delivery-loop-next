// Writes the dispatch marker as the app, after the caller checked the person's action succeeded
// (the brief comment was added) or their Edit permission (Mark as dispatched).
import { jira } from '../infra/jira';
import { loadDecision } from '../run/service';
import { DISPATCH_PROPERTY_KEY, toDispatch, type DispatchVia } from './domain';

/** Marks the current agent or hybrid decision as dispatched. Returns false when there is none. */
export async function markDispatched(issueId: string, accountId: string, via: DispatchVia): Promise<boolean> {
  const d = await loadDecision(issueId);
  if (!d || d.option === 'human') return false;
  await jira.setProperty('app', issueId, DISPATCH_PROPERTY_KEY, toDispatch({ decidedAt: d.decidedAt, lane: d.lane, at: new Date().toISOString(), by: accountId, via }));
  return true;
}
