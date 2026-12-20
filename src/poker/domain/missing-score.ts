// Why a work item has no AI-Fit score in Task Poker. Pure, no Forge imports.
// Display only: gates and the lane guard still see a missing score as null (fail closed).
import { isEmptyWorkItem } from '../../aifit/engine/empty';
import type { IssueInputs } from '../../aifit/engine/types';

/**
 * empty: known to have no description and no acceptance criteria. unscored: has content, never scored.
 * notApplicable: AI-Fit does not score this work type (admin setting). unknown: could not tell.
 */
export type MissingScore = 'empty' | 'unscored' | 'notApplicable' | 'unknown';

/** `content` is null when the work item could not be read. */
export function classifyMissingScore(content: Pick<IssueInputs, 'descriptionAdf' | 'acFieldValue'> | null): MissingScore {
  if (!content) return 'unknown';
  return isEmptyWorkItem(content) ? 'empty' : 'unscored';
}

/** `issueType`: the work type's name, for notApplicable ("Epic"). */
export function missingScoreNote(kind: MissingScore, issueType?: string): string {
  switch (kind) {
    case 'notApplicable':
      return `AI-Fit doesn't score ${issueType ? `${issueType} work items` : 'this work type'}, so there is no score to delegate on. A Jira admin can enable the type in Agent Delivery Loop settings (Next).`;
    case 'empty':
      return 'No AI-Fit score yet. Add a description and acceptance criteria first.';
    case 'unscored':
      return 'This work item has not been scored yet. Open the AI-Fit panel to score it, or use the "Score … unscored" button on the Delegation board.';
    default:
      return 'No AI-Fit score yet.';
  }
}
