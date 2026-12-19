// Branch coverage of the ADF extract (src/aifit/engine/adf.ts). The extract feeds
// both AI-Fit and the agent brief, so these tests pin today's behaviour on real
// ADF shapes. They assert single fields of a Line, never whole Line objects, so
// an additive field on Line does not break them.
// Cases marked "PINNED" look odd; they record today's behaviour on purpose and
// are listed in the KAN-22 report. Do not "fix" them here.
import { describe, expect, it } from 'vitest';
import { codeSpan, extractAdf, MAX_DESCRIPTION_CHARS, plainText, plainTextNoCode, type AdfExtract } from '../../src/aifit/engine/adf';
import type { AdfNode } from '../../src/aifit/engine/types';
import * as F from './fixtures';

const node = (n: Record<string, unknown>) => n as unknown as AdfNode;
const fields = (x: AdfExtract) => x.lines.map((l) => ({ kind: l.kind, text: l.text, textNoCode: l.textNoCode, headingIndex: l.headingIndex }));
const listItem = (...content: AdfNode[]) => node({ type: 'listItem', content });
const bullets = (...items: AdfNode[]) => node({ type: 'bulletList', content: items });
const strong = (lead: string, ...rest: (AdfNode | string)[]) => F.p(F.t(lead, 'strong'), ...rest);
const mark = (type: string, attrs?: Record<string, unknown>) => ({ type, ...(attrs ? { attrs } : {}) });

describe('extractAdf: input shapes', () => {
  it('returns an empty extract for a missing or non-object document', () => {
    for (const d of [null, undefined, 'text' as unknown as AdfNode, 42 as unknown as AdfNode]) {
      const x = extractAdf(d);
      expect(x.lines).toHaveLength(0);
      expect(x.headings).toHaveLength(0);
      expect(x.links).toHaveLength(0);
      expect(x.hasCode).toBe(false);
      expect(x.truncated).toBe(false);
    }
  });

  it('skips null children at block and inline level, and nodes without content', () => {
    const x = extractAdf(
      node({
        type: 'doc',
        content: [null, F.p('kept', null as unknown as AdfNode, ' too'), node({ type: 'paragraph' }), node({ type: 'rule' })],
      }),
    );
    expect(fields(x)).toEqual([{ kind: 'paragraph', text: 'kept too', textNoCode: 'kept too', headingIndex: -1 }]);
  });

  it('reads a text node without text as empty', () => {
    const x = extractAdf(F.doc(F.p(node({ type: 'text' }), 'after')));
    expect(x.lines.map((l) => l.text)).toEqual(['after']);
  });
});

