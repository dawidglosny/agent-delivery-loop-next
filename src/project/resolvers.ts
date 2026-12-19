// Project page list (IA-FR-11): open work items with AI-Fit readiness and the team decision.
import type Resolver from '@forge/resolver';
import { RESULT_PROPERTY_KEY } from '../aifit/inputs';
import type { Band, StoredResult } from '../aifit/engine/types';
import { enqueue } from '../aifit/jobs';
import { DECISION_PROPERTY_KEY, type DecisionProperty } from '../poker/domain/property';
import { decisionLaneState, laneRiskWarning, toGuardReadiness, toLaneRef, type LaneRef, type LaneStatus } from '../poker/domain/lanes';
import { groupOf, type Group } from '../rovo/format';
import { jira, JiraError } from '../infra/jira';
import { hashAccount, loadSettings, takeRateLimit } from '../infra/store';
import { projectDeliveryStats } from '../outcome/service';
import type { DeliveryStats } from '../outcome/domain';
import type { LaneRecord } from '../outcome/lanes';
import { lastRun, readRuns, RUNS_PROPERTY_KEY, type Appearance } from '../run/domain';
import { currentReview, REVIEWS_PROPERTY_KEY } from '../review/domain';
import { DISPATCH_PROPERTY_KEY } from '../dispatch/domain';
import { OUTCOME_PROPERTY_KEY } from '../outcome/domain';
import { buildBoard, handedOffIds, type Board, type BoardInput } from '../board/domain';

export type ProjectRow = {
  id: string;
  key: string;
  summary: string;
  issueType: string;
  status: string;
  score: number | null;
  band: Band | null;
  bandCapped: boolean;
  gapCount: number;
  projectedScore: number | null;
  decision: Pick<DecisionProperty, 'status' | 'option' | 'modelTier' | 'reviewer' | 'consensusPct' | 'lane'> | null;
  /** The decision's lane against current settings and readiness; null when not decided. */
  laneState: { status: LaneStatus; name: string | null; reason: string | null } | null;
  /** A risky item in an autonomous lane: a warning only (the guard allowed it, e.g. with a human reviewer). */
  riskWarning: string | null;
  /** Latest agent run of the current decision (self-reported); null when none. */
  lastRun: { label: string; appearance: Appearance; review: { label: string; appearance: Appearance; text: string } | null } | null;
  group: Group;
};

export type ProjectView = {
  projectKey: string;
  rows: ProjectRow[];
  truncated: boolean;
  /** Null when the outcome search failed; the board still shows the rows. */
  outcomes: (DeliveryStats & { truncated: boolean; byLane: LaneRecord[] }) | null;
  /** The Agent work tab: derived from the same two searches, never stored. */
  board: Board & { landedTruncated: boolean; landedUnavailable: boolean; dispatchUnavailable: boolean };
};

type Ctx = { accountId?: string; extension?: { project?: { key?: string; id?: string | number } } };
type SearchIssue = {
  id: string;
  key: string;
  fields?: { summary?: string; issuetype?: { name?: string }; status?: { name?: string; statusCategory?: { key?: string } } };
  properties?: Record<string, unknown>;
};

const LIMIT = 100;
/** Recently Done candidates for the Landed column (filtered by the outcome's Done date). */
const DONE_LIMIT = 50;
/** Jira returns at most 5 entity properties per search, so the dispatch marker comes from its own search. */
const PROPS = [RESULT_PROPERTY_KEY, DECISION_PROPERTY_KEY, RUNS_PROPERTY_KEY, REVIEWS_PROPERTY_KEY, OUTCOME_PROPERTY_KEY];

