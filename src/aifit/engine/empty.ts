// Pure: the one definition of "nothing to score but the summary", shared by AI-Fit and Task Poker.
import { extractAdf, plainText } from './adf';
import type { IssueInputs } from './types';

/** A work item with neither a description nor acceptance criteria. */
export const isEmptyWorkItem = (i: Pick<IssueInputs, 'descriptionAdf' | 'acFieldValue'>): boolean =>
  !i.acFieldValue?.trim() && !plainText(extractAdf(i.descriptionAdf)).trim();