describe('extractAdf: inline nodes', () => {
  it('walks an unknown inline node that has text inside it', () => {
    // PINNED: unknown inline nodes are traversed for text (spec §7.5); marks on the
    // inner text still apply, so inner code stays out of textNoCode.
    const x = extractAdf(
      F.doc(F.p('Before ', node({ type: 'inlineFuture', content: [F.t('inner '), F.t('cmd', 'code')] }), ' after')),
    );
    expect(x.lines[0]?.text).toBe('Before inner cmd after');
    expect(x.lines[0]?.textNoCode).toBe('Before inner  after');
    expect(x.hasCode).toBe(true);
  });

  it('drops an unknown inline node without content, such as an emoji', () => {
    // PINNED: emoji is not a known inline node, so its shortName/text is lost.
    const x = extractAdf(F.doc(F.p('Ship it ', node({ type: 'emoji', attrs: { shortName: ':rocket:', text: '🚀' } }))));
    expect(x.lines[0]?.text).toBe('Ship it');
  });

  it('keeps mention, status and date labels in text and textNoCode', () => {
    const x = extractAdf(
      F.doc(
        F.p(
          'Ask ',
          node({ type: 'mention', attrs: { id: 'acc-1', text: '@Ana' } }),
          ', state ',
          node({ type: 'status', attrs: { text: 'BLOCKED', color: 'red' } }),
          ', due ',
          node({ type: 'date', attrs: { timestamp: '1767225600000' } }),
          '.',
        ),
      ),
    );
    // A date has no text attribute in ADF, so it adds nothing.
    expect(x.lines[0]?.text).toBe('Ask @Ana, state BLOCKED, due .');
    expect(x.lines[0]?.textNoCode).toBe('Ask @Ana, state BLOCKED, due .');
  });

  it('ignores a label that is not a string', () => {
    const x = extractAdf(F.doc(F.p('x ', node({ type: 'mention', attrs: { text: 7 } }), node({ type: 'status' }))));
    expect(x.lines[0]?.text).toBe('x');
  });

  it('turns a hard break into a newline in both texts', () => {
    const x = extractAdf(F.doc(F.p('a', node({ type: 'hardBreak' }), F.t('b', 'code'))));
    expect(x.lines[0]?.text).toBe('a\nb');
    expect(x.lines[0]?.textNoCode).toBe('a');
  });

  it('keeps inline code in text only and sets hasCode', () => {
    const x = extractAdf(F.doc(F.p('Set ', F.t('Status: none', 'code'), ' first')));
    expect(x.lines[0]?.text).toBe('Set Status: none first');
    expect(x.lines[0]?.textNoCode).toBe('Set  first');
    expect(x.hasCode).toBe(true);
    expect(plainText(x)).toBe('Set Status: none first');
    expect(plainTextNoCode(x)).toBe('Set  first');
  });

  it('keeps a code-only paragraph as a paragraph with empty textNoCode', () => {
    const x = extractAdf(F.doc(F.p(F.t('npm test', 'code'))));
    expect(x.lines[0]?.kind).toBe('paragraph');
    expect(x.lines[0]?.textNoCode).toBe('');
  });
});

