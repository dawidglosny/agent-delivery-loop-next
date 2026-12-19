/**
 * KAN-14: the AI-Fit panel tells Task Poker on the same work item that a new score
 * was stored, so Task Poker re-reads its view instead of waiting for a page reload.
 * Pure helpers (no Forge imports); the panels do the emit and the subscribe.
 * The event only triggers a re-read: readiness is still read on the server.
 */

/** Namespaced like every other key of this app. */
export const AIFIT_SCORED_EVENT = 'next.aifit.scored';

/** The payload carries only the work item's ID. */
export type ScoredPayload = { issueId: string };

export const scoredPayload = (issueId: string): ScoredPayload => ({ issueId });

/** True only for a well-formed payload about this work item. */
export function isScoredFor(payload: unknown, issueId: string | null | undefined): boolean {
  if (!issueId || typeof payload !== 'object' || payload === null) return false;
  const id = (payload as { issueId?: unknown }).issueId;
  return typeof id === 'string' && id === issueId;
}

/** The part of the AI-Fit panel's response this decision needs. */
export type ScoredResponse =
  | { ok: false }
  | { ok: true; data: { state: 'notApplicable' } | { state: 'scored'; propertyWriteFailed: boolean; result: { scoredAt: string } } };

/**
 * The scoredAt to announce, or null. A score is announced once per scoredAt, and only
 * when it was saved: Task Poker reads the stored property, so an unsaved score would
 * change nothing there.
 */
export function announceScoredAt(lastAnnounced: string | null, res: ScoredResponse): string | null {
  if (!res.ok || res.data.state !== 'scored' || res.data.propertyWriteFailed) return null;
  const at = res.data.result.scoredAt;
  return at && at !== lastAnnounced ? at : null;
}
