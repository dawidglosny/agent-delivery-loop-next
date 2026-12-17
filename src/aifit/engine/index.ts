import { extractFeatures } from './features';
import { inputHash } from './hash';
import { score } from './rubric';
import type { IssueInputs, ScoreResult, Settings } from './types';

export * from './types';
export { DEFAULT_SETTINGS, effectiveRubricVersion, nextSettings, validateSettings } from './settings';
export { inputHash } from './hash';

export const isApplicable = (issueTypeName: string, settings: Settings): boolean =>
  settings.enabledIssueTypes.includes(issueTypeName);

/** Pure, deterministic scoring: same inputs and settings, same result (AF-FR-07). */
export function scoreIssue(inputs: IssueInputs, settings: Settings): ScoreResult {
  return score(extractFeatures(inputs, settings), settings, inputHash(inputs));
}

/** True when a stored result no longer matches the inputs or the rubric (AF-FR-02). */
export const isStale = (
  stored: Pick<ScoreResult, 'inputHash' | 'rubricVersion'> | null | undefined,
  hash: string,
  rubricVersion: number,
): boolean => !stored || stored.inputHash !== hash || stored.rubricVersion !== rubricVersion;
