// Review verdicts storage: the app's stored copy is the source of truth, the next.adl.reviews
// issue property the JQL index (see ledger/domain). Writes as the app after the resolver checked
// the user's Edit permission. Never touches next.adl.outcome.
import type { As } from '../infra/jira';
import { loadTrusted, saveTrusted } from '../ledger/service';
import { appendReview, readReviews, type ReadReviews, type Review, type ReviewsProperty } from './domain';

export async function loadReviews(issueId: string, as: As = 'user'): Promise<ReadReviews> {
  return readReviews(await loadTrusted('reviews', issueId, as));
}

/**
 * Appends a verdict. Re-reads right before writing so a parallel verdict is kept; a small window
 * remains (no compare-and-set on plain KVS keys).
 */
export async function saveReview(issueId: string, review: Review): Promise<ReviewsProperty | null> {
  const latest = await loadReviews(issueId, 'app');
  if (!latest.ok) return null;
  // The resolver always gives a fresh server id, so a verdict never replaces another one.
  const next = appendReview(latest.reviews, review);
  await saveTrusted('reviews', issueId, next);
  return next;
}
