// Review sign-off (ROADMAP "Then": Review sign-off as a first-class step). Pure: no Forge imports.
// A person signs off on one agent run. A verdict never moves the work item, merges or opens anything.
import { bytesOf, PROPERTY_BUDGET_BYTES, readRuns, type Run } from '../run/domain';

export const REVIEWS_PROPERTY_KEY = 'next.adl.reviews';
export const REVIEWS_SCHEMA_VERSION = 1;

export type Verdict = 'approved' | 'changes-requested';
export const VERDICTS: readonly Verdict[] = ['approved', 'changes-requested'];

export type Review = {
  id: string;
  runId: string;
  /** The decision the reviewed run belongs to. */
  decidedAt: string;
  /** The run's pull request when it was reviewed (copied, never fetched). */
  pullRequest: string | null;
  /** One of VERDICTS when written; read leniently. */
  verdict: string;
  note: string;
  reviewedBy: string;
  reviewedAt: string;
};

/** Public contract `next.adl.reviews`. No stored "current verdict": the state is always computed. */
export type ReviewsProperty = { schemaVersion: 1; reviews: Review[] };

export const MAX_REVIEWS = 20;
export const MAX_NOTE = 500;

export const SELF_REVIEW = 'You recorded this run. Another person with edit permission reviews it.';
export const NO_EDIT = 'You need edit permission on this work item to review.';
export const NOT_COMPLETED = 'Nothing to review: the run did not complete.';
export const NOT_LATEST = 'Only the latest run of the current decision can be reviewed.';
export const AI_REVIEW_NOTE = 'The decision chose AI review. AI review never counts as approval; a person can still sign off here.';

export type ReviewError = { code: 'VALIDATION' | 'FORBIDDEN'; message: string; field?: string };
export type ReviewOutcome<T> = { ok: true; value: T } | { ok: false; error: ReviewError };
const ok = <T>(value: T): ReviewOutcome<T> => ({ ok: true, value });
const refuse = <T = never>(code: ReviewError['code'], message: string, field?: string): ReviewOutcome<T> => ({
  ok: false,
  error: { code, message, ...(field ? { field } : {}) },
});

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim() : '');
const str = (v: unknown) => (typeof v === 'string' ? v : '');

export type ReviewDecision = { option: string; decidedAt: string };

/** The latest run of the current decision, or null. */
export function latestRun(runs: Run[], decidedAt: string | null): Run | null {
  if (decidedAt === null) return null;
  return [...runs].reverse().find((r) => r.decidedAt === decidedAt) ?? null;
}

/** Why this person may not review the run, or null when they may. */
export function reviewBlocker(p: { run: Run | null; accountId: string; canEdit: boolean }): string | null {
  if (!p.run) return null;
  if (p.run.status !== 'completed') return NOT_COMPLETED;
  if (!p.canEdit) return NO_EDIT;
  if (p.run.recordedBy === p.accountId) return SELF_REVIEW;
  return null;
}

export type ReviewContext = {
  decision: ReviewDecision | null;
  runs: Run[];
  accountId: string;
  canEdit: boolean;
  id: string;
  now: string;
};

/** Server-side validation of a verdict. Untrusted input in, a stored Review out. */
export function validateReview(input: unknown, ctx: ReviewContext): ReviewOutcome<Review> {
  const d = ctx.decision;
  if (!d || (d.option !== 'agent' && d.option !== 'hybrid')) return refuse('VALIDATION', 'There is no agent or hybrid decision to review.');
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const latest = latestRun(ctx.runs, d.decidedAt);
  if (!latest || o.runId !== latest.id) return refuse('VALIDATION', NOT_LATEST, 'runId');
  const blocker = reviewBlocker({ run: latest, accountId: ctx.accountId, canEdit: ctx.canEdit });
  if (blocker) return refuse(blocker === NOT_COMPLETED ? 'VALIDATION' : 'FORBIDDEN', blocker);
  if (!VERDICTS.includes(o.verdict as Verdict)) return refuse('VALIDATION', 'Pick Approve or Request changes.', 'verdict');
  const note = text(o.note);
  if (note.length > MAX_NOTE) return refuse('VALIDATION', `Note: at most ${MAX_NOTE} characters.`, 'note');
  if (o.verdict === 'changes-requested' && !note) return refuse('VALIDATION', 'Say what needs to change.', 'note');
  return ok({
    id: ctx.id,
    runId: latest.id,
    decidedAt: d.decidedAt,
    pullRequest: latest.pullRequest,
    verdict: o.verdict as Verdict,
    note,
    reviewedBy: ctx.accountId,
    reviewedAt: ctx.now,
  });
}

/** Adds a verdict (history is kept): at most MAX_REVIEWS, then the oldest go until it fits the budget. */
export function appendReview(existing: Review[], review: Review): ReviewsProperty {
  let reviews = [...existing.filter((r) => !(r.id === review.id && r.reviewedBy === review.reviewedBy)), review].slice(-MAX_REVIEWS);
  const build = (rs: Review[]): ReviewsProperty => ({ schemaVersion: 1, reviews: rs });
  while (reviews.length > 1 && bytesOf(build(reviews)) > PROPERTY_BUDGET_BYTES) reviews = reviews.slice(1);
  return build(reviews);
}

/** `unverified`: the verdicts have no stored copy in the app (see ledger/domain): nothing counts. */
export type ReadReviews = { ok: true; reviews: Review[] } | { ok: false; unverified?: true };

