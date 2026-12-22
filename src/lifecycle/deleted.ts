// A work item was deleted: remove everything the app kept for it in Forge storage.
// Each part runs even when another fails, so one failure never keeps the rest.
import { onIssueDeleted as deletePokerSession } from '../poker/resolvers';
import { forgetIssue } from '../ledger/service';

export type CleanUpResult = { poker: 'DELETED' | 'FAILED'; ledger: 'DELETED' | 'FAILED' };

export async function cleanUpDeletedIssue(issueId: string): Promise<CleanUpResult> {
  const [poker, ledger] = await Promise.allSettled([deletePokerSession(issueId), forgetIssue(issueId)]);
  return {
    poker: poker.status === 'fulfilled' ? 'DELETED' : 'FAILED',
    ledger: ledger.status === 'fulfilled' ? 'DELETED' : 'FAILED',
  };
}
