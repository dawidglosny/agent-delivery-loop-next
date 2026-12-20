// Scoring service: fetch inputs, recompute when stale, write the property (AF-FR-02).
import { indexDate, isIndexDate } from '../shared/index-date';
import { inputHash, isApplicable, needsRescore, scoreIssue } from './engine';
import { effectiveRubricVersion } from './engine/settings';
import type { Settings, StoredResult } from './engine/types';
import { RESULT_PROPERTY_KEY, scoringFields, storedResult, toIssueInputs, type JiraIssue, type JiraRemoteLink } from './inputs';
import { jira, type As } from '../infra/jira';
import { isEmptyWorkItem } from './engine/empty';
import { indexCurrent, withIndex } from './score-index';

export type ScoreOutcome =
  | { status: 'notApplicable'; issueKey: string; issueTypeName: string }
  | {
      status: 'scored';
      issueKey: string;
      result: StoredResult;
      /** The score is fresh but could not be saved for JQL. */
      propertyWriteFailed: boolean;
      changed: boolean;
      /** No description and no acceptance criteria: the panel shows an empty state. */
      isEmpty: boolean;
    };

export { isEmptyWorkItem };

const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));

export async function scoreForIssue(
  issueId: string,
  settings: Settings,
  /**
   * `verify`: never trust the stored result, always recompute (hand-off gates). The stored
   * property can be written by anyone with Edit permission, so a gate must not route on it.
   * A recomputed result that differs from the stored one is written back.
   */
  opts: { as: As; force?: boolean; verify?: boolean; now?: () => Date },
): Promise<ScoreOutcome> {
  const started = Date.now();
  const issue = await jira.getIssue<JiraIssue>(opts.as, issueId, scoringFields(settings), [RESULT_PROPERTY_KEY]);
  const issueTypeName = issue.fields.issuetype?.name ?? '';
  if (!isApplicable(issueTypeName, settings)) {
    return { status: 'notApplicable', issueKey: issue.key, issueTypeName };
  }

  const [remoteLinks, childCount] = await Promise.all([
    jira.getRemoteLinks<JiraRemoteLink[]>(opts.as, issueId).catch(() => [] as JiraRemoteLink[]),
    jira.childCount(opts.as, issue.key).catch(() => (issue.fields.subtasks ?? []).length),
  ]);

  const inputs = toIssueInputs(issue, remoteLinks, childCount, settings);
  const stored = storedResult(issue);
  const hash = inputHash(inputs);
  const rubricVersion = effectiveRubricVersion(settings);

  // Results saved before `isEmpty` or `paths` existed are recomputed once (same score, one write).
  // A score stored with a millisecond scoredAt is rewritten once, so nextAiFitScoredAt can find it.
  // So is one without its JQL copy (`index`), or an empty one that still has it (QA M3).
  if (
    stored &&
    !opts.verify &&
    isIndexDate(stored.scoredAt) &&
    indexCurrent(stored) &&
    !needsRescore(stored, hash, rubricVersion, opts.force)
  ) {
    log({ fn: 'scoreForIssue', issueId, rubricVersion, score: stored.score, ms: Date.now() - started, code: 'FRESH' });
    return { status: 'scored', issueKey: issue.key, result: stored, propertyWriteFailed: false, changed: false, isEmpty: isEmptyWorkItem(inputs) };
  }

  const computed = scoreIssue(inputs, settings);
  const result: StoredResult = withIndex({ ...computed, scoredAt: indexDate(opts.now?.() ?? new Date()), isEmpty: isEmptyWorkItem(inputs) });
  const sameAsStored =
    stored !== null &&
    isIndexDate(stored.scoredAt) &&
    JSON.stringify({ ...stored, scoredAt: undefined }) === JSON.stringify({ ...result, scoredAt: undefined });

  let propertyWriteFailed = false;
  if (!sameAsStored || opts.force) {
    try {
      await jira.setProperty('app', issueId, RESULT_PROPERTY_KEY, result);
    } catch (e) {
      propertyWriteFailed = true;
      log({ fn: 'scoreForIssue', issueId, rubricVersion, code: 'PROPERTY_WRITE_FAILED', status: (e as { status?: number }).status });
    }
  }
  log({ fn: 'scoreForIssue', issueId, rubricVersion, score: result.score, ms: Date.now() - started, code: 'SCORED' });
  return { status: 'scored', issueKey: issue.key, result, propertyWriteFailed, changed: !sameAsStored, isEmpty: isEmptyWorkItem(inputs) };
}
