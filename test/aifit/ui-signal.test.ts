// KAN-24: the bare word "form" in the ui dictionary also means shape or version
// ("in their exact form"), so running text raised a false interface signal (C3.4).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, scoreIssue } from '../../src/aifit/engine';
import { extractFeatures } from '../../src/aifit/engine/features';
import { DEFAULT_DICTIONARIES, LEGACY_PAYMENTS_V1, LEGACY_UI_V1, mergeSettings } from '../../src/aifit/engine/settings';
import { countMatches, matchedTerms, normalize } from '../../src/aifit/engine/text';
import type { IssueInputs, Settings } from '../../src/aifit/engine/types';
import { DEMO_ITEMS } from '../../src/admin/demo';
import * as F from './fixtures';

const S = DEFAULT_SETTINGS;
const UI = DEFAULT_DICTIONARIES.ui;
const withText = (summary: string, ...body: string[]): IssueInputs => F.base({ summary, descriptionAdf: F.doc(...body.map((b) => F.p(b))) });
const uiSignal = (i: IssueInputs, s: Settings = S) => extractFeatures(i, s).uiSignal;
const hasDesignGap = (i: IssueInputs, s: Settings = S) => scoreIssue(i, s).gaps.some((g) => g.id === 'C3.4');

describe('ui dictionary without the bare "form"', () => {
  it('drops the bare word and keeps the other terms', () => {
    expect(UI).not.toContain('form');
    for (const t of ['ui', 'frontend', 'ux', 'design', 'screen', 'mobile', 'web']) expect(UI).toContain(t);
  });

  it.each([
    'web form',
    'input form',
    'form field',
    'form component',
    'form validation',
    'sign-up form',
    'signup form',
    'registration form',
    'login form',
    'contact form',
    'feedback form',
    'search form',
    'settings form',
  ])('matches the input-page phrase "%s"', (phrase) => {
    expect(matchedTerms(normalize(`Update the ${phrase} today`), UI)).toContain(phrase);
  });

  it('matches plurals through the plural rule, so they are not listed', () => {
    const text = normalize('Two web forms, the form fields and shared form components');
    expect(matchedTerms(text, UI)).toEqual(expect.arrayContaining(['web form', 'form field', 'form component']));
    expect(UI).not.toContain('web forms');
    expect(UI).not.toContain('form fields');
  });

  it('leaves payment and checkout forms to the payments domain', () => {
    expect(UI).not.toContain('payment form');
    expect(UI).not.toContain('checkout form');
  });

  it.each([
    ['Keep the values in their exact form', 'Use the plural form of each term.'],
    ['Store each answer in raw form', 'Accept other forms of payment later.'],
    ['Return the data in tabular form', 'The design of the schema stays as it is.'],
  ])('does not raise the signal for running text: %s', (summary, body) => {
    const i = withText(summary, body);
    expect(uiSignal(i)).toBe(false);
    expect(hasDesignGap(i)).toBe(false);
  });

  it('raised the signal for the same running text with the old list', () => {
    const old = mergeSettings({ dictionaries: { ...DEFAULT_DICTIONARIES, ui: ['ui', 'frontend', 'ux', 'design', 'screen', 'form', 'mobile', 'web', 'x'] } } as Partial<Settings>);
    expect(uiSignal(withText('Keep the values in their exact form', 'Use the plural form of each term.'), old)).toBe(true);
  });

  it('still raises the signal for real interface work', () => {
    expect(uiSignal(withText('Create user registration form', 'Reuse the form components from the design system.'))).toBe(true);
    expect(uiSignal(withText('Add a search form', 'Validate the form fields on blur.'))).toBe(true);
  });

  it('keeps the signal and the design gap for KAN-7 (demo item "signup")', () => {
    const demo = DEMO_ITEMS.find((d) => d.ref === 'signup')!;
    const i = F.base({ summary: demo.summary, descriptionAdf: demo.description, labels: demo.labels });
    const text = normalize(`${demo.summary}\nBuild the sign-up form with email and password, including field validation. Reuse the form components from the design system so the page matches the rest of the app. The form posts to the existing accounts endpoint in api/accounts.ts.`);
    expect(matchedTerms(text, UI)).toEqual(['design', 'form component', 'sign-up form', 'registration form']);
    expect(countMatches(text, UI)).toBe(4);
    expect(uiSignal(i)).toBe(true);
    expect(hasDesignGap(i)).toBe(true);
  });
});

describe('stored settings with the old default ui list', () => {
  const saved = (ui: string[]) => ({ dictionaries: { ...DEFAULT_DICTIONARIES, ui } }) as Partial<Settings>;

  it('read the untouched old default as the new default', () => {
    const s = mergeSettings(saved([...LEGACY_UI_V1]));
    expect(s.dictionaries.ui).toEqual(DEFAULT_DICTIONARIES.ui);
    expect(uiSignal(withText('Keep the values in their exact form', 'Use the plural form of each term.'), s)).toBe(false);
  });

  it('keep a list the admin changed: an extra term, or the same terms in another order', () => {
    const custom = [...LEGACY_UI_V1, 'widget'];
    expect(mergeSettings(saved(custom)).dictionaries.ui).toEqual(custom);
    // Order-sensitive, as for payments (KAN-16): another order is a change too.
    const reordered = [...LEGACY_UI_V1].reverse();
    expect(mergeSettings(saved(reordered)).dictionaries.ui).toEqual(reordered);
    expect(uiSignal(withText('Keep the values in their exact form', 'Use the plural form of each term.'), mergeSettings(saved(reordered)))).toBe(true);
  });

  it('upgrade both old lists at once, each on its own', () => {
    const s = mergeSettings({ dictionaries: { ...DEFAULT_DICTIONARIES, ui: [...LEGACY_UI_V1], payments: [...LEGACY_PAYMENTS_V1] } } as Partial<Settings>);
    expect(s.dictionaries.ui).toEqual(DEFAULT_DICTIONARIES.ui);
    expect(s.dictionaries.payments).toEqual(DEFAULT_DICTIONARIES.payments);
    const one = mergeSettings({ dictionaries: { ...DEFAULT_DICTIONARIES, ui: ['ui'], payments: [...LEGACY_PAYMENTS_V1] } } as Partial<Settings>);
    expect(one.dictionaries.ui).toEqual(['ui']);
    expect(one.dictionaries.payments).toEqual(DEFAULT_DICTIONARIES.payments);
  });
});
