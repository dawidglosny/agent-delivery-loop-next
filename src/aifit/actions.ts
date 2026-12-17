// Pure helpers for the panel actions (AF-FR-20, AF-FR-22). No Forge imports.
import { isDesignUrl } from './engine/text';
import type { AdfNode } from './engine/types';

export const MAX_CRITERIA_TEXT = 5_000;

/** The template from spec §6.4. */
export const CRITERIA_TEMPLATE = [
  'Acceptance criteria',
  '- Given <context>, when <action>, then <expected result>',
  '- Given <context>, when <action>, then <expected result>',
  'Out of scope',
  '- <what this work item does not cover>',
].join('\n');

const PLACEHOLDER = /<[^<>\n]{1,60}>/;
const BULLET = /^\s*[-*•]\s+/;

export type ParseResult = { ok: true; nodes: AdfNode[] } | { ok: false; message: string };

/**
 * Turn the modal text into ADF: plain lines become headings, "- " lines
 * become bullet items grouped into lists.
 */
export function criteriaToAdf(text: string): ParseResult {
  if (text.length > MAX_CRITERIA_TEXT) return { ok: false, message: `Keep it under ${MAX_CRITERIA_TEXT} characters.` };
  if (PLACEHOLDER.test(text)) return { ok: false, message: 'Replace the placeholders in < > first.' };
  const lines = text
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { ok: false, message: 'Write at least one criterion.' };

  const nodes: AdfNode[] = [];
  let list: AdfNode | null = null;
  for (const line of lines) {
    if (BULLET.test(line)) {
      const itemText = line.replace(BULLET, '').trim();
      if (!list) {
        list = { type: 'bulletList', content: [] };
        nodes.push(list);
      }
      list.content!.push({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: itemText }] }] });
    } else {
      list = null;
      nodes.push({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: line.trim() }] });
    }
  }
  if (!nodes.some((n) => n.type === 'bulletList')) {
    return { ok: false, message: 'Start each criterion with "- ".' };
  }
  return { ok: true, nodes };
}

/** Append nodes to the end of a description, never replacing content (§9.2 rule 4). */
export function appendToDescription(existing: AdfNode | null | undefined, nodes: AdfNode[]): AdfNode {
  const base = existing && existing.type === 'doc' ? existing : { type: 'doc', content: [] as AdfNode[] };
  return { type: 'doc', version: 1, content: [...(base.content ?? []), ...nodes] } as AdfNode;
}

export type UrlCheck = { ok: true; url: string } | { ok: false; message: string };

/** Only https links on the configured design domains (§9.2 rule 3). */
export function validateDesignUrl(raw: unknown, designDomains: string[]): UrlCheck {
  if (typeof raw !== 'string' || raw.trim().length === 0) return { ok: false, message: 'Paste a design link.' };
  const url = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, message: 'Paste a full link that starts with https://' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, message: 'Use an https link.' };
  if (!isDesignUrl(url, designDomains)) return { ok: false, message: `Use a ${designDomains[0] ?? 'design'} link.` };
  if (url.length > 2_000) return { ok: false, message: 'This link is too long.' };
  return { ok: true, url };
}

export const cleanTitle = (raw: unknown): string => {
  const t = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
  return (t || 'Design').slice(0, 255);
};
