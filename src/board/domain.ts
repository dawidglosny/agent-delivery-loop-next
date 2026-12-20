// The board as a state machine (ROADMAP "Then"). Pure: no Forge imports. Every column is derived
// from data the app already stores; nothing about the board itself is stored or written.
import type { StoredResult } from '../aifit/engine/types';
import { decisionLabel, type DecisionProperty } from '../poker/domain/property';
import { decisionLaneState, isRoutable, laneRiskWarning, toGuardReadiness, type LaneRef } from '../poker/domain/lanes';
import { readRuns, statusLabel, type Run } from '../run/domain';
import { laneFit, runFit } from '../poker/domain/fit';
import { latestRun, readReviews, reviewState } from '../review/domain';
import { readDispatch, viaText } from '../dispatch/domain';
import { isUnverified, UNVERIFIED_TEXT } from '../ledger/domain';

export type Column = 'ready' | 'dispatched' | 'review' | 'landed' | 'rework' | 'attention';
export const COLUMNS: Column[] = ['ready', 'dispatched', 'review', 'landed', 'rework', 'attention'];
export const COLUMN_LABEL: Record<Column, string> = {
  ready: 'To hand off',
  dispatched: 'Dispatched',
  review: 'In review',
  landed: 'Landed',
  rework: 'Rework',
  attention: 'Needs attention',
};

export const LANDED_DAYS = 14;
export const CELL_CAP = 8;
/** Card summaries are cut to this many characters. */
export const SUMMARY_MAX = 90;
export const NO_LANE = '__none';
export const REMOVED_LANE = '__removed';

export type Appearance = 'success' | 'removed' | 'moved' | 'inprogress' | 'default';
/** `explain`: the card also shows the tooltip as text, so the reason is readable without a mouse. */
export type Tag = { label: string; appearance: Appearance; tooltip: string | null; explain?: boolean };

export type BoardInput = {
  id: string;
  key: string;
  summary: string;
  done: boolean;
  /** Jira status category "In Progress" (indeterminate). Optional: older callers leave it out. */
  inProgress?: boolean;
  decision: DecisionProperty | null;
  readiness: StoredResult | null;
  outcome: unknown;
  runs: unknown;
  reviews: unknown;
  dispatch: unknown;
};

export type Card = {
  id: string;
  key: string;
  summary: string;
  label: string;
  column: Column;
  /** Why the card is in its column. */
  reason: string;
  tags: Tag[];
  lane: string;
  /** Open blockers that keep a decided, not yet handed-off item out of "To hand off" (QA M6). */
  blockedBy?: string[];
};

/** Why an item has no card: not agent work, being re-decided, or Done outside the Landed window. */
export type Skip = 'human' | 'voting' | 'undecided' | 'old';

const day = (iso: string) => iso.slice(0, 10);
/** " on 2026-12-18", or nothing when the date is missing. */
const onDay = (iso: string | null | undefined) => (iso ? ` on ${day(iso)}` : '');
const str = (v: unknown) => (typeof v === 'string' ? v : '');

type OutcomeLike = { decidedAt: string; state: string; reworkCount: number; lastDoneAt: string; firstDoneAt: string };
function readOutcome(raw: unknown): OutcomeLike | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!str(o.decidedAt)) return null;
  return {
    decidedAt: str(o.decidedAt),
    state: str(o.state),
    reworkCount: typeof o.reworkCount === 'number' ? o.reworkCount : 0,
    lastDoneAt: str(o.lastDoneAt),
    firstDoneAt: str(o.firstDoneAt),
  };
}

/** The date a Done item last reached Done (lastDoneAt; firstDoneAt for older outcomes). */
export const doneDate = (raw: unknown): string | null => {
  const o = readOutcome(raw);
  return o ? o.lastDoneAt || o.firstDoneAt || null : null;
};

/**
 * Open blockers by key, from the AI-Fit check (C4.1 lists inward "Blocks" links whose other item is not Done).
 * Empty when there is no score: a missing score is handled by the lane and hand-off checks, not here.
 */
export function openBlockers(r: StoredResult | null): string[] {
  const keys = r?.gaps?.find((g) => g.id === 'C4.1')?.params?.keys;
  return Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string' && k.length > 0) : [];
}

/** "KAN-28 (open)" or "KAN-28 and KAN-29 (open)". */
const blockerText = (keys: string[]) =>
  `${keys.length > 1 ? `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}` : keys[0]} (open)`;

/** Done within the Landed window, by the outcome's Done date (not `updated`, which every comment bumps). */
export function inLandedWindow(raw: unknown, now: number): boolean {
  const d = doneDate(raw);
  return d !== null && now - Date.parse(d) <= LANDED_DAYS * 86_400_000;
}

