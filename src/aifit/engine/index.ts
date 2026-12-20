import { extractAdf } from './adf';
import { extractFeatures } from './features';
import { extractPaths } from './paths';
import { inScopeText } from './scope';
import { inputHash } from './hash';
import { score } from './rubric';
import type { IssueInputs, ScoreResult, Settings } from './types';

export * from './types';
export { DEFAULT_SETTINGS, effectiveRubricVersion, nextSettings, validateSettings } from './settings';
export { inputHash } from './hash';
export { extractPaths, pathKind, type PathHint, type PathKind } from './paths';

export const isApplicable = (issueTypeName: string, settings: Pick<Settings, 'enabledIssueTypes'>): boolean =>
  settings.enabledIssueTypes.includes(issueTypeName);

/** Pure, deterministic scoring: same inputs and settings, same result (AF-FR-07). */
export function scoreIssue(inputs: IssueInputs, settings: Settings): ScoreResult {
  const result = score(extractFeatures(inputs, settings), settings, inputHash(inputs));
  // File paths named in the summary and description, for the lane-fit check. They don't change the score.
  // Out-of-scope sections are skipped: a file the work item excludes is not a file it changes (KAN-16).
  const description = inScopeText(extractAdf(inputs.descriptionAdf), settings.dictionaries.scope);
  return { ...result, paths: extractPaths(`${inputs.summary}\n${description}`) };
}

/** True when a stored result no longer matches the inputs or the rubric (AF-FR-02). */
export const isStale = (
  stored: Pick<ScoreResult, 'inputHash' | 'rubricVersion'> | null | undefined,
  hash: string,
  rubricVersion: number,
): boolean => !stored || stored.inputHash !== hash || stored.rubricVersion !== rubricVersion;

/**
 * Whether a stored result must be computed again: forced, missing, stale, or saved before `isEmpty`
 * or `paths` existed (recomputed once; the score stays the same).
 */
export const needsRescore = (
  stored: (Pick<ScoreResult, 'inputHash' | 'rubricVersion' | 'paths'> & { isEmpty?: boolean }) | null | undefined,
  hash: string,
  rubricVersion: number,
  force = false,
): boolean => force || !stored || stored.isEmpty === undefined || stored.paths === undefined || isStale(stored, hash, rubricVersion);
