// KAN-16: two false signals. A bare "card" flagged payments, and paths in an
// "Out of scope" section counted as files the work item changes.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, effectiveRubricVersion, scoreIssue } from '../../src/aifit/engine';
import { DEFAULT_DICTIONARIES, LEGACY_PAYMENTS_V1, RUBRIC_CODE_VERSION, mergeSettings } from '../../src/aifit/engine/settings';
import { extractAdf } from '../../src/aifit/engine/adf';
import { inScopeText } from '../../src/aifit/engine/scope';
import type { IssueInputs, Settings } from '../../src/aifit/engine/types';
import { DEMO_ITEMS } from '../../src/admin/demo';
import * as F from './fixtures';

const payments = (r: ReturnType<typeof scoreIssue>) =>
  r.criteria.find((c) => c.id === 'C5')?.domains?.includes('payments') ?? false;
const withText = (summary: string, ...body: string[]): IssueInputs => F.base({ summary, descriptionAdf: F.doc(...body.map((b) => F.p(b))) });
const paths = (r: ReturnType<typeof scoreIssue>) => (r.paths ?? []).map((p) => p.path);
const S = DEFAULT_SETTINGS;

describe('payments dictionary without the bare "card"', () => {
  it('does not flag board or UI cards', () => {
    expect(payments(scoreIssue(withText('Say "Not reviewed" on a Landed card'), S))).toBe(false);
    expect(payments(scoreIssue(withText('Fix the board card layout', 'Each card shows the lane.'), S))).toBe(false);
  });

  it('still flags real payment work', () => {
    expect(payments(scoreIssue(withText('Mask the credit card number in receipts'), S))).toBe(true);
    expect(payments(scoreIssue(withText('Retry failed card payments'), S))).toBe(true);
    expect(payments(scoreIssue(withText('Validate the card number field'), S))).toBe(true);
    expect(payments(scoreIssue(withText('Send the invoice after checkout'), S))).toBe(true);
  });

  it('keeps the payments flag on the KAN-8 demo item', () => {
    const demo = DEMO_ITEMS.find((d) => d.ref === 'payments')!;
    const r = scoreIssue(F.base({ summary: demo.summary, descriptionAdf: demo.description, labels: demo.labels }), S);
    expect(payments(r)).toBe(true);
  });

  it('bumped the code version, so stored results re-score', () => {
    // KAN-16 set 2; KAN-19 (plurals, punctuation-only terms) set 3. Each bump re-scores lazily.
    expect(RUBRIC_CODE_VERSION).toBeGreaterThanOrEqual(2);
    expect(effectiveRubricVersion(S)).toBe(1000 + RUBRIC_CODE_VERSION);
  });
});

describe('stored settings with the old default payments list', () => {
  const saved = (payments: string[]) => ({ dictionaries: { ...DEFAULT_DICTIONARIES, payments } }) as Partial<Settings>;

  it('read the untouched old default as the new default', () => {
    const s = mergeSettings(saved([...LEGACY_PAYMENTS_V1]));
    expect(s.dictionaries.payments).toEqual(DEFAULT_DICTIONARIES.payments);
    expect(s.dictionaries.payments).not.toContain('card');
    expect(payments(scoreIssue(withText('Say "Not reviewed" on a Landed card'), s))).toBe(false);
  });

  it('keep a list the admin changed, even one that still has "card"', () => {
    const custom = [...LEGACY_PAYMENTS_V1, 'stripe'];
    const s = mergeSettings(saved(custom));
    expect(s.dictionaries.payments).toEqual(custom);
    expect(payments(scoreIssue(withText('Say "Not reviewed" on a Landed card'), s))).toBe(true);
    // Same terms in another order is a change too.
    const reordered = [...LEGACY_PAYMENTS_V1].reverse();
    expect(mergeSettings(saved(reordered)).dictionaries.payments).toEqual(reordered);
  });

  it('leave the other dictionaries and missing ones as before', () => {
    const s = mergeSettings({ dictionaries: { auth: ['auth'] } } as Partial<Settings>);
    expect(s.dictionaries.auth).toEqual(['auth']);
    expect(s.dictionaries.payments).toEqual(DEFAULT_DICTIONARIES.payments);
  });
});

describe('paths in out-of-scope sections', () => {
  const strong = (head: string, rest: string) => F.p(F.t(head, 'strong'), rest);

  it('skips a section under an out-of-scope heading, up to the next heading', () => {
    const r = scoreIssue(
      F.base({
        summary: 'Docs: record the first loop',
        descriptionAdf: F.doc(
          F.p('Update docs/ROADMAP.md.'),
          F.h('Out of scope'),
          F.ul('PRIVACY.md and the Devpost draft', 'src/pay.ts'),
          F.h('Scope'),
          F.p('README.md'),
        ),
      }),
      S,
    );
    expect(paths(r)).toEqual(['docs/ROADMAP.md', 'README.md']);
  });

  it('knows every scope term, and bold pseudo headings', () => {
    for (const head of ['Non-goals', 'Not in scope', 'Poza zakresem']) {
      const x = extractAdf(F.doc(F.p('src/a.ts'), F.h(head), F.p('src/b.ts')));
      expect(inScopeText(x, S.dictionaries.scope)).toBe('src/a.ts');
    }
    const x = extractAdf(F.doc(F.p('src/a.ts'), strong('Out of scope:', ' services/export/worker.ts'), F.h('Notes'), F.p('src/c.ts')));
    expect(inScopeText(x, S.dictionaries.scope)).toBe('src/a.ts\nNotes\nsrc/c.ts');
  });

  it('still reads the summary and an in-scope path that is also named out of scope', () => {
    const r = scoreIssue(
      F.base({
        summary: 'Change src/pay.ts',
        descriptionAdf: F.doc(F.h('Out of scope'), F.p('src/pay.ts tests')),
      }),
      S,
    );
    expect(paths(r)).toEqual(['src/pay.ts']);
  });

  it('uses the scope terms from settings', () => {
    const x = extractAdf(F.doc(F.h('Not doing'), F.p('src/b.ts')));
    expect(inScopeText(x, S.dictionaries.scope)).toBe('Not doing\nsrc/b.ts');
    expect(inScopeText(x, ['not doing'])).toBe('');
  });
});