describe('extractAdf: links', () => {
  it('collects links from marks, inline cards, block and embed cards and plain text', () => {
    const x = extractAdf(
      F.doc(
        F.p(F.link('spec', 'https://a.io/spec'), ' see https://b.io/x and ', F.card('https://c.io/card')),
        node({ type: 'blockCard', attrs: { url: 'https://d.io/block' } }),
        node({ type: 'embedCard', attrs: { url: 'https://e.io/embed', layout: 'wide' } }),
      ),
    );
    expect(x.links).toEqual(['https://a.io/spec', 'https://b.io/x', 'https://c.io/card', 'https://d.io/block', 'https://e.io/embed']);
    // An inline card adds its URL to links only, not to the text.
    expect(x.lines[0]?.text).toBe('spec see https://b.io/x and');
    // Cards are not lines.
    expect(x.lines).toHaveLength(1);
  });

  it('collects a URL written in a link mark text twice (mark and text)', () => {
    // PINNED: links are not de-duplicated; the mark href and the URL in the text
    // are both collected.
    const x = extractAdf(F.doc(F.p(F.link('https://a.io', 'https://a.io'))));
    expect(x.links).toEqual(['https://a.io', 'https://a.io']);
  });

  it('drops sentence punctuation from the end of a plain-text URL (KAN-23)', () => {
    const x = extractAdf(
      F.doc(
        F.p('Read https://a.io/doc. Then https://b.io/x, done; see https://c.io/a; https://d.io/b: and https://e.io/c!'),
        F.p('Really https://f.io/d? Twice https://g.io/x.,'),
      ),
    );
    expect(x.links).toEqual(['https://a.io/doc', 'https://b.io/x', 'https://c.io/a', 'https://d.io/b', 'https://e.io/c', 'https://f.io/d', 'https://g.io/x']);
  });

  it('drops punctuation after a query, and only at the very end', () => {
    const x = extractAdf(F.doc(F.p('See https://a.io/doc?x=1. and https://a.io/v1.2/x and https://a.io/dir/ and https://a.io/page')));
    expect(x.links).toEqual(['https://a.io/doc?x=1', 'https://a.io/v1.2/x', 'https://a.io/dir/', 'https://a.io/page']);
  });

  it('does not collect a URL written only in inline code (KAN-25)', () => {
    const x = extractAdf(F.doc(F.p('Example: ', F.t('https://a.io/doc', 'code'), ' and ', F.t('see https://b.io/x.', 'code'))));
    expect(x.links).toEqual([]);
    expect(x.lines[0]?.text).toBe('Example: https://a.io/doc and see https://b.io/x.');
  });

  it('keeps the href of inline code with a link mark, once', () => {
    const x = extractAdf(
      F.doc(F.p(node({ type: 'text', text: 'https://a.io/doc', marks: [mark('code'), mark('link', { href: 'https://a.io/doc' })] }))),
    );
    expect(x.links).toEqual(['https://a.io/doc']);
  });

  it('collects only the plain URL next to one in inline code, still trimming its full stop', () => {
    const x = extractAdf(F.doc(F.p('Use ', F.t('https://a.io/example', 'code'), ' or read https://b.io/spec.')));
    expect(x.links).toEqual(['https://b.io/spec']);
  });

  it('collects no URL from a code block', () => {
    const x = extractAdf(F.doc(F.code('curl https://a.io/api'), node({ type: 'bulletList', content: [listItem(F.code('https://b.io'))] })));
    expect(x.links).toEqual([]);
  });

  it('keeps link marks and cards as written, even with a trailing full stop', () => {
    const x = extractAdf(
      F.doc(F.p(F.link('spec', 'https://a.io/spec.'), F.card('https://b.io/card.')), node({ type: 'blockCard', attrs: { url: 'https://c.io/x.' } })),
    );
    expect(x.links).toEqual(['https://a.io/spec.', 'https://b.io/card.', 'https://c.io/x.']);
  });

  it('stops a plain-text URL at a closing bracket or quote', () => {
    const x = extractAdf(F.doc(F.p('(see https://a.io/x) and "https://b.io/y"')));
    expect(x.links).toEqual(['https://a.io/x', 'https://b.io/y']);
  });

  it('ignores cards and link marks without a usable URL', () => {
    const x = extractAdf(
      F.doc(
        F.p(F.card(''), node({ type: 'inlineCard', attrs: { data: {} } }), node({ type: 'text', text: 'x', marks: [mark('link')] })),
        node({ type: 'blockCard' }),
        node({ type: 'embedCard', attrs: { url: 5 } }),
      ),
    );
    expect(x.links).toEqual([]);
  });
});

