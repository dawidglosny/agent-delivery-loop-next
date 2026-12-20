// Writes the dispatch marker as the app, after the caller checked the person's action succeeded
// (the brief comment was added) or their Edit permission (Mark as dispatched). The app's stored
// copy is the source of truth; the property is its JQL index (see ledger/domain).
import { saveTrusted } from '../ledger/service';
import { loadDecision } from '../run/service';
import { toDispatch, type DispatchVia } from './domain';

/** Marks the current agent or hybrid decision as dispatched. Returns false when there is none. */
export async function markDispatched(issueId: string, accountId: string, via: DispatchVia): Promise<boolean> {
  const d = await loadDecision(issueId);
  if (!d || d.option === 'human') return false;
  await saveTrusted('dispatch', issueId, toDispatch({ decidedAt: d.decidedAt, lane: d.lane, at: new Date().toISOString(), by: accountId, via }));
  return true;
}
