import type { AdfNode } from './types';

/** Description text beyond this many characters is not analysed (AF-NFR-04). */
export const MAX_DESCRIPTION_CHARS = 50_000;

export type LineKind = 'heading' | 'paragraph' | 'listItem' | 'taskItem' | 'code';

export type Line = {
  kind: LineKind;
  /** Full text, including inline code. */
  text: string;
  /** Text without inline code (code lines have ''). */
  textNoCode: string;
  /** Index into `headings` of the closest preceding heading, or -1. */
  headingIndex: number;
  /**
   * The text with inline code as Markdown code spans. Set only when it differs
   * from `text` (the line has inline code); readers fall back to `text`.
   */
  markdown?: string;
};

export type Heading = { level: number; text: string; lineIndex: number; pseudo: boolean };

export type AdfExtract = {
  lines: Line[];
  headings: Heading[];
  links: string[];
  hasCode: boolean;
  truncated: boolean;
};

/** `md` is the Markdown text; `code` buffers adjacent inline code until it is written as one span. */
type Inline = { text: string; textNoCode: string; md: string; code: string };

const inline = (): Inline => ({ text: '', textNoCode: '', md: '', code: '' });

/**
 * A CommonMark code span: the fence is one backtick longer than the longest run
 * inside, and a space pads code that starts or ends with a backtick, or that
 * starts and ends with a space (CommonMark strips one space from each side).
 */
export function codeSpan(code: string): string {
  if (!code) return '';
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad =
    code.startsWith('`') || code.endsWith('`') || (code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '');
  return pad ? `${fence} ${code} ${fence}` : `${fence}${code}${fence}`;
}

/** Write buffered inline code to the Markdown text. */
const flush = (acc: Inline): Inline => {
  acc.md += codeSpan(acc.code);
  acc.code = '';
  return acc;
};

