// KAN-17: pins how AI-Fit matches dictionary terms (src/aifit/engine/text.ts).
// These rules decide which work items get risk flags, so a change to them
// has to update this file on purpose. KAN-19 did that for English plurals and
// for terms made of punctuation; those tests say "changed on purpose in KAN-19".
// Related helpers (hostOf, isDesignUrl, Given/When/Then) stay in engine.test.ts.
import { describe, expect, it } from 'vitest';
import { DEFAULT_DICTIONARIES } from '../../src/aifit/engine/settings';
import { containsAny, countMatches, matchedTerms, normalize, takesPlural } from '../../src/aifit/engine/text';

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
    expect(has('card2 and 2card', 'card')).toBe(false);
    expect(has('card_id', 'card')).toBe(false);
    // Changed on purpose in KAN-19: the plural matches now.
    expect(has('Show the cards', 'card')).toBe(true);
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

  it('matches a term made of punctuation right after a word', () => {
    // Changed on purpose in KAN-19: the boundary is checked only on a side where the term
    // starts or ends with a letter, digit or underscore. Before, "decided???" did not match.
    expect(has('Is this decided???', '???')).toBe(true);
    expect(has('Is this decided? ???', '???')).toBe(true);
    expect(has('Is this decided?', '???')).toBe(false);
  });

  it('keeps the boundary on terms with punctuation inside (unchanged in KAN-19)', () => {
    expect(has('Move CI/CD now', 'ci/cd')).toBe(true);
    expect(has('xci/cd', 'ci/cd')).toBe(false);
    expect(has('ci/cdx', 'ci/cd')).toBe(false);
    expect(has('Fix the Sign-in page', 'sign-in')).toBe(true);
    expect(has('resign-in', 'sign-in')).toBe(false);
    expect(has('sign-inx', 'sign-in')).toBe(false);
    expect(has('a user-friendly form', 'user-friendly')).toBe(true);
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

  it('gives no plural to terms with Polish letters; ASCII-only Polish terms follow the rule (KAN-19)', () => {
    expect(has('hasłos', 'hasło')).toBe(false);
    expect(has('płatnośćs', 'płatność')).toBe(false);
    // "faktura" has only a–z letters, so "fakturas" matches. Not a real word, so harmless.
    expect(has('fakturas', 'faktura')).toBe(true);
    expect(has('faktury', 'faktura')).toBe(false); // Polish inflection stays out of scope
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
    expect(has('credit card', 'credit cards')).toBe(false);
  });

  it('match the plural of their last word', () => {
    // Changed on purpose in KAN-19: before, "credit cards" did not match "credit card".
    expect(has('Store credit cards', 'credit card')).toBe(true);
    expect(has('Retry failed card payments', 'card payment')).toBe(true);
    expect(has('Two open questions remain', 'open question')).toBe(true);
    expect(has('Mask email addresses', 'email address')).toBe(true);
    expect(has('credits card', 'credit card')).toBe(false); // only the last word
  });
});

describe('English plurals (KAN-19)', () => {
  it('match -s and -es', () => {
    // Changed on purpose in KAN-19: KAN-17 pinned "payment" not matching "payments".
    expect(has('Retry failed payments', 'payment')).toBe(true);
    expect(has('Retry the failed payment', 'payment')).toBe(true);
    expect(has('Issue refunds', 'refund')).toBe(true);
    expect(has('Send invoices', 'invoice')).toBe(true);
    expect(has('Hash the passwords', 'password')).toBe(true);
    expect(has('Fix the boxes', 'box')).toBe(true);
  });

  it('keep the whole-word rule around the plural', () => {
    expect(has('postcards', 'card')).toBe(false);
    expect(has('payments2', 'payment')).toBe(false);
    expect(has('paymentsx', 'payment')).toBe(false);
    expect(has('payment_ids', 'payment')).toBe(false);
    expect(has('paymentss', 'payment')).toBe(false);
    expect(has('payments, refunds.', 'refund')).toBe(true);
  });

  it('need a last word of at least 3 letters', () => {
    expect(has('uis', 'ui')).toBe(false);
    expect(has('uxes', 'ux')).toBe(false);
    expect(has('Aces', 'ac')).toBe(false); // would mark an "Aces" heading as acceptance criteria
    expect(has('jwts', 'jwt')).toBe(true);
  });

  it('applies only to terms that end in an ASCII letter', () => {
    expect(takesPlural('payment')).toBe(true);
    expect(takesPlural('card payment')).toBe(true);
    expect(takesPlural('???')).toBe(false);
    expect(takesPlural('ci/cd')).toBe(true);
    expect(takesPlural('hasło')).toBe(false);
    expect(takesPlural('bezpieczeństwo')).toBe(false);
    expect(takesPlural('ui')).toBe(false);
    expect(takesPlural('web 2')).toBe(false);
  });

  it('covers every default term as listed in the KAN-19 PR, plus the Polish forms of QA L19', () => {
    const excluded = Object.values(DEFAULT_DICTIONARIES)
      .flat()
      .filter((t) => !takesPlural(normalize(t)));
    const polishForms = [
      'bezpieczeństwa',
      'bezpieczeństwem',
      'bezpieczeństwie',
      'bezpieczeństwu',
      'fakturą',
      'fakturę',
      'infrastrukturą',
      'infrastrukturę',
      'migracją',
      'migrację',
      'płatności',
      'płatnościach',
      'płatnościami',
      'płatnościom',
      'płatnością',
      'uprawnień',
    ];
    expect([...new Set(excluded)].sort()).toEqual(
      ['???', 'ac', 'bezpieczeństwo', 'hasło', 'płatność', 'ui', 'ux', ...polishForms].sort(),
    );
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