/**
 * Where one work item sits, first match wins:
 * 1 Done in Jira → Landed (Done before the current decision is still Landed, said so).
 * 2 Reopened after Done for this decision → Rework.
 * 3 Unverified (no stored copy) or unreadable run, review or dispatch data → Needs attention (fail closed).
 * 4 Changes requested on the latest run → Rework.
 * 5 Lane not routable → Needs attention.
 * 6 Latest run failed, timed out, stalled or needs input → Needs attention.
 * 7 Latest run completed → In review (awaiting, or approved and waiting to land).
 * 8 Dispatched for this decision → Dispatched.
 * 9 Blocked by open work items → Needs attention (not handed off yet: see Card.blockedBy).
 * 10 Otherwise → To hand off.
 */
export function stateOf(i: BoardInput, lanes: LaneRef[], now: number): Card | Skip {
  const d = i.decision;
  if (!d) return 'undecided';
  if (d.status !== 'decided') return 'voting';
  if (d.option === 'human') return 'human';
  if (i.done && !inLandedWindow(i.outcome, now)) return 'old';

  const ls = decisionLaneState(d, lanes, i.readiness);
  const laneName = ls?.lane?.name ?? null;
  const lane = d.lane ? (lanes.some((l) => l.key === d.lane) ? d.lane : REMOVED_LANE) : NO_LANE;
  const tags: Tag[] = [];
  if (ls && !isRoutable(ls.status)) tags.push({ label: 'Lane blocked', appearance: 'removed', tooltip: ls.reason, explain: true });
  else if (ls?.status === 'ok') {
    const risk = laneRiskWarning(ls.lane, toGuardReadiness(i.readiness), d.reviewer);
    if (risk) tags.push({ label: 'Risky', appearance: 'moved', tooltip: risk, explain: true });
  }
  // Lane-vs-task fit: a tag only, never a column (unknown is not shown on the board).
  const fit = laneFit(ls?.lane, i.readiness);
  if (fit.status === 'mismatch') tags.push({ label: 'Lane fit?', appearance: 'moved', tooltip: fit.reason, explain: true });

  const runs = readRuns(i.runs);
  const reviews = readReviews(i.reviews);
  const dispatch = readDispatch(i.dispatch);
  const outcome = readOutcome(i.outcome);
  // Runs, verdicts or the hand-off marker with no stored copy in the app: shown, never counted.
  const unverified = isUnverified(i.runs) || isUnverified(i.reviews) || isUnverified(i.dispatch);
  if (unverified) tags.push({ label: 'Run data unverified', appearance: 'moved', tooltip: UNVERIFIED_TEXT, explain: true });
  const latest: Run | null = runs.ok ? latestRun(runs.runs, d.decidedAt) : null;
  const review = latest && runs.ok && reviews.ok ? reviewState(latest, runs.runs, reviews.reviews, d.decidedAt) : null;
  if (latest) tags.push({ label: `Run: ${statusLabel(latest.status)}`, appearance: 'default', tooltip: 'As the agent reported it (not verified).' });
  const outside = latest ? runFit(ls?.lane, latest.files, latest.source?.kind === 'delegate-relay') : null;
  if (outside) tags.push({ label: 'Outside lane', appearance: 'moved', tooltip: outside.text, explain: true });
  // Done work is no longer waiting: say plainly that it landed without a sign-off (kept on purpose, c063495).
  if (review?.kind === 'awaiting' && i.done) {
    tags.push({ label: 'Not reviewed', appearance: 'default', tooltip: 'Done without a review sign-off on the latest run.' });
  } else if (review && ['approved', 'changes-requested', 'awaiting'].includes(review.kind)) {
    tags.push({ label: review.label, appearance: review.appearance, tooltip: review.text });
  }

  const card = (column: Column, reason: string): Card => ({
    id: i.id,
    key: i.key,
    summary: i.summary.length > SUMMARY_MAX ? `${i.summary.slice(0, SUMMARY_MAX - 1)}…` : i.summary,
    label: decisionLabel(d, false, laneName ?? undefined),
    column,
    reason,
    tags,
    lane,
  });

  // 1 Humans land the work: Jira Done is the source of truth for Landed.
  if (i.done) {
    const when = doneDate(i.outcome);
    const on = when ? ` on ${day(when)}` : '';
    if (outcome && outcome.decidedAt !== d.decidedAt) return card('landed', `Done${on}, before the current decision (${day(d.decidedAt)}).`);
    // QA L18: a reopen for this decision is part of how the work landed.
    const n = outcome?.reworkCount ?? 0;
    const landed = (why: string) =>
      card('landed', n > 0 ? `${why} Reopened after Done ${n} ${n === 1 ? 'time' : 'times'} before this.` : why);
    if (!latest) return landed(`Done${on}, no run recorded.`);
    if (review?.kind === 'approved') return landed(`Done${on}, approved by review.`);
    if (review?.kind === 'changes-requested') return landed(`Done${on} after changes were requested.`);
    return landed(`Done${on} without review.`);
  }
  // 2 A reopen is newer evidence than any approval.
  if (outcome && outcome.decidedAt === d.decidedAt && outcome.state === 'open' && outcome.reworkCount > 0) {
    return card('rework', `Reopened after Done (${outcome.reworkCount} ${outcome.reworkCount === 1 ? 'time' : 'times'}).`);
  }
  // 3 Fail closed.
  if (unverified) return card('attention', 'Run, review or hand-off data was not recorded through the app. Check the work item.');
  if (!runs.ok || !reviews.ok || !dispatch.ok) return card('attention', 'Run, review or dispatch data is unreadable. Check the work item.');
  // 4
  if (review?.kind === 'changes-requested') return card('rework', `Changes requested${onDay(review.reviewedAt)}.`);
  // 5
  if (ls && !isRoutable(ls.status)) return card('attention', ls.reason ?? 'The lane cannot take this work. Re-decide.');
  // 6
  if (latest && latest.status !== 'completed') {
    return card('attention', `Agent run ${statusLabel(latest.status).toLowerCase()} on ${day(latest.recordedAt)}: a person needs to act.`);
  }
  // 7
  if (latest) {
    if (review?.kind === 'approved') return card('review', `Approved${onDay(review.reviewedAt)}: waiting for a person to land it.`);
    return card('review', `Run completed on ${day(latest.recordedAt)}: awaiting review.`);
  }
  // 8
  const dp = dispatch.dispatch;
  if (dp && dp.decidedAt === d.decidedAt) return card('dispatched', `Handed off on ${day(dp.at)} (${viaText(dp.via)}): waiting for the agent's report.`);
  // 9 Fail closed on dependencies: the brief cannot be acted on while the blocking work is open.
  const blockers = openBlockers(i.readiness);
  if (blockers.length) {
    return {
      ...card('attention', `Blocked by ${blockerText(blockers)}: finish the blocking work before handing off.`),
      blockedBy: blockers,
    };
  }
  // 10
  if (i.inProgress) {
    tags.push({
      label: 'In progress in Jira',
      appearance: 'inprogress',
      tooltip: 'No hand-off recorded. Mark it as dispatched if an agent has it.',
      explain: true,
    });
  }
  const where = laneName ? `for the ${laneName} lane` : 'with no lane (works supervised)';
  return card('ready', `Decided on ${day(d.decidedAt)} ${where}. Hand off with the brief; the AI-Fit score is checked again at hand-off.`);
}

