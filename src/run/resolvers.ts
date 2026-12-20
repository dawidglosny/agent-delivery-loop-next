// Agent run results for the Task Poker panel. A person records what the agent reported back.
// Reads run as the user; a save needs Edit permission on the work item. Run text is never logged.
import type Resolver from '@forge/resolver';
import { randomUUID } from 'node:crypto';
import { jira, JiraError } from '../infra/jira';
import { hashAccount, loadSettings, takeRateLimit } from '../infra/store';
import {
  MAX_EVIDENCE,
  MAX_FILE_CHARS,
  MAX_FILES,
  MAX_QUESTIONS,
  MAX_SUMMARY,
  NO_RUNS,
  runsView,
  SELF_REPORT,
  validateRun,
  type RunDraft,
  type RunsView,
} from './domain';
import { parsePasted } from './relay';
import { loadDecision, loadRuns, saveRun } from './service';
import { UNVERIFIED_TEXT } from '../ledger/domain';
import { AI_REVIEW_NOTE, latestRun, MAX_NOTE, reviewBlocker, reviewState, type ReviewState } from '../review/domain';
import { loadReviews } from '../review/service';
import { canEditIssue } from '../infra/permissions';

type Ctx = { accountId?: string; extension?: { issue?: { id?: string | number } } };

export type RunLimits = { summary: number; openQuestions: number; files: number; fileChars: number; evidence: number };

export type AgentRunView =
  | {
      available: true;
      canRecord: boolean;
      /** Why the form is off, when it is. */
      recordNote: string | null;
      laneName: string | null;
      laneGates: string[];
      runs: RunsView;
      selfReport: string;
      noRuns: string;
      limits: RunLimits;
      review: ReviewPanel;
    }
  | { available: false; text: string };

export type ReviewPanel = {
  /** Review state per shown run id (computed, never stored). */
  states: Record<string, ReviewState>;
  /** The run that can be reviewed now: the latest run of the current decision. */
  latestRunId: string | null;
  canReview: boolean;
  /** Why this person can't review the latest run, or why reviewing is off. */
  reviewNote: string | null;
  aiReviewNote: string | null;
  noteLimit: number;
};

const REVIEWS_UNAVAILABLE = 'Review history unavailable. Reviewing is off so stored verdicts are not overwritten.';

const LIMITS: RunLimits = { summary: MAX_SUMMARY, openQuestions: MAX_QUESTIONS, files: MAX_FILES, fileChars: MAX_FILE_CHARS, evidence: MAX_EVIDENCE };
const UNAVAILABLE = 'Run history unavailable. Recording is off so stored runs are not overwritten.';

const fail = (code: string, message: string, field?: string) => ({ ok: false as const, error: { code, message, ...(field ? { field } : {}) } });
const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));
const issueIdOf = (ctx: Ctx) => {
  const id = ctx.extension?.issue?.id;
  return id === undefined || id === null ? null : String(id);
};
const statusOf = (e: unknown) => (e instanceof JiraError ? e.status : undefined);
const ID = /^[A-Za-z0-9-]{8,64}$/;

export async function buildView(issueId: string, accountId: string): Promise<AgentRunView> {
  const [decision, stored, settings, edit, reviews, done] = await Promise.all([
    loadDecision(issueId),
    loadRuns(issueId),
    loadSettings(),
    canEditIssue(issueId),
    loadReviews(issueId).catch(() => ({ ok: false as const })),
    // Display only (the review label): unknown reads as not done.
    jira
      .getIssue<{ fields?: { status?: { statusCategory?: { key?: string } } } }>('user', issueId, ['status'], [])
      .then((i) => i.fields?.status?.statusCategory?.key === 'done')
      .catch(() => false),
  ]);
  if (!stored.ok) return { available: false, text: stored.unverified ? UNVERIFIED_TEXT : UNAVAILABLE };
  const lane = decision?.lane ? (settings.lanes.find((l) => l.key === decision.lane) ?? null) : null;
  const agentWork = decision !== null && decision.option !== 'human';
  const recordNote = !agentWork
    ? 'Finalize an agent or hybrid decision before recording a run.'
    : !edit
      ? 'You need edit permission on this work item to record a run.'
      : null;
  const decidedAt = decision?.decidedAt ?? null;
  const view = runsView(stored.runs, decidedAt, lane);
  const latest = agentWork ? latestRun(stored.runs, decidedAt) : null;
  const states: Record<string, ReviewState> = {};
  if (reviews.ok) {
    for (const r of stored.runs.filter((x) => x.decidedAt === decidedAt)) states[r.id] = reviewState(r, stored.runs, reviews.reviews, decidedAt, done);
  }
  const blocker = !reviews.ok ? ('unverified' in reviews && reviews.unverified ? UNVERIFIED_TEXT : REVIEWS_UNAVAILABLE) : reviewBlocker({ run: latest, accountId, canEdit: edit });
  const review: ReviewPanel = {
    states,
    latestRunId: latest?.id ?? null,
    canReview: latest !== null && blocker === null,
    reviewNote: latest ? blocker : null,
    aiReviewNote: agentWork && decision?.reviewer === 'agent' ? AI_REVIEW_NOTE : null,
    noteLimit: MAX_NOTE,
  };
  return {
    available: true,
    review,
    canRecord: recordNote === null,
    recordNote,
    laneName: lane?.name ?? null,
    laneGates: lane?.gates ?? [],
    runs: view,
    selfReport: SELF_REPORT,
    noRuns: NO_RUNS,
    limits: LIMITS,
  };
}