/** `handedOff`: the Agent work tab has the item past "To hand off" (see handedOffIds). */
export function toRow(i: SearchIssue, lanes: LaneRef[] = [], handedOff = false): ProjectRow {
  const r = (i.properties?.[RESULT_PROPERTY_KEY] as StoredResult | undefined) ?? null;
  const d = (i.properties?.[DECISION_PROPERTY_KEY] as DecisionProperty | undefined) ?? null;
  const summary = i.fields?.summary ?? '';
  const ls = decisionLaneState(d, lanes, r);
  return {
    id: String(i.id),
    key: i.key,
    summary,
    issueType: i.fields?.issuetype?.name ?? '',
    status: i.fields?.status?.name ?? '',
    score: r?.score ?? null,
    band: r?.band ?? null,
    bandCapped: r?.bandCapped ?? false,
    gapCount: r?.gaps.length ?? 0,
    projectedScore: r?.projectedScore ?? null,
    decision: d
      ? { status: d.status, option: d.option, modelTier: d.modelTier, reviewer: d.reviewer, consensusPct: d.consensusPct, lane: d.lane ?? null }
      : null,
    laneState: ls ? { status: ls.status, name: ls.lane?.name ?? null, reason: ls.reason } : null,
    riskWarning: ls?.status === 'ok' ? laneRiskWarning(ls.lane, toGuardReadiness(r), d?.reviewer) : null,
    lastRun: lastRunOf(i.properties?.[RUNS_PROPERTY_KEY], i.properties?.[REVIEWS_PROPERTY_KEY], d),
    group: groupOf({ key: i.key, summary, readiness: r, decision: d, laneState: ls, handedOff }),
  };
}

function lastRunOf(raw: unknown, rawReviews: unknown, d: DecisionProperty | null): ProjectRow['lastRun'] {
  if (d?.status !== 'decided') return null;
  const r = readRuns(raw);
  const last = r.ok ? lastRun(r.runs, d.decidedAt) : null;
  if (!last) return null;
  const rv = currentReview(raw, rawReviews, d.decidedAt);
  const review = rv && rv.kind !== 'nothing-to-review' && rv.kind !== 'none' ? { label: rv.label, appearance: rv.appearance, text: rv.text } : null;
  return { label: last.label, appearance: last.appearance, review };
}

const projectKeyOf = (ctx: Ctx) => {
  const k = ctx.extension?.project?.key;
  return typeof k === 'string' && /^[A-Z][A-Z0-9_]{0,9}$/.test(k) ? k : null;
};

/** One retry on a Jira 5xx, so a passing hiccup doesn't show a column as unavailable. */
async function retry5xx<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof JiraError && e.status >= 500) return fn();
    throw e;
  }
}

const boardInput = (i: SearchIssue, done: boolean, dispatch?: Map<string, unknown>): BoardInput => ({
  id: String(i.id),
  key: i.key,
  summary: i.fields?.summary ?? '',
  done,
  inProgress: i.fields?.status?.statusCategory?.key === 'indeterminate',
  decision: (i.properties?.[DECISION_PROPERTY_KEY] as DecisionProperty | undefined) ?? null,
  readiness: (i.properties?.[RESULT_PROPERTY_KEY] as StoredResult | undefined) ?? null,
  outcome: i.properties?.[OUTCOME_PROPERTY_KEY],
  runs: i.properties?.[RUNS_PROPERTY_KEY],
  reviews: i.properties?.[REVIEWS_PROPERTY_KEY],
  dispatch: dispatch?.get(String(i.id)),
});

