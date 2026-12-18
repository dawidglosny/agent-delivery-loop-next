// Reads and writes the `next.adl.outcome` property (delivery outcome of delegated work).
import { RESULT_PROPERTY_KEY } from '../aifit/inputs';
import type { StoredResult } from '../aifit/engine/types';
import { DECISION_PROPERTY_KEY, type DecisionProperty } from '../poker/domain/property';
import { jira } from '../infra/jira';
import { deliveryStats, nextOutcome, OUTCOME_PROPERTY_KEY, type DeliveryStats, type Outcome } from './domain';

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

/** Delivery stats for a project, from items delivered at least once (as the user). */
export async function projectDeliveryStats(projectKey: string): Promise<DeliveryStats & { truncated: boolean }> {
  const issues = await jira.search<{ properties?: Record<string, unknown> }>(
    'user',
    `project = "${projectKey}" AND nextAdlDelivered > 0 ORDER BY updated DESC`,
    ['summary'],
    [OUTCOME_PROPERTY_KEY],
    STATS_LIMIT,
  );
  const outcomes = issues
    .map((i) => i.properties?.[OUTCOME_PROPERTY_KEY] as Outcome | undefined)
    .filter((o): o is Outcome => Boolean(o));
  return { ...deliveryStats(outcomes), truncated: issues.length >= STATS_LIMIT };
}
