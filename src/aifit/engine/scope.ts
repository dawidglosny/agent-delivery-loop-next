// Text outside the out-of-scope sections, for path extraction (KAN-16). Pure, no Forge imports.
import type { AdfExtract } from './adf';
import { containsAny, normalize } from './text';

/**
 * The description's lines without any section whose heading names it out of scope
 * (the scope dictionary from settings: "Out of scope", "Non-goals", "Poza zakresem"…).
 * A section runs from its heading, real or a bold pseudo heading, to the next heading.
 * Files named there are ones the work item says it will not touch, so they are not paths it changes.
 */
export function inScopeText(x: AdfExtract, scopeTerms: readonly string[]): string {
  const excluded = new Set<number>();
  x.headings.forEach((h, i) => {
    if (containsAny(normalize(h.text), scopeTerms)) excluded.add(i);
  });
  return x.lines
    .filter((l) => !excluded.has(l.headingIndex))
    .map((l) => l.text)
    .join('\n');
}