export function registerRunResolvers(resolver: Resolver) {
  resolver.define('run.list', async ({ context }) => {
    const ctx = context as Ctx;
    const id = issueIdOf(ctx);
    if (!id || !ctx.accountId) return fail('VALIDATION', 'Open the run results from a work item.');
    try {
      const data = await buildView(id, ctx.accountId);
      log({ fn: 'run.list', code: data.available ? 'OK' : 'UNREADABLE', count: data.available ? data.runs.current.length : undefined });
      return { ok: true as const, data };
    } catch (e) {
      log({ fn: 'run.list', code: 'ERROR', status: statusOf(e) });
      return { ok: true as const, data: { available: false, text: UNAVAILABLE } satisfies AgentRunView };
    }
  });

  /** Fills the form from pasted "Report back" text or a delegate-relay result.json. Nothing is stored or logged. */
  resolver.define('run.parse', async ({ payload, context }) => {
    const id = issueIdOf(context as Ctx);
    const text = (payload as { text?: unknown })?.text;
    if (!id) return fail('VALIDATION', 'Open the run results from a work item.');
    try {
      const decision = await loadDecision(id);
      const settings = await loadSettings();
      const lane = decision?.lane ? settings.lanes.find((l) => l.key === decision.lane) : undefined;
      const r = parsePasted(text, lane?.gates ?? []);
      if (!r.ok) {
        log({ fn: 'run.parse', code: r.code });
        return fail('VALIDATION', r.message);
      }
      log({ fn: 'run.parse', code: r.found ? 'OK' : 'NOTHING_FOUND', relay: r.source !== null });
      const { draft, droppedGates, found, notes, source } = r;
      return { ok: true as const, data: { draft, droppedGates, found, notes, source } };
    } catch (e) {
      log({ fn: 'run.parse', code: 'ERROR', status: statusOf(e) });
      return fail('INTERNAL', "Couldn't read the report. Fill in the form instead.");
    }
  });

  resolver.define('run.record', async ({ payload, context }) => {
    const ctx = context as Ctx;
    const id = issueIdOf(ctx);
    if (!id || !ctx.accountId) return fail('VALIDATION', 'Open the run results from a work item.');
    try {
      if (!(await canEditIssue(id))) return fail('FORBIDDEN', 'You need edit permission on this work item to record a run.');
      const p = (payload ?? {}) as { run?: unknown; id?: unknown };
      const [decision, settings] = await Promise.all([loadDecision(id), loadSettings()]);
      const lane = decision?.lane ? settings.lanes.find((l) => l.key === decision.lane) : undefined;
      const v = validateRun(p.run, {
        decision,
        laneGates: lane?.gates ?? [],
        id: typeof p.id === 'string' && ID.test(p.id) ? p.id : randomUUID(),
        recordedBy: ctx.accountId,
        recordedAt: new Date().toISOString(),
      });
      if (!v.ok) {
        log({ fn: 'run.record', code: 'VALIDATION', field: v.error.field });
        return fail('VALIDATION', v.error.message, v.error.field);
      }
      // After validation, so fixing a field and saving again is not blocked.
      if (!(await takeRateLimit(`run:rl:${id}:${hashAccount(ctx.accountId)}`, 10_000))) {
        return fail('RATE_LIMITED', 'A run was just recorded. Wait a moment.');
      }
      const saved = await saveRun(id, v.value.run);
      if (!saved) {
        log({ fn: 'run.record', code: 'UNREADABLE' });
        const stored = await loadRuns(id, 'app').catch(() => null);
        return fail('UNREADABLE', stored && !stored.ok && stored.unverified ? UNVERIFIED_TEXT : UNAVAILABLE);
      }
      log({ fn: 'run.record', code: 'OK', count: saved.runs.length, dropped: v.value.droppedGates.length });
      return { ok: true as const, data: await buildView(id, ctx.accountId) };
    } catch (e) {
      const status = statusOf(e);
      log({ fn: 'run.record', code: 'ERROR', status });
      if (status === 403 || status === 404) return fail('FORBIDDEN', 'You need edit permission on this work item to record a run.');
      return fail('INTERNAL', "Couldn't save the run. The earlier runs are unchanged. Retry.");
    }
  });
}