describe('extractAdf: headings and pseudo-headings', () => {
  it('records a heading with its level and points later lines at it', () => {
    const x = extractAdf(F.doc(F.p('intro'), F.h('Acceptance criteria', 2), F.p('body')));
    expect(x.headings).toEqual([{ level: 2, text: 'Acceptance criteria', lineIndex: 1, pseudo: false }]);
    expect(x.lines.map((l) => [l.kind, l.headingIndex])).toEqual([
      ['paragraph', -1],
      ['heading', 0],
      ['paragraph', 0],
    ]);
  });

  it('defaults a heading without a numeric level to 1 and skips an empty heading', () => {
    const x = extractAdf(
      F.doc(node({ type: 'heading', attrs: { level: '2' }, content: [F.t('Scope')] }), node({ type: 'heading', content: [F.t('  ')] })),
    );
    expect(x.headings.map((h) => [h.level, h.text])).toEqual([[1, 'Scope']]);
    expect(x.lines).toHaveLength(1);
  });

  it('keeps inline code in a heading in both heading texts', () => {
    // A heading line has textNoCode === text, even when the heading holds code.
    const x = extractAdf(F.doc(node({ type: 'heading', attrs: { level: 3 }, content: [F.t('Flag '), F.t('beta', 'code')] })));
    expect(x.lines[0]?.text).toBe('Flag beta');
    expect(x.lines[0]?.textNoCode).toBe('Flag beta');
    expect(x.hasCode).toBe(true);
  });

  it('turns a short bold lead-in into a pseudo-heading and strips its colon', () => {
    const x = extractAdf(F.doc(strong('Out of scope:', ' social login')));
    expect(x.headings).toEqual([{ level: 0, text: 'Out of scope', lineIndex: 0, pseudo: true }]);
    expect(fields(x)).toEqual([
      { kind: 'heading', text: 'Out of scope', textNoCode: 'Out of scope', headingIndex: 0 },
      { kind: 'paragraph', text: 'social login', textNoCode: 'social login', headingIndex: 0 },
    ]);
  });

  it('strips a full-width colon and keeps a lead-in with nothing after it', () => {
    const x = extractAdf(F.doc(strong('Zakres：')));
    expect(x.headings.map((h) => h.text)).toEqual(['Zakres']);
    expect(x.lines.map((l) => l.kind)).toEqual(['heading']);
  });

  it('reads a bold lead-in at exactly the limit as a pseudo-heading', () => {
    const lead = 'L'.repeat(60);
    const x = extractAdf(F.doc(strong(lead, ' rest')));
    expect(x.headings.map((h) => h.text)).toEqual([lead]);
  });

  it('reads a bold lead-in longer than the limit as a plain paragraph', () => {
    const lead = 'L'.repeat(61);
    const x = extractAdf(F.doc(strong(lead, ' rest')));
    expect(x.headings).toHaveLength(0);
    expect(fields(x)).toEqual([{ kind: 'paragraph', text: `${lead} rest`, textNoCode: `${lead} rest`, headingIndex: -1 }]);
  });

  it('does not treat a blank or missing bold run, or a bold non-first node, as a lead-in', () => {
    const x = extractAdf(
      F.doc(strong('   ', 'text'), F.p('plain ', F.t('Bold', 'strong')), F.p(node({ type: 'text', marks: [mark('strong')] }), 'no lead')),
    );
    expect(x.headings).toHaveLength(0);
    expect(x.lines.map((l) => l.text)).toEqual(['text', 'plain Bold', 'no lead']);
  });

  it('keeps code in a bold lead-in in the pseudo-heading text', () => {
    // PINNED: a pseudo-heading line has textNoCode === text, so its code is not
    // removed from textNoCode (as for real headings).
    const x = extractAdf(F.doc(F.p(node({ type: 'text', text: 'flag:', marks: [mark('strong'), mark('code')] }), ' on')));
    expect(x.headings.map((h) => h.text)).toEqual(['flag']);
    expect(x.lines[0]?.textNoCode).toBe('flag');
    expect(x.hasCode).toBe(true);
  });
});

