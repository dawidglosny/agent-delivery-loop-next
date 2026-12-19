// Scoring service: fetch inputs, recompute when stale, write the property (AF-FR-02).
import { inputHash, isApplicable, needsRescore, scoreIssue } from './engine';
import { effectiveRubricVersion } from './engine/settings';
import type { Settings, StoredResult } from './engine/types';
import { RESULT_PROPERTY_KEY, scoringFields, storedResult, toIssueInputs, type JiraIssue, type JiraRemoteLink } from './inputs';
import { jira, type As } from '../infra/jira';
import { extractAdf, plainText } from './engine/adf';
import type { IssueInputs } from './engine/types';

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

/** A work item with nothing to score but its summary. */
export const isEmptyWorkItem = (i: IssueInputs) =>
  !i.acFieldValue?.trim() && !plainText(extractAdf(i.descriptionAdf)).trim();

const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));

export async function scoreForIssue(
  issueId: string,
  settings: Settings,
  opts: { as: As; force?: boolean; now?: () => Date },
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
  if (stored && !needsRescore(stored, hash, rubricVersion, opts.force)) {
    log({ fn: 'scoreForIssue', issueId, rubricVersion, score: stored.score, ms: Date.now() - started, code: 'FRESH' });
    return { status: 'scored', issueKey: issue.key, result: stored, propertyWriteFailed: false, changed: false, isEmpty: isEmptyWorkItem(inputs) };
  }

  const computed = scoreIssue(inputs, settings);
  const sameAsStored =
    stored !== null && JSON.stringify({ ...stored, scoredAt: undefined }) === JSON.stringify({ ...computed, scoredAt: undefined, isEmpty: isEmptyWorkItem(inputs) });
  const result: StoredResult = { ...computed, scoredAt: (opts.now?.() ?? new Date()).toISOString(), isEmpty: isEmptyWorkItem(inputs) };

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
