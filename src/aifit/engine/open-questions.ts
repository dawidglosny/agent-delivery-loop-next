// Open questions that are really open (KAN-20). Pure, no Forge imports.
// A label or a heading that only says there are none ("Open questions: none",
// "- Open questions: -", an "Open questions" heading with an empty section) is not
// an unresolved decision. Every other mention counts as before (KAN-19 rules).
import type { AdfExtract } from './adf';
import { isWholeTerm, matchedTerms, normalize } from './text';

/** Values that say "nothing here". Compared after normalize and without trailing . ; ! */
export const NOTHING_MARKERS = ['none', 'no', 'n/a', '-', '—', 'brak', 'nie ma'];

const BULLET = /^[-*•–]\s+/;

const isNothing = (value: string): boolean => {
  const v = normalize(value).replace(/[.;!]+$/, '').trim();
  return v === '' || NOTHING_MARKERS.includes(v);
};

const isTermOnly = (text: string, terms: readonly string[]): boolean => {
  const t = normalize(text).replace(/[:：]\s*$/, '').trim();
  return t !== '' && terms.some((term) => isWholeTerm(t, term));
};

/** "<term>: <nothing>", after an optional list bullet. */
export function isEmptyLabel(line: string, terms: readonly string[]): boolean {
  const text = normalize(line).replace(BULLET, '');
  const colon = text.search(/[:：]/);
  if (colon <= 0) return false;
  return isTermOnly(text.slice(0, colon), terms) && isNothing(text.slice(colon + 1));
}

/**
 * The open-question terms that still count, in dictionary order. The summary is read as
 * one more line. Kept lines are joined and normalized as before, so a phrase split over
 * two lines still matches.
 */
export function openQuestionTerms(summary: string, x: AdfExtract, terms: readonly string[]): string[] {
  const lines = x.lines.filter((l) => l.kind !== 'code');
  const emptySections = new Set<number>();
  x.headings.forEach((h, i) => {
    if (!isTermOnly(h.text, terms)) return;
    const body = lines.filter((l) => l.headingIndex === i && l.kind !== 'heading');
    if (body.every((l) => isNothing(l.textNoCode.replace(BULLET, '')))) emptySections.add(i);
  });
  const kept = lines
    .filter((l) => !emptySections.has(l.headingIndex))
    .map((l) => l.textNoCode)
    .filter((t) => !isEmptyLabel(t, terms));
  const head = isEmptyLabel(summary, terms) ? [] : [summary];
  return matchedTerms(normalize([...head, ...kept].join('\n')), terms);
}
