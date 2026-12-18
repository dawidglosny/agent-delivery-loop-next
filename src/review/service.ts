// Review verdicts storage: the next.adl.reviews issue property. Reads as the user; writes as the
// app after the resolver checked the user's Edit permission. Never touches next.adl.outcome.
import { jira, JiraError, type As } from '../infra/jira';
import { appendReview, readReviews, REVIEWS_PROPERTY_KEY, type ReadReviews, type Review, type ReviewsProperty } from './domain';

export async function loadReviews(issueId: string, as: As = 'user'): Promise<ReadReviews> {
  try {
    const p = await jira.getProperty<unknown>(as, issueId, REVIEWS_PROPERTY_KEY);
    return readReviews(p?.value);
  } catch (e) {
    if (e instanceof JiraError && e.status === 404) return { ok: true, reviews: [] };
    throw e;
  }
}

/**
 * Appends a verdict. Re-reads right before writing so a parallel verdict is kept; a small window
 * remains (no compare-and-set on properties).
 */
export async function saveReview(issueId: string, review: Review): Promise<ReviewsProperty | null> {
  const latest = await loadReviews(issueId, 'app');
  if (!latest.ok) return null;
  // The resolver always gives a fresh server id, so a verdict never replaces another one.
  const next = appendReview(latest.reviews, review);
  await jira.setProperty('app', issueId, REVIEWS_PROPERTY_KEY, next);
  return next;
}
