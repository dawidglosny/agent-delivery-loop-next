// KAN-17: pins how AI-Fit matches dictionary terms (src/aifit/engine/text.ts).
// These rules decide which work items get risk flags, so a change to them
// (for example plural forms) has to update this file on purpose.
// Related helpers (hostOf, isDesignUrl, Given/When/Then) stay in engine.test.ts.
import { describe, expect, it } from 'vitest';
import { containsAny, countMatches, matchedTerms, normalize } from '../../src/aifit/engine/text';

/** The engine always normalizes text before matching; so do these tests. */
const has = (text: string, term: string) => containsAny(normalize(text), [term]);

describe('normalize', () => {
  it('lower-cases, applies NFKC, collapses whitespace and trims', () => {
    expect(normalize('  Ｆｕｌｌ\twidth \n TEXT ')).toBe('full width text');
    expect(normalize('PŁATNOŚĆ  i\r\nHASŁO')).toBe('płatność i hasło');
    expect(normalize('ﬁle')).toBe('file'); // NFKC ligature
    expect(normalize('')).toBe('');
  });
});

describe('whole-word matching', () => {
  it('matches a word with no letter, digit or underscore on either side', () => {
    expect(has('Say "Not reviewed" on a Landed card', 'card')).toBe(true);
    expect(has('card', 'card')).toBe(true);
    expect(has('Send a postcard', 'card')).toBe(false);
    expect(has('Show the cards', 'card')).toBe(false);
    expect(has('card2 and 2card', 'card')).toBe(false);
    expect(has('card_id', 'card')).toBe(false);
  });

  it('does not match plurals today ("payment" vs "payments")', () => {
    // Current behaviour, not a goal: a later change to plural forms must update this test.
    expect(has('Retry failed payments', 'payment')).toBe(false);
    expect(has('Retry the failed payment', 'payment')).toBe(true);
  });

  it('treats hyphens, slashes and punctuation as boundaries', () => {
    expect(has('Fix the Sign-in page', 'sign-in')).toBe(true);
    expect(has('card-holder name', 'card')).toBe(true); // a hyphen is a boundary
    expect(has('Payment, billing.', 'payment')).toBe(true);
    expect(has('Payment, billing.', 'billing')).toBe(true);
    expect(has('the "card" field', 'card')).toBe(true);
    expect(has("the 'card' field", 'card')).toBe(true);
    expect(has('(card) [card] {card}', 'card')).toBe(true);
    expect(has('card: yes; card!', 'card')).toBe(true);
    expect(has('Move CI/CD to the new runner', 'ci/cd')).toBe(true);
    expect(has('Is this decided ???', '???')).toBe(true);
  });

  it('needs a boundary even for terms made of punctuation (current behaviour)', () => {
    // "???" right after a word is not matched: the boundary rule looks for a letter, digit
    // or underscore next to the term, whatever the term starts or ends with.
    expect(has('Is this decided???', '???')).toBe(false);
    expect(has('Is this decided? ???', '???')).toBe(true);
  });

  it('escapes regex characters in terms', () => {
    expect(has('a.b', 'a.b')).toBe(true);
    expect(has('axb', 'a.b')).toBe(false);
    expect(has('c++ code', 'c++')).toBe(true);
  });
});

describe('Polish letters and normalization', () => {
  it('matches Polish terms regardless of case, on Polish word boundaries', () => {
    expect(has('PŁATNOŚĆ kartą', 'płatność')).toBe(true);
    expect(has('Zmiana Hasło użytkownika', 'hasło')).toBe(true);
    expect(has('HASŁO', 'Hasło')).toBe(true); // the term is normalized too
    expect(has('Hasłowanie', 'hasło')).toBe(false); // ł and o are letters, so no boundary
    expect(has('płatności', 'płatność')).toBe(false); // inflected forms are not matched
  });

  it('matches a term written with extra spaces or in another case', () => {
    expect(has('This is out of scope.', 'out  of   scope')).toBe(true);
    expect(has('Out Of Scope', 'OUT OF SCOPE')).toBe(true);
    expect(has('Ｃａｒｄ number', 'card number')).toBe(true); // full-width text, NFKC
  });

  it('needs normalized text: raw upper-case text does not match', () => {
    // The engine always calls normalize first; the helpers do not do it for the text.
    expect(containsAny('PAYMENT', ['payment'])).toBe(false);
    expect(containsAny(normalize('PAYMENT'), ['payment'])).toBe(true);
  });
});

describe('phrases', () => {
  it('match across a line break after normalization', () => {
    expect(has('This is out of\nscope for now', 'out of scope')).toBe(true);
    expect(has('This is out of\r\n  scope', 'out of scope')).toBe(true);
    expect(containsAny('out of\nscope', ['out of scope'])).toBe(false); // only after normalize
  });

  it('do not match a partial phrase', () => {
    expect(has('out of the scope', 'out of scope')).toBe(false);
    expect(has('credit cards', 'credit card')).toBe(false);
  });
});

describe('countMatches', () => {
  it('counts every occurrence of every term', () => {
    expect(countMatches(normalize('UI and ui, but not build'), ['ui'])).toBe(2);
    expect(countMatches(normalize('card, card. CARD; postcard'), ['card'])).toBe(3);
    expect(countMatches(normalize('payment and billing and payment'), ['payment', 'billing'])).toBe(3);
    expect(countMatches(normalize('nothing here'), ['payment'])).toBe(0);
  });

  it('skips empty and whitespace-only terms', () => {
    expect(countMatches(normalize('a b c'), ['', '   ', 'b'])).toBe(1);
  });

  it('gives the same answer on repeated calls (the cached regex is reset)', () => {
    const text = normalize('card card');
    expect(countMatches(text, ['card'])).toBe(2);
    expect(countMatches(text, ['card'])).toBe(2);
    expect(containsAny(text, ['card'])).toBe(true);
    expect(containsAny(text, ['card'])).toBe(true);
  });
});

describe('matchedTerms and containsAny', () => {
  it('matchedTerms keeps dictionary order, not text order, and lists each term once', () => {
    const text = normalize('Refund the invoice, then refund again');
    expect(matchedTerms(text, ['payment', 'invoice', 'refund'])).toEqual(['invoice', 'refund']);
    expect(matchedTerms(text, ['refund', 'invoice'])).toEqual(['refund', 'invoice']);
  });

  it('matchedTerms skips empty terms', () => {
    expect(matchedTerms(normalize('a b'), ['', '  ', 'a'])).toEqual(['a']);
  });

  it('containsAny is true when any term matches', () => {
    expect(containsAny(normalize('Fix the login page'), ['payment', 'login'])).toBe(true);
    expect(containsAny(normalize('Fix the logo'), ['payment', 'login'])).toBe(false);
    expect(containsAny(normalize('anything'), [])).toBe(false);
    expect(containsAny(normalize('anything'), [''])).toBe(false);
  });
});
