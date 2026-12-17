import { createHash } from 'node:crypto';
import type { IssueInputs } from './types';

/** JSON with object keys sorted at every level, so equal data gives equal text. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/** Fingerprint of every input that affects the score (spec §8.3). */
export function inputHash(i: IssueInputs): string {
  const canonical = {
    summary: i.summary,
    descriptionAdf: i.descriptionAdf,
    labels: [...i.labels].sort(),
    components: [...i.components].sort(),
    issueTypeName: i.issueTypeName,
    storyPoints: i.storyPoints,
    acFieldValue: i.acFieldValue,
    childCount: i.childCount,
    issueLinks: [...i.issueLinks]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((l) => [l.typeName, l.direction, l.otherKey, l.otherStatusCategory]),
    remoteLinkUrls: [...i.remoteLinkUrls].sort(),
    hasDevInfo: i.hasDevInfo ?? null,
  };
  return `sha256:${createHash('sha256').update(canonicalJson(canonical)).digest('hex')}`;
}