async function list(projectKey: string): Promise<ProjectView> {
  const settings = await loadSettings();
  const lanes = settings.lanes.map(toLaneRef);
  // Two searches with their own limits: Done items never push open ones out of the Work items table.
  const openJql = `project = "${projectKey}" AND statusCategory != Done ORDER BY rank ASC`;
  const [issues, dispatched, done, outcomes] = await Promise.all([
    jira.search<SearchIssue>('user', openJql, ['summary', 'issuetype', 'status'], PROPS, LIMIT),
    // Same query and limit, only the marker: a failure fails closed (the board shows Needs attention).
    retry5xx(() => jira.search<SearchIssue>('user', openJql, ['summary'], [DISPATCH_PROPERTY_KEY], LIMIT)).catch((e) => {
      console.log(JSON.stringify({ fn: 'project.dispatch', code: 'ERROR', status: e instanceof JiraError ? e.status : undefined }));
      return null;
    }),
    retry5xx(() =>
      jira.search<SearchIssue>(
        'user',
        `project = "${projectKey}" AND statusCategory = Done AND nextAdlDelivered > 0 ORDER BY updated DESC`,
        ['summary', 'status'],
        PROPS,
        DONE_LIMIT,
      ),
    ).catch((e) => {
        console.log(JSON.stringify({ fn: 'project.done', code: 'ERROR', status: e instanceof JiraError ? e.status : undefined }));
        return null;
      }),
    projectDeliveryStats(projectKey, lanes).catch((e) => {
      console.log(JSON.stringify({ fn: 'project.outcomes', code: 'ERROR', status: e instanceof JiraError ? e.status : undefined }));
      return null;
    }),
  ]);
  // Missing dispatch data reads as unreadable (not as "never dispatched"), so no card claims Ready on a guess.
  const markers = new Map<string, unknown>(
    dispatched ? dispatched.map((i) => [String(i.id), i.properties?.[DISPATCH_PROPERTY_KEY]]) : issues.map((i) => [String(i.id), 'unavailable']),
  );
  const now = Date.now();
  const openInputs = issues.map((i) => boardInput(i, false, markers));
  const board = buildBoard([...openInputs, ...(done ?? []).map((i) => boardInput(i, true))], lanes, now);
  const handedOff = handedOffIds(openInputs, lanes, now);
  return {
    projectKey,
    rows: issues.map((i) => toRow(i, lanes, handedOff.has(String(i.id)))),
    truncated: issues.length >= LIMIT,
    outcomes,
    board: { ...board, landedTruncated: (done?.length ?? 0) >= DONE_LIMIT, landedUnavailable: done === null, dispatchUnavailable: dispatched === null },
  };
}

const fail = (code: string, message: string) => ({ ok: false as const, error: { code, message } });

export function registerProjectResolvers(resolver: Resolver) {
  resolver.define('project.list', async ({ context }) => {
    const key = projectKeyOf(context as Ctx);
    if (!key) return fail('VALIDATION', 'Open this page from a project.');
    try {
      const view = await list(key);
      console.log(JSON.stringify({ fn: 'project.list', count: view.rows.length, code: 'OK' }));
      return { ok: true as const, data: view };
    } catch (e) {
      const status = e instanceof JiraError ? e.status : undefined;
      console.log(JSON.stringify({ fn: 'project.list', code: 'ERROR', status }));
      return fail(status === 403 || status === 404 ? 'FORBIDDEN' : 'INTERNAL', "Couldn't load work items. Retry.");
    }
  });

  /** Queue scoring of the listed items that have no score yet (backfill). */
  resolver.define('project.scoreMissing', async ({ context }) => {
    const ctx = context as Ctx;
    const key = projectKeyOf(ctx);
    if (!key || !ctx.accountId) return fail('VALIDATION', 'Open this page from a project.');
    if (!(await takeRateLimit(`af:rl:project:${key}:${hashAccount(ctx.accountId)}`, 30_000))) {
      return fail('RATE_LIMITED', 'Scoring was just started. Wait a moment.');
    }
    try {
      const view = await list(key);
      const missing = view.rows.filter((r) => r.score === null).map((r) => ({ kind: 'rescore' as const, issueId: r.id }));
      await enqueue(missing);
      console.log(JSON.stringify({ fn: 'project.scoreMissing', queued: missing.length, code: 'OK' }));
      return { ok: true as const, data: { queued: missing.length } };
    } catch {
      return fail('INTERNAL', "Couldn't start scoring. Retry.");
    }
  });
}
