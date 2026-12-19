/** Lower-case, Unicode NFKC, collapsed whitespace (spec §4.2 "Normalization"). */
export function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const regexCache = new Map<string, RegExp>();

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/**
 * English plural (KAN-19): "payment" also matches "payments", "invoice" matches "invoices",
 * "email address" matches "email addresses". Only for a term that ends in an ASCII letter,
 * has no other letters outside a–z (so Polish terms such as "hasło" keep their exact form),
 * and whose last word has at least 3 letters ("ac" must not match "aces").
 * Irregular plurals and Polish inflection are not covered.
 */
export function takesPlural(normalizedTerm: string): boolean {
  if (!/[a-z]$/.test(normalizedTerm) || /[^\x00-\x7f]/.test(normalizedTerm)) return false;
  const last = normalizedTerm.split(' ').pop() ?? '';
  return (last.match(/[a-z]/g)?.length ?? 0) >= 3;
}

/**
 * Whole-word regex that works for Polish letters too (JS \b is ASCII-only).
 * A boundary is any position not next to a letter, digit or underscore. It is checked
 * only on a side where the term itself starts or ends with one (KAN-19): a term made of
 * punctuation, such as "???", matches right after a word ("decided???").
 */
function termRegex(term: string): RegExp {
  let re = regexCache.get(term);
  if (!re) {
    const t = normalize(term);
    const before = WORD_CHAR.test(t.charAt(0)) ? '(?<![\\p{L}\\p{N}_])' : '';
    const plural = takesPlural(t) ? '(?:s|es)?' : '';
    const after = WORD_CHAR.test(t.charAt(t.length - 1)) || plural ? '(?![\\p{L}\\p{N}_])' : '';
    re = new RegExp(`${before}${escapeRegex(t)}${plural}${after}`, 'gu');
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

/**
 * True when already-normalized text is exactly one term, or its plural (KAN-19 rules).
 * Used to recognise a label or a heading made of a dictionary term (KAN-20).
 */
export function isWholeTerm(normalizedText: string, term: string): boolean {
  if (!term.trim()) return false;
  return new RegExp(`^(?:${termRegex(term).source})$`, 'u').test(normalizedText);
}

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
