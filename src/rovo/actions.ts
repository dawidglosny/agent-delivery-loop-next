// Rovo actions (spec delta §6). Run as the user so Jira permissions apply. Only report-agent-run
// writes: it stores the agent's own report as an unverified run, after the user's Edit permission check.
import { randomUUID } from 'node:crypto';
import { RESULT_PROPERTY_KEY } from '../aifit/inputs';
import type { StoredResult } from '../aifit/engine/types';
import { DECISION_PROPERTY_KEY, type DecisionProperty } from '../poker/domain/property';
import { getReadiness } from '../shared/readiness';
import { jira, JiraError } from '../infra/jira';
import { briefFor } from '../brief/service';
import { candidatesText, decisionText, MAX_CANDIDATES, readinessText, type Candidate } from './format';
import { decisionLaneState, toLaneRef } from '../poker/domain/lanes';
import { hashAccount, loadSettings, takeRateLimit } from '../infra/store';
import { canEditIssue } from '../infra/permissions';
import { loadDecision, saveRun } from '../run/service';
import { reportedText, runFromAgentReport } from '../run/agent';
import { latestRunText, RUNS_PROPERTY_KEY } from '../run/domain';
import { currentReview, REVIEWS_PROPERTY_KEY } from '../review/domain';
import { trustSearch } from '../ledger/service';

const KEY = /^[A-Z][A-Z0-9_]{0,9}-\d{1,9}$/;
const PROJECT = /^[A-Z][A-Z0-9_]{0,9}$/;

const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));

const errorText = (e: unknown, what: string) => {
  const status = e instanceof JiraError ? e.status : undefined;
  log({ fn: 'rovo', code: 'ERROR', status });
  if (status === 404 || status === 403 || status === 401) return `I can't see ${what}, or it doesn't exist.`;
  return `I couldn't read ${what} right now. Try again in a moment.`;
};

const normKey = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : '');

export async function rovoGetReadiness(payload: { issueKey?: unknown }) {
  const key = normKey(payload?.issueKey);
  if (!KEY.test(key)) return 'Give me a work item key such as ABC-123.';
  try {
    const r = await getReadiness(key, 'fresh', 'user');
    log({ fn: 'rovoGetReadiness', code: r ? 'OK' : 'NOT_SCORED' });
    return readinessText(key, r);
  } catch (e) {
    return errorText(e, key);
  }
}

export async function rovoGetDelegation(payload: { issueKey?: unknown }) {
  const key = normKey(payload?.issueKey);
  if (!KEY.test(key)) return 'Give me a work item key such as ABC-123.';
  try {
    const fetched = await jira.getIssue<{ id: string; properties?: Record<string, unknown> }>('user', key, ['summary'], [
      DECISION_PROPERTY_KEY,
      RESULT_PROPERTY_KEY,
      RUNS_PROPERTY_KEY,
      REVIEWS_PROPERTY_KEY,
    ]);
    // Runs and verdicts come from the app's stored copy (see ledger/domain).
    const [issue] = await trustSearch([fetched]);
    const d = (issue!.properties?.[DECISION_PROPERTY_KEY] as DecisionProperty | undefined) ?? null;
    const r = (issue!.properties?.[RESULT_PROPERTY_KEY] as StoredResult | undefined) ?? null;
    log({ fn: 'rovoGetDelegation', code: d ? 'OK' : 'NO_DECISION' });
    const lanes = (await loadSettings()).lanes.map(toLaneRef);
    const lines = [`${key}: ${decisionText(d, decisionLaneState(d, lanes, r))}.`];
    if (d?.note) lines.push(`Note: ${d.note}`);
    if (d?.status === 'decided') lines.push(`Decided ${d.decidedAt.slice(0, 10)} after ${d.voteCount} ${d.voteCount === 1 ? 'vote' : 'votes'} in round ${d.round}.`);
    if (r) lines.push(`AI-Fit ${r.score}/100 (${r.band}).`);
    const run = d?.status === 'decided' ? latestRunText(issue!.properties?.[RUNS_PROPERTY_KEY], d.decidedAt) : null;
    if (run) lines.push(run);
    const review = run ? currentReview(issue!.properties?.[RUNS_PROPERTY_KEY], issue!.properties?.[REVIEWS_PROPERTY_KEY], d!.decidedAt) : null;
    if (review && review.kind !== 'none') lines.push(`Review: ${review.label}. ${review.text}`);
    if (!d) lines.push('Run Task Poker on the work item to record a decision.');
    return lines.join('\n');
  } catch (e) {
    return errorText(e, key);
  }
}

type SearchIssue = { key: string; fields?: { summary?: string }; properties?: Record<string, unknown> };