describe('extractAdf: lists', () => {
  it('reads bullet and ordered list items', () => {
    const x = extractAdf(
      F.doc(F.ul('one', 'two'), node({ type: 'orderedList', attrs: { order: 1 }, content: [listItem(F.p('three'))] })),
    );
    expect(x.lines.map((l) => [l.kind, l.text])).toEqual([
      ['listItem', 'one'],
      ['listItem', 'two'],
      ['listItem', 'three'],
    ]);
  });

  it('joins two paragraphs of one list item with a space', () => {
    const x = extractAdf(F.doc(bullets(listItem(F.p('first'), F.p('second', F.t(' x', 'code'))))));
    expect(fields(x)).toEqual([{ kind: 'listItem', text: 'first second x', textNoCode: 'first second', headingIndex: -1 }]);
  });

  it('walks a non-paragraph child of a list item as inline content', () => {
    const x = extractAdf(F.doc(bullets(listItem(node({ type: 'mention', attrs: { text: '@Ana' } }), F.p('reviews')))));
    expect(x.lines[0]?.text).toBe('@Ana reviews');
  });

  it('puts a code block inside a list item into text but not textNoCode', () => {
    // PINNED: the code block becomes part of the list item line (kind listItem,
    // not code), so it shows in text and in plainText but not in textNoCode.
    const x = extractAdf(F.doc(bullets(listItem(F.p('Run'), F.code('npm test')))));
    expect(fields(x)).toEqual([{ kind: 'listItem', text: 'Run npm test', textNoCode: 'Run', headingIndex: -1 }]);
    expect(x.hasCode).toBe(true);
    expect(x.lines.some((l) => l.kind === 'code')).toBe(false);
  });

  it('keeps a list item that holds only a code block, with empty textNoCode', () => {
    const x = extractAdf(F.doc(bullets(listItem(F.code('make')))));
    expect(fields(x)).toEqual([{ kind: 'listItem', text: 'make', textNoCode: '', headingIndex: -1 }]);
  });

  it('turns nested lists into their own items after the parent item', () => {
    const x = extractAdf(
      F.doc(
        bullets(
          listItem(F.p('outer'), bullets(listItem(F.p('inner'), node({ type: 'orderedList', content: [listItem(F.p('deepest'))] })))),
          listItem(F.p('next')),
        ),
      ),
    );
    expect(x.lines.map((l) => [l.kind, l.text])).toEqual([
      ['listItem', 'outer'],
      ['listItem', 'inner'],
      ['listItem', 'deepest'],
      ['listItem', 'next'],
    ]);
  });

  it('skips a list item that has only a nested list, or no content', () => {
    const x = extractAdf(F.doc(bullets(listItem(F.ul('only child')), listItem(), node({ type: 'listItem' }))));
    expect(x.lines.map((l) => l.text)).toEqual(['only child']);
  });

  it('reads a task list as task items', () => {
    const x = extractAdf(F.doc(F.tasks('Write the test', 'Run the gates')));
    expect(x.lines.map((l) => [l.kind, l.text])).toEqual([
      ['taskItem', 'Write the test'],
      ['taskItem', 'Run the gates'],
    ]);
  });

  it('reads a task item with inline code and a nested task list', () => {
    const x = extractAdf(
      F.doc(
        node({
          type: 'taskList',
          content: [
            node({ type: 'taskItem', attrs: { state: 'DONE' }, content: [F.t('Run '), F.t('npm test', 'code')] }),
            F.tasks('Nested task'),
          ],
        }),
      ),
    );
    expect(fields(x)).toEqual([
      { kind: 'taskItem', text: 'Run npm test', textNoCode: 'Run', headingIndex: -1 },
      { kind: 'taskItem', text: 'Nested task', textNoCode: 'Nested task', headingIndex: -1 },
    ]);
  });

  it('reads a decision list as list items', () => {
    // PINNED: a decision item becomes kind listItem; there is no decision kind.
    const x = extractAdf(
      F.doc(
        node({
          type: 'decisionList',
          content: [
            node({ type: 'decisionItem', attrs: { state: 'DECIDED' }, content: [F.t('Use Postgres')] }),
            node({ type: 'decisionItem', content: [F.p('Keep the API'), F.tasks('Follow-up task')] }),
          ],
        }),
      ),
    );
    expect(x.lines.map((l) => [l.kind, l.text])).toEqual([
      ['listItem', 'Use Postgres'],
      ['listItem', 'Keep the API'],
      ['taskItem', 'Follow-up task'],
    ]);
  });

  it('joins two paragraphs of a task or decision item with one space (KAN-23)', () => {
    const x = extractAdf(
      F.doc(
        node({ type: 'taskList', content: [node({ type: 'taskItem', content: [F.p('first'), F.p('second')] })] }),
        node({ type: 'decisionList', content: [node({ type: 'decisionItem', content: [F.p('one'), F.p('two')] })] }),
      ),
    );
    expect(x.lines.map((l) => l.text)).toEqual(['first second', 'one two']);
  });

  it('keeps one space and an intact code span when the second paragraph starts with code', () => {
    const x = extractAdf(
      F.doc(node({ type: 'taskList', content: [node({ type: 'taskItem', content: [F.p('Run'), F.p(F.t('npm test', 'code'), ' first')] })] })),
    );
    expect(x.lines.map((l) => [l.text, l.textNoCode, l.markdown])).toEqual([['Run npm test first', 'Run  first', 'Run `npm test` first']]);
  });

  it('separates an inline node after a paragraph, but not inline nodes from each other', () => {
    const x = extractAdf(
      F.doc(
        node({
          type: 'taskList',
          content: [node({ type: 'taskItem', content: [F.p('Check'), F.t('the '), F.t('gate', 'code'), F.p('again')] })],
        }),
      ),
    );
    expect(x.lines.map((l) => [l.text, l.markdown])).toEqual([['Check the gate again', 'Check the `gate` again']]);
  });

  it('skips an empty task item', () => {
    const x = extractAdf(F.doc(node({ type: 'taskList', content: [node({ type: 'taskItem' }), node({ type: 'taskItem', content: [F.t(' ')] })] })));
    expect(x.lines).toHaveLength(0);
  });

  it('attaches list items to the closest preceding heading', () => {
    const x = extractAdf(F.doc(F.h('First'), F.ul('a'), F.h('Second'), F.tasks('b')));
    expect(x.lines.filter((l) => l.kind !== 'heading').map((l) => [l.text, l.headingIndex])).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
  });
});

