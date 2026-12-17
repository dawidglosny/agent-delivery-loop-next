/** Lower-case, Unicode NFKC, collapsed whitespace (spec §4.2 "Normalization"). */
export function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const regexCache = new Map<string, RegExp>();

/**
 * Word-boundary regex that works for Polish letters too (JS \b is ASCII-only).
 * A boundary is any position not next to a letter, digit or underscore.
 */
function termRegex(term: string): RegExp {
  let re = regexCache.get(term);
  if (!re) {
    re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(normalize(term))}(?![\\p{L}\\p{N}_])`, 'gu');
    regexCache.set(term, re);
  }
  re.lastIndex = 0;
  return re;
}

/** Number of matches of all terms in already-normalized text. */
export function countMatches(normalizedText: string, terms: readonly string[]): number {
  let n = 0;
  for (const term of terms) {
    if (!term.trim()) continue;
    n += normalizedText.match(termRegex(term))?.length ?? 0;
  }
  return n;
}

/** Terms (in dictionary order) that occur in already-normalized text. */
export function matchedTerms(normalizedText: string, terms: readonly string[]): string[] {
  return terms.filter((t) => t.trim() && termRegex(t).test(normalizedText));
}

export const containsAny = (normalizedText: string, terms: readonly string[]): boolean =>
  matchedTerms(normalizedText, terms).length > 0;

/** Words: whitespace-separated tokens that contain a letter or a digit. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Lower-cased host of an https/http URL, or null. */
export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isDesignUrl(url: string, designDomains: readonly string[]): boolean {
  const host = hostOf(url);
  if (!host) return false;
  return designDomains.some((d) => {
    const domain = d.toLowerCase();
    return host === domain || host.endsWith(`.${domain}`);
  });
}
