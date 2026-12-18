// Pure mapping from Jira REST payloads to engine inputs (no Forge imports, unit-tested).
import { extractAdf, plainText } from './engine/adf';
import type { AdfNode, IssueInputs, IssueLinkInput, Settings, StatusCategory, StoredResult } from './engine/types';

export const RESULT_PROPERTY_KEY = 'next.aifit.result';

type JiraStatus = { statusCategory?: { key?: string } };
type JiraLinkedIssue = { key: string; fields?: { status?: JiraStatus } };
export type JiraIssueLink = {
  id: string;
  type?: { name?: string };
  inwardIssue?: JiraLinkedIssue;
  outwardIssue?: JiraLinkedIssue;
};

export type JiraIssue = {
  id: string;
  key: string;
  fields: Record<string, unknown> & {
    summary?: string;
    description?: AdfNode | null;
    labels?: string[];
    components?: { name: string }[];
    issuetype?: { name?: string; subtask?: boolean };
    issuelinks?: JiraIssueLink[];
    subtasks?: unknown[];
  };
  properties?: Record<string, unknown>;
};

export type JiraRemoteLink = { object?: { url?: string } };

/** The fields to request for scoring. */
export function scoringFields(settings: Settings): string[] {
  return [
    'summary',
    'description',
    'labels',
    'components',
    'issuetype',
    'issuelinks',
    'subtasks',
    ...(settings.storyPointsFieldId ? [settings.storyPointsFieldId] : []),
    ...(settings.acFieldId ? [settings.acFieldId] : []),
  ];
}

const toCategory = (key: string | undefined): StatusCategory =>
  key === 'done' ? 'done' : key === 'indeterminate' ? 'indeterminate' : 'new';

export function mapIssueLinks(links: JiraIssueLink[] | undefined): IssueLinkInput[] {
  const out: IssueLinkInput[] = [];
  for (const l of links ?? []) {
    const other = l.inwardIssue ?? l.outwardIssue;
    if (!other) continue;
    out.push({
      id: String(l.id),
      typeName: l.type?.name ?? '',
      direction: l.inwardIssue ? 'inward' : 'outward',
      otherKey: other.key,
      otherStatusCategory: toCategory(other.fields?.status?.statusCategory?.key),
    });
  }
  return out;
}

/** A custom field may hold plain text or an ADF document. */
export function fieldText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() ? value : null;
  if (typeof value === 'object' && (value as AdfNode).type === 'doc') {
    const text = plainText(extractAdf(value as AdfNode));
    return text.trim() ? text : null;
  }
  return null;
}

const toNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function toIssueInputs(
  issue: JiraIssue,
  remoteLinks: JiraRemoteLink[],
  childCount: number,
  settings: Settings,
): IssueInputs {
  const f = issue.fields;
  return {
    issueKey: issue.key,
    summary: f.summary ?? '',
    descriptionAdf: (f.description as AdfNode | null | undefined) ?? null,
    labels: f.labels ?? [],
    components: (f.components ?? []).map((c) => c.name),
    issueTypeName: f.issuetype?.name ?? '',
    storyPoints: settings.storyPointsFieldId ? toNumber(f[settings.storyPointsFieldId]) : null,
    acFieldValue: settings.acFieldId ? fieldText(f[settings.acFieldId]) : null,
    childCount,
    issueLinks: mapIssueLinks(f.issuelinks),
    remoteLinkUrls: remoteLinks.map((r) => r.object?.url).filter((u): u is string => typeof u === 'string' && u.length > 0),
  };
}

/** The stored result from `?properties=next.aifit.result`, when it looks like one. */
export function storedResult(issue: JiraIssue): StoredResult | null {
  const value = issue.properties?.[RESULT_PROPERTY_KEY] as StoredResult | undefined;
  return value && typeof value === 'object' && typeof value.score === 'number' ? value : null;
}