describe('extractAdf: code blocks and containers', () => {
  it('keeps a code block as a code line with empty textNoCode', () => {
    const x = extractAdf(F.doc(F.h('Example'), F.code('  retry(fn)\n')));
    expect(fields(x)[1]).toEqual({ kind: 'code', text: 'retry(fn)', textNoCode: '', headingIndex: 0 });
    expect(x.hasCode).toBe(true);
    expect(plainTextNoCode(x)).toBe('Example');
  });

  it('keeps an empty code block as an empty code line', () => {
    const x = extractAdf(F.doc(node({ type: 'codeBlock' })));
    expect(fields(x)).toEqual([{ kind: 'code', text: '', textNoCode: '', headingIndex: -1 }]);
  });

  it('reads code text from nested nodes and text nodes without text', () => {
    const x = extractAdf(F.doc(node({ type: 'codeBlock', content: [F.t('a'), node({ type: 'text' }), node({ type: 'x', content: [F.t('b')] })] })));
    expect(x.lines[0]?.text).toBe('ab');
  });

  it('walks blockquotes, panels, tables, layouts and expands for their blocks', () => {
    const x = extractAdf(
      F.doc(
        node({ type: 'blockquote', content: [F.p('quoted')] }),
        node({ type: 'panel', attrs: { panelType: 'info' }, content: [F.p('panel')] }),
        node({
          type: 'table',
          content: [node({ type: 'tableRow', content: [node({ type: 'tableCell', content: [F.p('cell')] })] })],
        }),
        node({ type: 'layoutSection', content: [node({ type: 'layoutColumn', content: [F.h('In a column')] })] }),
        node({ type: 'expand', attrs: { title: 'More' }, content: [F.ul('hidden item')] }),
      ),
    );
    expect(x.lines.map((l) => [l.kind, l.text])).toEqual([
      ['paragraph', 'quoted'],
      ['paragraph', 'panel'],
      ['paragraph', 'cell'],
      ['heading', 'In a column'],
      ['listItem', 'hidden item'],
    ]);
  });
});

