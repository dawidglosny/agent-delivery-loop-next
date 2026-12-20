// Pure planning of background jobs from Jira events (AF-FR-03, AF-FR-04). No Forge imports.
import type { Settings } from './engine/types';

export type Job =
  | { kind: 'rescore'; issueId: string; attempt?: number }
  | { kind: 'dependents'; issueKey: string; attempt?: number }
  | { kind: 'outcome'; issueId: string; attempt?: number };

type ChangelogItem = { field?: string; fieldId?: string };

export type JiraEvent = {
  eventType?: string;
  issue?: { id?: string | number; key?: string; fields?: { issuetype?: { name?: string } } };
  changelog?: { items?: ChangelogItem[] };
  /** Issue link events carry the two ids at the top level (Forge events reference). */
  sourceIssueId?: string | number;
  destinationIssueId?: string | number;
  /** Older shape, kept so a wrapped payload still plans the re-score. */
  issueLink?: { sourceIssueId?: string | number; destinationIssueId?: string | number };
};

const RELEVANT_FIELDS = ['summary', 'description', 'labels', 'components', 'issuetype'];

/** Field ids/names of a changelog that affect the score. */
export function relevantFields(settings: Settings): Set<string> {
  return new Set(
    [...RELEVANT_FIELDS, 'component', 'issue type', settings.storyPointsFieldId, settings.acFieldId]
      .filter((f): f is string => Boolean(f))
      .map((f) => f.toLowerCase()),
  );
}

export type Plan = { jobs: Job[]; skipped?: 'irrelevant change' | 'type not enabled' | 'no issue' };

export function planJobs(event: JiraEvent, settings: Settings): Plan {
  const type = event.eventType ?? '';

  if (type === 'avi:jira:created:issuelink' || type === 'avi:jira:deleted:issuelink') {
    const ids = [
      event.sourceIssueId ?? event.issueLink?.sourceIssueId,
      event.destinationIssueId ?? event.issueLink?.destinationIssueId,
    ]
      .filter((id) => id !== undefined && id !== null && id !== '')
      .map(String);
    if (ids.length === 0) return { jobs: [], skipped: 'no issue' };
    return { jobs: [...new Set(ids)].map((issueId) => ({ kind: 'rescore', issueId })) };
  }

  const issueId = event.issue?.id;
  if (issueId === undefined || issueId === null) return { jobs: [], skipped: 'no issue' };
  const id = String(issueId);

  if (type === 'avi:jira:created:issue') {
    const typeName = event.issue?.fields?.issuetype?.name;
    if (typeName && !settings.enabledIssueTypes.includes(typeName)) return { jobs: [], skipped: 'type not enabled' };
    return { jobs: [{ kind: 'rescore', issueId: id }] };
  }

  if (type === 'avi:jira:updated:issue') {
    const items = event.changelog?.items ?? [];
    const names = items.map((i) => (i.fieldId ?? i.field ?? '').toLowerCase());
    const jobs: Job[] = [];
    // A status change can unblock dependents (AF-FR-04). Every status change
    // queues the dependents check; unchanged scores are not rewritten (dedup).
    if (names.includes('status') && event.issue?.key) jobs.push({ kind: 'dependents', issueKey: event.issue.key });
    // A status change may deliver or reopen delegated work (delivery outcome).
    if (names.includes('status')) jobs.push({ kind: 'outcome', issueId: id });

    const typeName = event.issue?.fields?.issuetype?.name;
    const enabled = !typeName || settings.enabledIssueTypes.includes(typeName) || names.includes('issuetype');
    const relevant = relevantFields(settings);
    if (enabled && names.some((n) => relevant.has(n))) jobs.push({ kind: 'rescore', issueId: id });

    if (jobs.length === 0) return { jobs, skipped: enabled ? 'irrelevant change' : 'type not enabled' };
    return { jobs };
  }

  return { jobs: [], skipped: 'irrelevant change' };
}

export const MAX_ATTEMPTS = 5;

/**
 * Retry policy for queue jobs: 429, 5xx and errors without an HTTP status (storage, network,
 * queue) are retried with backoff, up to 5 attempts. Other Jira statuses (4xx) are final.
 */
export function retryDecision(status: number | undefined, attempt: number): { retry: boolean; afterSeconds: number } {
  const transient = status === undefined || status === 429 || status >= 500;
  if (!transient || attempt >= MAX_ATTEMPTS) return { retry: false, afterSeconds: 0 };
  return { retry: true, afterSeconds: Math.min(900, 5 * 2 ** (attempt - 1)) };
}