/** Missing → no reviews. A newer schema or an unreadable value → not ok (reviewing is turned off). */
export function readReviews(raw: unknown): ReadReviews {
  if (raw === undefined || raw === null) return { ok: true, reviews: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false };
  const p = raw as Record<string, unknown>;
  if (p.unverified === true) return { ok: false, unverified: true };
  if (typeof p.schemaVersion === 'number' && p.schemaVersion > REVIEWS_SCHEMA_VERSION) return { ok: false };
  if (!Array.isArray(p.reviews)) return { ok: false };
  const reviews: Review[] = [];
  for (const r of p.reviews) {
    // An unreadable entry makes the whole value unreadable: reviewing is turned off instead of
    // a save writing the value back without it.
    if (!r || typeof r !== 'object') return { ok: false };
    const o = r as Record<string, unknown>;
    if (!str(o.id) || !str(o.runId) || !str(o.reviewedAt)) return { ok: false };
    reviews.push({
      id: str(o.id),
      runId: str(o.runId),
      decidedAt: str(o.decidedAt),
      pullRequest: str(o.pullRequest) || null,
      verdict: str(o.verdict),
      note: str(o.note),
      reviewedBy: str(o.reviewedBy),
      reviewedAt: str(o.reviewedAt),
    });
  }
  return { ok: true, reviews };
}

// ---------- state (always computed, never stored)

export type ReviewStateKind = 'awaiting' | 'approved' | 'changes-requested' | 'out-of-date' | 'nothing-to-review' | 'unknown' | 'none';
export type Appearance = 'success' | 'removed' | 'moved' | 'inprogress' | 'default';

export type ReviewState = {
  kind: ReviewStateKind;
  label: string;
  appearance: Appearance;
  /** The explanation shown next to the state. */
  text: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  note: string | null;
  /** Earlier verdicts on the same run, superseded by the latest one. */
  earlier: number;
};

const VERDICT_LABEL: Record<Verdict, string> = { approved: 'Approved', 'changes-requested': 'Changes requested' };
const VERDICT_APPEARANCE: Record<Verdict, Appearance> = { approved: 'success', 'changes-requested': 'removed' };

/** Verdicts on one run of one decision, oldest first. */
const verdictsFor = (run: Run, reviews: Review[]) =>
  reviews.filter((r) => r.runId === run.id && r.decidedAt === run.decidedAt).sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt));

/**
 * The review state of a run: a verdict counts only while its run is the latest run of the
 * current decision. A newer run or a re-decide makes it "out of date"; it is never carried over.
 */
/** `done`: the work item is in a Done status, so an unreviewed run is no longer "awaiting" in words (the board says the same). */
export function reviewState(run: Run, runs: Run[], reviews: Review[], decidedAt: string | null, done = false): ReviewState {
  const latest = latestRun(runs, decidedAt);
  const verdicts = verdictsFor(run, reviews);
  const last = verdicts.at(-1) ?? null;
  const base = { reviewedBy: last?.reviewedBy ?? null, reviewedAt: last?.reviewedAt ?? null, note: last?.note || null, earlier: Math.max(0, verdicts.length - 1) };
  const date = last ? last.reviewedAt.slice(0, 10) : '';

  if (last) {
    const label = VERDICT_LABEL[last.verdict as Verdict];
    if (run.decidedAt !== decidedAt) {
      return { ...base, kind: 'out-of-date', label: 'Review out of date', appearance: 'default', text: `${label ?? 'Reviewed'} on ${date}, but the decision changed since.` };
    }
    if (latest?.id !== run.id) {
      return { ...base, kind: 'out-of-date', label: 'Review out of date', appearance: 'default', text: `${label ?? 'Reviewed'} on ${date}, but a newer run was recorded since.` };
    }
    if (!label) return { ...base, kind: 'unknown', label: 'Unknown verdict', appearance: 'default', text: 'This verdict is not recognised and does not count.' };
    return {
      ...base,
      kind: last.verdict as Verdict,
      label,
      appearance: VERDICT_APPEARANCE[last.verdict as Verdict],
      text: last.verdict === 'approved' ? `Approved on ${date}.` : `Changes requested on ${date}.`,
    };
  }
  if (run.status !== 'completed') return { ...base, kind: 'nothing-to-review', label: 'Nothing to review', appearance: 'default', text: 'The run did not complete.' };
  if (latest?.id !== run.id || run.decidedAt !== decidedAt) {
    return { ...base, kind: 'none', label: 'Not reviewed', appearance: 'default', text: 'A newer run was recorded before this one was reviewed.' };
  }
  if (done) {
    // Still reviewable (kind stays "awaiting"), but the work item has landed: say so instead of "awaiting".
    return { ...base, kind: 'awaiting', label: 'Not reviewed', appearance: 'default', text: 'Moved to Done without a review sign-off. A person with edit permission can still review this run.' };
  }
  return { ...base, kind: 'awaiting', label: 'Awaiting review', appearance: 'inprogress', text: 'A person with edit permission reviews this run.' };
}

/** Review state of the latest run of the current decision, for the board and Rovo. Null without a run. */
export function currentReview(rawRuns: unknown, rawReviews: unknown, decidedAt: string | null): ReviewState | null {
  const runs = readRuns(rawRuns);
  const reviews = readReviews(rawReviews);
  if (!runs.ok || !reviews.ok) return null;
  const latest = latestRun(runs.runs, decidedAt);
  return latest ? reviewState(latest, runs.runs, reviews.reviews, decidedAt) : null;
}

/** Explicit rework from review: the decision had at least one "changes requested" verdict. */
export function reviewRework(rawReviews: unknown, decidedAt: string): boolean {
  const r = readReviews(rawReviews);
  return r.ok && r.reviews.some((x) => x.decidedAt === decidedAt && x.verdict === 'changes-requested');
}