const URL_IN_TEXT = /https?:\/\/[^\s<>"')\]]+/g;
/** Sentence punctuation after a URL written in text ("see https://a.io/doc."), not part of it. */
const URL_TRAILING_PUNCTUATION = /[.,;:!?]+$/;
const PSEUDO_HEADING_MAX = 60;

/** Containers whose children are walked as blocks. */
const LIST_TYPES = new Set(['bulletList', 'orderedList', 'taskList', 'decisionList']);

/**
 * Walk an ADF document depth-first (spec §7.5). Unknown nodes are traversed
 * for text and never fail.
 */
export function extractAdf(doc: AdfNode | null | undefined): AdfExtract {
  const out: AdfExtract = { lines: [], headings: [], links: [], hasCode: false, truncated: false };
  if (!doc || typeof doc !== 'object') return out;

  let budget = MAX_DESCRIPTION_CHARS;

  const take = (s: string): string => {
    if (budget <= 0) {
      if (s.length > 0) out.truncated = true;
      return '';
    }
    if (s.length > budget) {
      out.truncated = true;
      const kept = s.slice(0, budget);
      budget = 0;
      return kept;
    }
    budget -= s.length;
    return s;
  };

  const addLink = (url: unknown) => {
    if (typeof url === 'string' && url.length > 0) out.links.push(url);
  };

  const collectInline = (nodes: AdfNode[] | undefined, acc: Inline): Inline => {
    for (const n of nodes ?? []) {
      if (!n || typeof n !== 'object') continue;
      switch (n.type) {
        case 'text': {
          const t = take(n.text ?? '');
          const isCode = (n.marks ?? []).some((m) => m.type === 'code');
          for (const m of n.marks ?? []) if (m.type === 'link') addLink(m.attrs?.href);
          // A URL written inside inline code is an example, not a link (KAN-25); a link
          // mark on the same node still counts through its href above.
          if (!isCode) for (const u of t.match(URL_IN_TEXT) ?? []) addLink(u.replace(URL_TRAILING_PUNCTUATION, ''));
          if (isCode) out.hasCode = true;
          acc.text += t;
          if (isCode) acc.code += t;
          else {
            acc.textNoCode += t;
            flush(acc).md += t;
          }
          break;
        }
        case 'hardBreak':
          acc.text += '\n';
          acc.textNoCode += '\n';
          flush(acc).md += '\n';
          break;
        case 'inlineCard':
          addLink(n.attrs?.url);
          break;
        case 'mention':
        case 'status':
        case 'date': {
          const label = typeof n.attrs?.text === 'string' ? take(n.attrs.text) : '';
          acc.text += label;
          acc.textNoCode += label;
          flush(acc).md += label;
          break;
        }
        default:
          collectInline(n.content, acc);
      }
    }
    return acc;
  };

  /** The Markdown text, only when it differs from the plain text (additive, optional). */
  const markdownOf = (text: string, md: string) => {
    const m = md.trim();
    return m !== text ? { markdown: m } : {};
  };

  const pushLine = (kind: LineKind, acc: Inline) => {
    const text = acc.text.trim();
    const textNoCode = acc.textNoCode.trim();
    if (!text && kind !== 'code') return;
    out.lines.push({ kind, text, textNoCode, headingIndex: out.headings.length - 1, ...markdownOf(text, flush(acc).md) });
  };

  const pushHeading = (level: number, text: string, md: string, pseudo: boolean) => {
    const t = text.trim();
    if (!t) return;
    out.headings.push({ level, text: t, lineIndex: out.lines.length, pseudo });
    out.lines.push({ kind: 'heading', text: t, textNoCode: t, headingIndex: out.headings.length - 1, ...markdownOf(t, md) });
  };

  const paragraph = (n: AdfNode) => {
    const first = n.content?.[0];
    const firstIsStrong =
      first?.type === 'text' &&
      (first.marks ?? []).some((m) => m.type === 'strong') &&
      (first.text ?? '').trim().length > 0 &&
      (first.text ?? '').trim().length <= PSEUDO_HEADING_MAX;
    if (firstIsStrong && first) {
      const head = flush(collectInline([first], inline()));
      // A colon inside a code span is part of the code, so the Markdown keeps it.
      pushHeading(0, head.text.replace(/[:：]\s*$/, ''), head.md.replace(/[:：]\s*$/, ''), true);
      const rest = collectInline(n.content?.slice(1), inline());
      pushLine('paragraph', rest);
      return;
    }
    pushLine('paragraph', collectInline(n.content, inline()));
  };

  const block = (n: AdfNode) => {
    if (!n || typeof n !== 'object') return;
    switch (n.type) {
      case 'heading': {
        const level = typeof n.attrs?.level === 'number' ? n.attrs.level : 1;
        const head = flush(collectInline(n.content, inline()));
        pushHeading(level, head.text, head.md, false);
        return;
      }
      case 'paragraph':
        paragraph(n);
        return;
      case 'listItem': {
        // Item text = its non-list children; nested lists become their own items.
        const acc = inline();
        const nested: AdfNode[] = [];
        for (const c of n.content ?? []) {
          if (LIST_TYPES.has(c.type)) nested.push(c);
          else {
            if (acc.text) {
              acc.text += ' ';
              acc.textNoCode += ' ';
              flush(acc).md += ' ';
            }
            if (c.type === 'codeBlock') {
              // A code block in a list item stays plain text in the Markdown too.
              out.hasCode = true;
              const code = take(textOf(c));
              acc.text += code;
              flush(acc).md += code;
            } else collectInline(c.type === 'paragraph' ? c.content : [c], acc);
          }
        }
        pushLine('listItem', acc);
        nested.forEach(block);
        return;
      }
      case 'taskItem':
      case 'decisionItem': {
        // Children are usually inline nodes; a paragraph child is separated by
        // one space from what comes before and after it, as in a list item.
        const acc = inline();
        const nested: AdfNode[] = [];
        let afterParagraph = false;
        for (const c of n.content ?? []) {
          if (LIST_TYPES.has(c.type)) {
            nested.push(c);
            continue;
          }
          const isParagraph = c.type === 'paragraph';
          if (acc.text && (isParagraph || afterParagraph)) {
            acc.text += ' ';
            acc.textNoCode += ' ';
            flush(acc).md += ' ';
          }
          afterParagraph = isParagraph;
          collectInline(isParagraph ? c.content : [c], acc);
        }
        pushLine(n.type === 'taskItem' ? 'taskItem' : 'listItem', acc);
        nested.forEach(block);
        return;
      }
      case 'codeBlock': {
        out.hasCode = true;
        const t = take(textOf(n));
        // Past the length limit a code block adds no line (hasCode stays set).
        if (!t && budget <= 0) return;
        out.lines.push({ kind: 'code', text: t.trim(), textNoCode: '', headingIndex: out.headings.length - 1 });
        return;
      }
      case 'blockCard':
      case 'embedCard':
        addLink(n.attrs?.url);
        return;
      default:
        // doc, lists, blockquote, panel, tables, layouts, expand, media, extensions, unknown
        for (const c of n.content ?? []) block(c);
    }
  };

  block(doc);
  return out;
}

function textOf(n: AdfNode): string {
  if (n.type === 'text') return n.text ?? '';
  return (n.content ?? []).map(textOf).join('');
}

/** Plain text of the whole document, one block per line. */
export const plainText = (x: AdfExtract): string => x.lines.map((l) => l.text).join('\n');
export const plainTextNoCode = (x: AdfExtract): string =>
  x.lines.filter((l) => l.kind !== 'code').map((l) => l.textNoCode).join('\n');