export async function rovoListCandidates(payload: { projectKey?: unknown; sprint?: unknown }) {
  const project = normKey(payload?.projectKey);
  if (!PROJECT.test(project)) return 'Give me a project key such as TP.';
  const wantsAll = typeof payload?.sprint === 'string' && payload.sprint.trim().toLowerCase() === 'none';
  const base = `project = "${project}" AND statusCategory != Done`;
  const order = ' ORDER BY rank ASC';
  const run = (jql: string) =>
    jira.search<SearchIssue>('user', jql + order, ['summary'], [RESULT_PROPERTY_KEY, DECISION_PROPERTY_KEY], MAX_CANDIDATES);
  try {
    let scope = 'active sprint';
    let issues: SearchIssue[] = [];
    if (!wantsAll) {
      // Projects without sprints reject openSprints(); fall back to all open items.
      issues = await run(`${base} AND sprint in openSprints()`).catch(() => []);
    }
    if (issues.length === 0) {
      scope = 'all open work items';
      issues = await run(base);
    }
    const lanes = (await loadSettings()).lanes.map(toLaneRef);
    const items: Candidate[] = issues.map((i) => {
      const readiness = (i.properties?.[RESULT_PROPERTY_KEY] as StoredResult | undefined) ?? null;
      const decision = (i.properties?.[DECISION_PROPERTY_KEY] as DecisionProperty | undefined) ?? null;
      return { key: i.key, summary: i.fields?.summary ?? '', readiness, decision, laneState: decisionLaneState(decision, lanes, readiness) };
    });
    log({ fn: 'rovoListCandidates', code: 'OK', count: items.length, scope });
    return candidatesText(project, scope, items);
  } catch (e) {
    return errorText(e, `project ${project}`);
  }
}

export async function rovoGetAgentBrief(payload: { issueKey?: unknown }) {
  const key = normKey(payload?.issueKey);
  if (!KEY.test(key)) return 'Give me a work item key such as ABC-123.';
  try {
    const b = await briefFor(key, 'user');
    log({ fn: 'rovoGetAgentBrief', code: b.ok ? 'OK' : b.reason });
    if (b.ok) return b.text;
    // Say what unblocks it: without a team decision there is never a brief (fail closed).
    const next = b.reason === 'NO_DECISION' ? ' Open the work item, run Task Poker and finalize an agent or hybrid decision, then ask again.' : '';
    return `${key}: ${b.message}${next}`;
  } catch (e) {
    return errorText(e, key);
  }
}

/** The caller's account, from the invocation context only (never from inputs the LLM fills in). */
const accountOf = (context: unknown): string | null => {
  const c = (context ?? {}) as { principal?: { accountId?: unknown }; accountId?: unknown };
  const id = c.principal?.accountId ?? c.accountId;
  return typeof id === 'string' && id ? id : null;
};

/**
 * An agent reports its run back (the brief's "Report back" text or a delegate-relay result.json).
 * Stored as an unverified run recorded as the calling user, so that person can't approve it:
 * the review stays with another person. Report text is never logged.
 */
export async function rovoReportAgentRun(payload: { issueKey?: unknown; report?: unknown }, context?: unknown) {
  const key = normKey(payload?.issueKey);
  if (!KEY.test(key)) return 'Give me a work item key such as ABC-123.';
  const accountId = accountOf(context);
  if (!accountId) {
    log({ fn: 'rovoReportAgentRun', code: 'NO_ACCOUNT' });
    return "I can't tell who is reporting this run, so nothing was recorded.";
  }
  if (typeof payload?.report !== 'string' || !payload.report.trim()) {
    return 'Send the agent\'s "Report back" section (or a delegate-relay result.json) as the report.';
  }
  try {
    const issue = await jira.getIssue<{ id: string }>('user', key, ['summary'], []);
    const id = String(issue.id);
    if (!(await canEditIssue(id))) {
      log({ fn: 'rovoReportAgentRun', code: 'FORBIDDEN' });
      return `You need edit permission on ${key} to record a run. Nothing was recorded.`;
    }
    const [decision, settings] = await Promise.all([loadDecision(id), loadSettings()]);
    const lane = decision?.lane ? (settings.lanes.find((l) => l.key === decision.lane) ?? null) : null;
    const r = runFromAgentReport(payload.report, {
      decision,
      laneGates: lane?.gates ?? [],
      id: randomUUID(),
      recordedBy: accountId,
      recordedAt: new Date().toISOString(),
    });
    if (!r.ok) {
      log({ fn: 'rovoReportAgentRun', code: decision ? 'VALIDATION' : 'NO_DECISION' });
      return `${key}: ${r.message} Nothing was recorded.`;
    }
    if (!(await takeRateLimit(`run:rl:${id}:${hashAccount(accountId)}`, 10_000))) {
      return `A run was just recorded on ${key}. Wait a moment before reporting again.`;
    }
    const saved = await saveRun(id, r.run);
    if (!saved) {
      log({ fn: 'rovoReportAgentRun', code: 'UNREADABLE' });
      return `${key}: the stored run history can't be read, so nothing was recorded (stored runs are never overwritten).`;
    }
    log({ fn: 'rovoReportAgentRun', code: 'OK', status: r.run.status, dropped: r.droppedGates.length });
    return reportedText(key, lane?.name ?? null, r);
  } catch (e) {
    return errorText(e, key);
  }
}
