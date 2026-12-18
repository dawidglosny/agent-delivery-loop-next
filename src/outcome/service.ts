// Reads and writes the `next.adl.outcome` property (delivery outcome of delegated work).
import { RESULT_PROPERTY_KEY } from '../aifit/inputs';
import type { StoredResult } from '../aifit/engine/types';
import { DECISION_PROPERTY_KEY, type DecisionProperty } from '../poker/domain/property';
import { jira } from '../infra/jira';
import { deliveryStats, nextOutcome, OUTCOME_PROPERTY_KEY, type DeliveryStats, type Outcome } from './domain';
import { laneRecords, type LaneRecord, type OutcomeEntry } from './lanes';
import type { LaneRef } from '../poker/domain/lanes';
import { REVIEWS_PROPERTY_KEY, reviewRework } from '../review/domain';

type IssueWithProps = {
  fields?: { status?: { statusCategory?: { key?: string } } };
  properties?: Record<string, unknown>;
};

/** Recompute the outcome after a status change. Runs as the app (queue job). */
export async function trackOutcome(issueId: string): Promise<'WRITTEN' | 'UNCHANGED' | 'NO_DECISION'> {
  const issue = await jira.getIssue<IssueWithProps>('app', issueId, ['status'], [
    DECISION_PROPERTY_KEY,
    RESULT_PROPERTY_KEY,
    OUTCOME_PROPERTY_KEY,
  ]);
  const props = issue.properties ?? {};
  const prev = (props[OUTCOME_PROPERTY_KEY] as Outcome | undefined) ?? null;
  const next = nextOutcome(prev, {
    decision: (props[DECISION_PROPERTY_KEY] as DecisionProperty | undefined) ?? null,
    readiness: (props[RESULT_PROPERTY_KEY] as StoredResult | undefined) ?? null,
    done: issue.fields?.status?.statusCategory?.key === 'done',
    now: new Date().toISOString(),
  });
  if (!next) return 'NO_DECISION';
  if (prev && JSON.stringify(prev) === JSON.stringify(next)) return 'UNCHANGED';
  await jira.setProperty('app', issueId, OUTCOME_PROPERTY_KEY, next);
  return 'WRITTEN';
}

const STATS_LIMIT = 100;

/** A project JQL clause from a validated key ("KAN") or numeric id; anything else is refused. */
export function projectClause(project: string): string {
  if (/^\d{1,18}$/.test(project)) return `project = ${project}`;
  if (/^[A-Z][A-Z0-9_]{0,9}$/.test(project)) return `project = "${project}"`;
  throw new Error('Invalid project');
}

/** Delivered items' outcomes with their decisions, in one search, as the user. */
export async function projectOutcomeEntries(project: string): Promise<{ entries: OutcomeEntry[]; truncated: boolean }> {
  const issues = await jira.search<{ properties?: Record<string, unknown> }>(
    'user',
    `${projectClause(project)} AND nextAdlDelivered > 0 ORDER BY updated DESC`,
    ['summary'],
    [OUTCOME_PROPERTY_KEY, DECISION_PROPERTY_KEY, REVIEWS_PROPERTY_KEY],
    STATS_LIMIT,
  );
  const entries = issues.flatMap((i) => {
    const outcome = i.properties?.[OUTCOME_PROPERTY_KEY] as Outcome | undefined;
    if (!outcome) return [];
    return [
      {
        outcome,
        decision: (i.properties?.[DECISION_PROPERTY_KEY] as DecisionProperty | undefined) ?? null,
        // Derived at read time for the outcome's own decision; the outcome property is never changed by a review.
        reviewRework: reviewRework(i.properties?.[REVIEWS_PROPERTY_KEY], outcome.decidedAt),
      },
    ];
  });
  return { entries, truncated: issues.length >= STATS_LIMIT };
}

/** Delivery stats for a project, from items delivered at least once (as the user). */
export async function projectDeliveryStats(
  projectKey: string,
  lanes: LaneRef[] = [],
): Promise<DeliveryStats & { truncated: boolean; byLane: LaneRecord[] }> {
  const { entries, truncated } = await projectOutcomeEntries(projectKey);
  return { ...deliveryStats(entries), truncated, byLane: laneRecords(entries, lanes) };
}