describe('extractAdf: truncation', () => {
  const N = MAX_DESCRIPTION_CHARS;

  it('does not truncate a description of exactly the limit', () => {
    const x = extractAdf(F.doc(F.p('a'.repeat(N))));
    expect(x.truncated).toBe(false);
    expect(x.lines[0]?.text).toHaveLength(N);
  });

  it('cuts inside a node and drops later nodes, lines and labels', () => {
    const x = extractAdf(
      F.doc(
        F.p('a'.repeat(N - 3), 'bcdef'),
        F.p('later paragraph'),
        F.ul('later item'),
        F.p(node({ type: 'mention', attrs: { text: '@Ana' } })),
        F.h('Later heading'),
      ),
    );
    expect(x.truncated).toBe(true);
    expect(x.lines).toHaveLength(1);
    expect(x.lines[0]?.text).toBe(`${'a'.repeat(N - 3)}bcd`);
    expect(x.headings).toHaveLength(0);
  });

  it('cuts inline code at the limit and keeps it out of textNoCode', () => {
    const x = extractAdf(F.doc(F.p('a'.repeat(N - 2), F.t('xyz', 'code'))));
    expect(x.truncated).toBe(true);
    expect(x.lines[0]?.text).toMatch(/axy$/);
    expect(x.lines[0]?.textNoCode).toHaveLength(N - 2);
  });

  it('adds no line for code blocks past the limit, and keeps hasCode (KAN-23)', () => {
    const x = extractAdf(F.doc(F.p('a'.repeat(N)), F.code('lost'), F.code('lost too')));
    expect(x.truncated).toBe(true);
    expect(x.hasCode).toBe(true);
    expect(x.lines.map((l) => l.kind)).toEqual(['paragraph']);
  });

  it('keeps a code block cut by the limit, and an empty code block before it', () => {
    const x = extractAdf(F.doc(node({ type: 'codeBlock' }), F.p('a'.repeat(N - 2)), F.code('xyz')));
    expect(x.truncated).toBe(true);
    expect(x.lines.map((l) => [l.kind, l.text.length])).toEqual([
      ['code', 0],
      ['paragraph', N - 2],
      ['code', 2],
    ]);
  });

  it('does not mark truncation for empty nodes after the limit, but keeps hard breaks', () => {
    // PINNED: a hard break is not counted against the budget, so it still adds a
    // newline after the limit (trimmed away at the end of the line).
    const x = extractAdf(F.doc(F.p('a'.repeat(N), node({ type: 'hardBreak' }), F.t('')), F.p(F.t(''))));
    expect(x.truncated).toBe(false);
    expect(x.lines.map((l) => l.text.length)).toEqual([N]);
  });

  it('cuts a URL at the limit and collects the cut URL', () => {
    // PINNED: URLs are matched in the kept text, so a URL cut by the limit is
    // collected in its cut form.
    const x = extractAdf(F.doc(F.p('a'.repeat(N - 12), ' https://example.io/long/path')));
    expect(x.truncated).toBe(true);
    expect(x.links).toEqual(['https://exa']);
  });

  it('counts the text of a code block in a list item against the limit', () => {
    const x = extractAdf(F.doc(bullets(listItem(F.p('a'.repeat(N - 2)), F.code('xyz')))));
    expect(x.truncated).toBe(true);
    expect(x.lines[0]?.text).toMatch(/ xy$/);
  });
});

describe('codeSpan (CommonMark)', () => {
  it('wraps code in one backtick and skips empty code', () => {
    expect(codeSpan('Status: none')).toBe('`Status: none`');
    expect(codeSpan('')).toBe('');
  });

  it('uses a fence one longer than the longest backtick run inside', () => {
    expect(codeSpan('a`b')).toBe('``a`b``');
    expect(codeSpan('a``b`c')).toBe('```a``b`c```');
  });

  it('pads code that starts or ends with a backtick', () => {
    expect(codeSpan('`x')).toBe('`` `x ``');
    expect(codeSpan('x`')).toBe('`` x` ``');
    expect(codeSpan('``')).toBe('``` `` ```');
  });

  it('pads code that starts and ends with a space, unless it is only spaces', () => {
    expect(codeSpan(' x ')).toBe('`  x  `');
    expect(codeSpan(' x')).toBe('` x`');
    expect(codeSpan('  ')).toBe('`  `');
  });
});

