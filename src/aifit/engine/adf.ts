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
};

export type Heading = { level: number; text: string; lineIndex: number; pseudo: boolean };

export type AdfExtract = {
  lines: Line[];
  headings: Heading[];
  links: string[];
  hasCode: boolean;
  truncated: boolean;
};

type Inline = { text: string; textNoCode: string };

const URL_IN_TEXT = /https?:\/\/[^\s<>"')\]]+/g;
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
          for (const u of t.match(URL_IN_TEXT) ?? []) addLink(u);
          if (isCode) out.hasCode = true;
          acc.text += t;
          if (!isCode) acc.textNoCode += t;
          break;
        }
        case 'hardBreak':
          acc.text += '\n';
          acc.textNoCode += '\n';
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
          break;
        }
        default:
          collectInline(n.content, acc);
      }
    }
    return acc;
  };

  const pushLine = (kind: LineKind, inline: Inline) => {
    const text = inline.text.trim();
    const textNoCode = inline.textNoCode.trim();
    if (!text && kind !== 'code') return;
    out.lines.push({ kind, text, textNoCode, headingIndex: out.headings.length - 1 });
  };

  const pushHeading = (level: number, text: string, pseudo: boolean) => {
    const t = text.trim();
    if (!t) return;
    out.headings.push({ level, text: t, lineIndex: out.lines.length, pseudo });
    out.lines.push({ kind: 'heading', text: t, textNoCode: t, headingIndex: out.headings.length - 1 });
  };

  const paragraph = (n: AdfNode) => {
    const first = n.content?.[0];
    const firstIsStrong =
      first?.type === 'text' &&
      (first.marks ?? []).some((m) => m.type === 'strong') &&
      (first.text ?? '').trim().length > 0 &&
      (first.text ?? '').trim().length <= PSEUDO_HEADING_MAX;
    if (firstIsStrong && first) {
      const headInline = collectInline([first], { text: '', textNoCode: '' });
      pushHeading(0, headInline.text.replace(/[:：]\s*$/, ''), true);
      const rest = collectInline(n.content?.slice(1), { text: '', textNoCode: '' });
      pushLine('paragraph', rest);
      return;
    }
    pushLine('paragraph', collectInline(n.content, { text: '', textNoCode: '' }));
  };

  const block = (n: AdfNode) => {
    if (!n || typeof n !== 'object') return;
    switch (n.type) {
      case 'heading': {
        const level = typeof n.attrs?.level === 'number' ? n.attrs.level : 1;
        pushHeading(level, collectInline(n.content, { text: '', textNoCode: '' }).text, false);
        return;
      }
      case 'paragraph':
        paragraph(n);
        return;
      case 'listItem': {
        // Item text = its non-list children; nested lists become their own items.
        const acc: Inline = { text: '', textNoCode: '' };
        const nested: AdfNode[] = [];
        for (const c of n.content ?? []) {
          if (LIST_TYPES.has(c.type)) nested.push(c);
          else {
            if (acc.text) {
              acc.text += ' ';
              acc.textNoCode += ' ';
            }
            if (c.type === 'codeBlock') {
              out.hasCode = true;
              acc.text += take(textOf(c));
            } else collectInline(c.type === 'paragraph' ? c.content : [c], acc);
          }
        }
        pushLine('listItem', acc);
        nested.forEach(block);
        return;
      }
      case 'taskItem':
      case 'decisionItem': {
        const acc: Inline = { text: '', textNoCode: '' };
        const nested: AdfNode[] = [];
        for (const c of n.content ?? []) {
          if (LIST_TYPES.has(c.type)) nested.push(c);
          else collectInline(c.type === 'paragraph' ? c.content : [c], acc);
        }
        pushLine(n.type === 'taskItem' ? 'taskItem' : 'listItem', acc);
        nested.forEach(block);
        return;
      }
      case 'codeBlock': {
        out.hasCode = true;
        const t = take(textOf(n));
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