/** Open items the board has past "To hand off" for the current decision: the Work items tab shows them as In delivery. */
export function handedOffIds(open: BoardInput[], lanes: LaneRef[], now: number): Set<string> {
  const ids = new Set<string>();
  for (const i of open) {
    const s = stateOf(i, lanes, now);
    // A blocked card waits in Needs attention but was never handed off.
    if (typeof s !== 'string' && s.column !== 'ready' && s.column !== 'landed' && !s.blockedBy) ids.add(i.id);
  }
  return ids;
}

/** Columns with at least one card; every column when the board is empty. */
export const visibleColumns = (counts: Record<Column, number>): Column[] => {
  const shown = COLUMNS.filter((c) => counts[c] > 0);
  return shown.length ? shown : COLUMNS;
};

export type Cell = { cards: Card[]; more: number };
export type Swimlane = { key: string; name: string; total: number; cells: Record<Column, Cell> };
export type Board = {
  counts: Record<Column, number>;
  lanes: Swimlane[];
  emptyLanes: string[];
  skipped: Record<Skip, number>;
};

/** Swimlanes in settings order, then "No lane" and "Removed lane"; empty admin lanes are listed by name. */
export function buildBoard(inputs: BoardInput[], lanes: LaneRef[], now: number, cap = CELL_CAP): Board {
  const counts = Object.fromEntries(COLUMNS.map((c) => [c, 0])) as Record<Column, number>;
  const skipped: Record<Skip, number> = { human: 0, voting: 0, undecided: 0, old: 0 };
  const cards: Card[] = [];
  for (const i of inputs) {
    const s = stateOf(i, lanes, now);
    if (typeof s === 'string') skipped[s]++;
    else {
      cards.push(s);
      counts[s.column]++;
    }
  }
  const rows = [...lanes.map((l) => ({ key: l.key, name: l.name })), { key: NO_LANE, name: 'No lane' }, { key: REMOVED_LANE, name: 'Removed lane' }];
  const built = rows.map((r) => {
    const mine = cards.filter((c) => c.lane === r.key);
    const cells = Object.fromEntries(
      COLUMNS.map((c) => {
        const list = mine.filter((x) => x.column === c);
        return [c, { cards: list.slice(0, cap), more: Math.max(0, list.length - cap) }];
      }),
    ) as Record<Column, Cell>;
    return { key: r.key, name: r.name, total: mine.length, cells };
  });
  return {
    counts,
    lanes: built.filter((l) => l.total > 0),
    emptyLanes: built.filter((l) => l.total === 0 && l.key !== NO_LANE && l.key !== REMOVED_LANE).map((l) => l.name),
    skipped,
  };
}