describe('extractAdf: markdown (KAN-21)', () => {
  const N = MAX_DESCRIPTION_CHARS;
  const hasMarkdown = (x: AdfExtract) => x.lines.map((l) => 'markdown' in l);

  it('leaves markdown out of every line without inline code', () => {
    const x = extractAdf(
      F.doc(
        F.h('Scope'),
        strong('Out of scope:', ' social login'),
        F.p('Plain ', node({ type: 'mention', attrs: { text: '@Ana' } }), node({ type: 'hardBreak' }), 'next'),
        bullets(listItem(F.p('one'), F.p('two'))),
        F.tasks('task'),
        F.code('retry(fn)'),
      ),
    );
    expect(hasMarkdown(x)).toEqual(x.lines.map(() => false));
  });

  it('adds markdown with code spans and keeps text and textNoCode as before', () => {
    const x = extractAdf(F.doc(F.p('Set ', F.t('Status: none', 'code'), ' first')));
    expect(x.lines[0]?.text).toBe('Set Status: none first');
    expect(x.lines[0]?.textNoCode).toBe('Set  first');
    expect(x.lines[0]?.markdown).toBe('Set `Status: none` first');
  });

  it('writes adjacent code nodes as one span, and two spans apart', () => {
    const x = extractAdf(
      F.doc(
        F.p(node({ type: 'text', text: 'a', marks: [mark('code'), mark('em')] }), F.t('b', 'code')),
        F.p(F.t('x', 'code'), ' and ', F.t('y', 'code')),
      ),
    );
    expect(x.lines.map((l) => l.markdown)).toEqual(['`ab`', '`x` and `y`']);
    expect(x.lines.map((l) => l.text)).toEqual(['ab', 'x and y']);
  });

  it('closes a span before a hard break, a label and an unknown inline node', () => {
    const x = extractAdf(
      F.doc(
        F.p(F.t('a', 'code'), node({ type: 'hardBreak' }), F.t('b', 'code')),
        F.p(F.t('cmd', 'code'), node({ type: 'mention', attrs: { text: '@Ana' } })),
        F.p('Run ', node({ type: 'inlineFuture', content: [F.t('npm', 'code'), F.t(' now')] })),
      ),
    );
    expect(x.lines.map((l) => l.markdown)).toEqual(['`a`\n`b`', '`cmd`@Ana', 'Run `npm` now']);
  });

  it('adds markdown to headings with code and keeps the heading text', () => {
    const x = extractAdf(F.doc(node({ type: 'heading', attrs: { level: 3 }, content: [F.t('Flag '), F.t('beta', 'code')] })));
    expect(x.headings.map((h) => h.text)).toEqual(['Flag beta']);
    expect(x.lines[0]?.text).toBe('Flag beta');
    expect(x.lines[0]?.markdown).toBe('Flag `beta`');
  });

  it('keeps a colon inside a code lead-in, and adds markdown to the rest of the paragraph', () => {
    const x = extractAdf(
      F.doc(
        F.p(node({ type: 'text', text: 'flag:', marks: [mark('strong'), mark('code')] }), ' on'),
        strong('Run:', ' ', F.t('npm test', 'code')),
      ),
    );
    expect(x.lines.map((l) => [l.kind, l.text, l.markdown])).toEqual([
      ['heading', 'flag', '`flag:`'],
      ['paragraph', 'on', undefined],
      ['heading', 'Run', undefined],
      ['paragraph', 'npm test', '`npm test`'],
    ]);
  });

  it('adds markdown to list and task items; a code block in a list item stays plain', () => {
    const x = extractAdf(
      F.doc(
        bullets(listItem(F.p(F.t('cmd', 'code')), F.p('then'), F.code('make'))),
        node({ type: 'taskList', content: [node({ type: 'taskItem', content: [F.t('Run '), F.t('npm test', 'code')] })] }),
      ),
    );
    expect(x.lines.map((l) => [l.kind, l.text, l.textNoCode, l.markdown])).toEqual([
      ['listItem', 'cmd then make', 'then', '`cmd` then make'],
      ['taskItem', 'Run npm test', 'Run', 'Run `npm test`'],
    ]);
  });

  it('never adds markdown to a code block line', () => {
    const x = extractAdf(F.doc(F.code('`tick`')));
    expect(hasMarkdown(x)).toEqual([false]);
  });

  it('wraps code cut by the limit, and writes no span for code past it', () => {
    const cut = extractAdf(F.doc(F.p('a'.repeat(N - 2), F.t('xyz', 'code'))));
    expect(cut.lines[0]?.markdown).toBe(`${'a'.repeat(N - 2)}\`xy\``);
    const past = extractAdf(F.doc(F.p('a'.repeat(N), F.t('xyz', 'code'))));
    expect(hasMarkdown(past)).toEqual([false]);
  });
});
