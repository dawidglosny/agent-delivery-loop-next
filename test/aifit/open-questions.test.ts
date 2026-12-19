// KAN-20: an open-question label or heading that only says there are none is not
// an unresolved decision. Running text keeps counting (KAN-19 rules).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, scoreIssue } from '../../src/aifit/engine';
import { extractAdf } from '../../src/aifit/engine/adf';
import { NOTHING_MARKERS, isEmptyLabel, openQuestionTerms } from '../../src/aifit/engine/open-questions';
import { gapCopy } from '../../src/aifit/copy';
import * as F from './fixtures';

const T = DEFAULT_SETTINGS.dictionaries.openQuestion;
const terms = (summary: string, ...body: Parameters<typeof F.doc>) => openQuestionTerms(summary, extractAdf(F.doc(...body)), T);
const para = (...lines: string[]) => lines.map((l) => F.p(l));

describe('empty labels', () => {
  it.each(NOTHING_MARKERS)('"Open questions: %s" does not count', (m) => {
    expect(isEmptyLabel(`Open questions: ${m}`, T)).toBe(true);
    expect(isEmptyLabel(`Open questions: ${m.toUpperCase()}.`, T)).toBe(true);
    expect(terms('', ...para(`Open questions: ${m}`))).toEqual([]);
  });

  it('an empty label, a bulleted label and the singular do not count', () => {
    expect(terms('', ...para('Open questions:'))).toEqual([]);
    expect(terms('', F.ul('Open questions: -', 'Status: completed'))).toEqual([]);
    expect(terms('', ...para('- Open questions:'))).toEqual([]);
    expect(terms('', ...para('Open question: none;'))).toEqual([]);
    expect(terms('', ...para('TODO: n/a'))).toEqual([]);
  });

  it('a Polish label with a Polish marker does not count', () => {
    expect(terms('', ...para('Do ustalenia: brak'))).toEqual([]);
    expect(terms('', ...para('Do ustalenia: nie ma.'))).toEqual([]);
  });

  it('a label with real content still counts', () => {
    expect(terms('', ...para('Open questions: who signs off the copy?'))).toEqual(['open question']);
    expect(terms('', ...para('Open questions: none yet, TBD'))).toEqual(['tbd', 'open question']);
    expect(terms('', ...para('Do ustalenia: termin wdrożenia'))).toEqual(['do ustalenia']);
  });

  it('a label whose name is more than the term still counts', () => {
    expect(isEmptyLabel('Known open questions: none', T)).toBe(false);
    expect(terms('', ...para('Known open questions: none'))).toEqual(['open question']);
  });
});

describe('headings', () => {
  it('a heading with an empty or marker-only section does not count', () => {
    expect(terms('', F.h('Open questions'), F.h('Notes'), F.p('Nothing else.'))).toEqual([]);
    expect(terms('', F.h('Open questions'), F.p('None.'))).toEqual([]);
    expect(terms('', F.h('Open questions:'), F.ul('-'), F.h('Notes'), F.p('x'))).toEqual([]);
  });

  it('a bold pseudo heading with a marker does not count', () => {
    expect(terms('', F.p(F.t('Open questions:', 'strong'), ' none'))).toEqual([]);
    expect(terms('', F.p(F.t('Open questions:', 'strong'), ' who approves?'))).toEqual(['open question']);
  });

  it('a heading with real content still counts', () => {
    expect(terms('', F.h('Open questions'), F.ul('Who signs off the copy?'))).toEqual(['open question']);
    expect(terms('', F.h('Open questions'), F.p('None.'), F.p('Maybe the copy.'))).toEqual(['open question']);
  });
});

describe('running text keeps counting (unchanged)', () => {
  it('mentions, plurals and punctuation terms', () => {
    expect(terms('', ...para('There are no open questions.'))).toEqual(['open question']);
    expect(terms('', ...para('Error states are TBD'))).toEqual(['tbd']);
    expect(terms('', ...para('Is this decided???'))).toEqual(['???']);
    expect(terms('', ...para('Two todos remain'))).toEqual(['todo']);
    expect(terms('', ...para('This is open', 'question for later'))).toEqual(['open question']); // across lines, as before
  });

  it('code is ignored as before', () => {
    expect(terms('', F.code('// TODO: later'))).toEqual([]);
  });
});

describe('summary', () => {
  it('is read as one more line', () => {
    expect(terms('Open questions: none')).toEqual([]);
    expect(terms('Open questions: who signs off?')).toEqual(['open question']);
    expect(terms('Fix the TBD copy')).toEqual(['tbd']);
  });
});

describe('scoring and the C4 reason', () => {
  const S = DEFAULT_SETTINGS;
  const c4gap = (summary: string, ...body: Parameters<typeof F.doc>) =>
    scoreIssue(F.base({ summary, descriptionAdf: F.doc(...body) }), S).gaps.find((g) => g.id === 'C4.2');

  it('drops the gap for an empty label and names the terms when it fires', () => {
    expect(c4gap('Fix it', ...para('Open questions: none'))).toBeUndefined();
    const g = c4gap('Fix it', ...para('Open questions: who signs off?', 'Copy is TBD'));
    expect(g?.params).toEqual({ terms: ['tbd', 'open question'] });
    expect(gapCopy(g!).title).toBe('Open questions in description: tbd, open question');
  });

  it('keeps the old title for results saved before KAN-20', () => {
    expect(gapCopy({ id: 'C4.2', missing: 5, action: null }).title).toBe('Open questions in description');
    expect(gapCopy({ id: 'C4.2', missing: 5, action: null, params: { terms: [] } }).title).toBe('Open questions in description');
  });
});
