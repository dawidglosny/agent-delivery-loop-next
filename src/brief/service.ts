// Loads what the agent brief needs from Jira and posts it as a comment.
import { extractAdf } from '../aifit/engine/adf';
import type { AdfNode } from '../aifit/engine/types';
import { fieldText, mapIssueLinks, type JiraIssue, type JiraRemoteLink } from '../aifit/inputs';
import { DECISION_PROPERTY_KEY, type DecisionProperty } from '../poker/domain/property';
import { jira, type As } from '../infra/jira';
import { loadSettings } from '../infra/store';
import { buildBrief, type Brief } from './domain';
import { toLaneRef } from '../poker/domain/lanes';
import { gateReadiness } from '../shared/readiness';

export async function briefFor(issueIdOrKey: string, as: As): Promise<Brief & { key: string }> {
  const settings = await loadSettings();
  const fields = ['summary', 'description', 'issuelinks', ...(settings.acFieldId ? [settings.acFieldId] : [])];
  // The hand-off gate reads a fresh AI-Fit result (re-scored if stale), never only the stored one.
  const [issue, remote, readiness] = await Promise.all([
    jira.getIssue<JiraIssue>(as, issueIdOrKey, fields, [DECISION_PROPERTY_KEY]),
    jira.getRemoteLinks<JiraRemoteLink[]>(as, issueIdOrKey).catch(() => [] as JiraRemoteLink[]),
    gateReadiness(issueIdOrKey, as, settings),
  ]);
  const f = issue.fields;
  const description = f.description ? extractAdf(f.description as AdfNode) : null;
  const blocking = settings.blockingLinkTypeName.toLowerCase();
  const blockers = mapIssueLinks(f.issuelinks)
    .filter((l) => l.direction === 'inward' && l.typeName.toLowerCase() === blocking)
    .map((l) => ({ key: l.otherKey, done: l.otherStatusCategory === 'done' }));
  const links = [
    ...(remote ?? []).map((r) => r.object?.url).filter((u): u is string => typeof u === 'string' && u.length > 0),
    ...(description?.links ?? []),
  ];
  const brief = buildBrief({
    key: issue.key,
    summary: f.summary ?? '',
    description,
    acField: settings.acFieldId ? fieldText(f[settings.acFieldId]) : null,
    decision: (issue.properties?.[DECISION_PROPERTY_KEY] as DecisionProperty | undefined) ?? null,
    readiness,
    blockers,
    links,
    lanes: settings.lanes.map(toLaneRef),
  });
  return { ...brief, key: issue.key };
}

/** The brief as a Jira comment: an intro line and a code block (Jira shows a copy button). */
export const briefComment = (title: string, text: string) => ({
  type: 'doc',
  version: 1,
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: title, marks: [{ type: 'strong' }] },
        { type: 'text', text: ' (from Task Poker and AI-Fit). Copy it into your coding agent, or point the agent at this comment.' },
      ],
    },
    { type: 'codeBlock', attrs: { language: 'markdown' }, content: [{ type: 'text', text }] },
  ],
});
