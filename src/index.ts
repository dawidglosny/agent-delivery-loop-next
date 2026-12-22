// Forge entry points. Every handler named in manifest.yml is exported here.
import Resolver from '@forge/resolver';
import { RESULT_PROPERTY_KEY } from './aifit/inputs';
import { registerAifitResolvers } from './aifit/resolvers';
import { onIssueEvent as aifitOnIssueEvent } from './aifit/jobs';
import { registerPokerResolvers } from './poker/resolvers';
import { cleanUpDeletedIssue } from './lifecycle/deleted';
import { registerProjectResolvers } from './project/resolvers';
import { registerIntroResolvers } from './project/intro';
import { registerAdminResolvers } from './admin/resolvers';
import { registerBriefResolvers } from './brief/resolvers';
import { registerRunResolvers } from './run/resolvers';
import { registerReviewResolvers } from './review/resolvers';
import { DECISION_PROPERTY_KEY, statusLozenge, type DecisionProperty } from './poker/domain/property';
import * as pokerStore from './poker/store';
import { currentVotes } from './poker/domain/session';
import { statusFor } from './aifit/copy';
import type { StoredResult } from './aifit/engine/types';
import { jira } from './infra/jira';

const resolverDef = new Resolver();
resolverDef.define('ping', () => ({ ok: true, data: { build: 'd2' } }));
registerAifitResolvers(resolverDef);
registerPokerResolvers(resolverDef);
registerProjectResolvers(resolverDef);
registerIntroResolvers(resolverDef);
registerAdminResolvers(resolverDef);
registerBriefResolvers(resolverDef);
registerRunResolvers(resolverDef);
registerReviewResolvers(resolverDef);
export const resolver = resolverDef.getDefinitions();

type DynamicPropsPayload = { extension?: { issue?: { id?: string | number } } };

const lozenge = (label: string, type: string) => ({ status: { type: 'lozenge', value: { label, type } } });

/** Collapsed status of the Task Poker panel (TP-FR-41). */
export const pokerStatus = async (payload: DynamicPropsPayload) => {
  const issueId = payload?.extension?.issue?.id;
  if (issueId === undefined) return lozenge('Not started', 'default');
  try {
    const session = await pokerStore.getSession(String(issueId));
    if (session?.state === 'VOTING') {
      const voted = currentVotes(session, await pokerStore.listVotes(session.id, session.round)).length;
      const l = statusLozenge('VOTING', { voted, total: session.participantIds.length });
      return lozenge(l.label, l.appearance);
    }
    if (session?.state === 'REVEALED') return lozenge('Revealed', 'moved');
    const p = await jira.getProperty<DecisionProperty>('app', String(issueId), DECISION_PROPERTY_KEY).catch(() => null);
    if (p?.value?.status === 'decided') {
      const l = statusLozenge('DECIDED', undefined, p.value);
      return lozenge(l.label, l.appearance);
    }
  } catch {
    // fall through
  }
  return lozenge('Not started', 'default');
};

/** Collapsed status of the AI-Fit panel: "72 · Ready with gaps" (AF-FR-24). */
export const contextStatus = async (payload: DynamicPropsPayload) => {
  const issueId = payload?.extension?.issue?.id;
  if (issueId === undefined) return lozenge('Not scored', 'default');
  try {
    const p = await jira.getProperty<StoredResult>('app', String(issueId), RESULT_PROPERTY_KEY);
    const s = statusFor(p.value);
    return lozenge(s.label, s.appearance);
  } catch {
    return lozenge('Not scored', 'default');
  }
};

export { jobsConsumer } from './aifit/jobs';

export const onIssueEvent = async (event: { eventType?: string; issue?: { id?: string | number } }) => {
  if (event?.eventType === 'avi:jira:deleted:issue' && event.issue?.id !== undefined) {
    const r = await cleanUpDeletedIssue(String(event.issue.id));
    console.log(JSON.stringify({ fn: 'onIssueEvent', eventType: event.eventType, code: 'ISSUE_DATA_DELETED', ...r }));
    return;
  }
  await aifitOnIssueEvent(event);
};

export { rovoGetReadiness, rovoGetDelegation, rovoListCandidates, rovoGetAgentBrief, rovoReportAgentRun } from './rovo/actions';
