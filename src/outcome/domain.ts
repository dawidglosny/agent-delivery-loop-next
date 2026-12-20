// Delivery outcome of a delegated work item: closes the loop from the Task Poker
// decision to what actually happened. Pure, no Forge imports.
import { indexDate } from '../shared/index-date';
import { countedScore } from '../aifit/score-index';
import type { Band, LaneMode, StoredResult } from '../aifit/engine/types';
import type { DecisionProperty } from '../poker/domain/property';
import type { ModelTier, Option, Reviewer } from '../poker/domain/types';

export const OUTCOME_PROPERTY_KEY = 'next.adl.outcome';

/** Public contract `next.adl.outcome`, written by the app on status changes. */
export type Outcome = {
  schemaVersion: 1;
  /** Decision this outcome belongs to; a new decision starts a new outcome. */
  decidedAt: string;
  option: Option;
  modelTier: ModelTier | null;
  reviewer: Reviewer | null;
  /**
   * The decision's lane and its mode when tracking started (added later, optional):
   * outcomes saved before lanes have neither and read as "no lane" unless the same
   * decision still carries one (see laneOf).
   */
  lane?: string | null;
  laneMode?: LaneMode | null;
  /** AI-Fit when tracking started, so stats compare the score with the result. */
  aiFitScore: number | null;
  aiFitBand: Band | null;
  state: 'open' | 'done';
  trackedAt: string;
  firstDoneAt: string | null;
  lastDoneAt: string | null;
  /** Times the item reached a Done status. */
  doneCount: number;
  /** Times it left Done again (reopened = rework). */
  reworkCount: number;
};

export type OutcomeInput = {
  decision: DecisionProperty | null;
  readiness: StoredResult | null;
  done: boolean;
  now: string;
};

/** Outcome of `d` before any status change: kept from `prev` when it tracks the same decision. */
function startOf(prev: Outcome | null, d: DecisionProperty, readiness: StoredResult | null, now: string): Outcome {
  return prev && prev.decidedAt === d.decidedAt
    ? prev
    : {
          schemaVersion: 1,
          decidedAt: d.decidedAt,
          option: d.option,
          modelTier: d.modelTier,
          reviewer: d.reviewer,
          lane: d.option === 'human' ? null : (d.lane ?? null),
          laneMode: d.option === 'human' ? null : (d.laneMode ?? null),
          // An empty work item's points are not a score (QA M3).
          aiFitScore: countedScore(readiness),
          aiFitBand: readiness && !readiness.isEmpty ? readiness.band : null,
          state: 'open',
          trackedAt: now,
          firstDoneAt: null,
          lastDoneAt: null,
          doneCount: 0,
          reworkCount: 0,
        };
}

/**
 * Next outcome after a status change, or null when there is nothing to track
 * (no final decision). Returns `prev` unchanged when the state did not move.
 */
export function nextOutcome(prev: Outcome | null, input: OutcomeInput): Outcome | null {
  const d = input.decision;
  if (!d || d.status !== 'decided') return null;
  const base = startOf(prev, d, input.readiness, input.now);

  if (input.done && base.state === 'open') {
    return {
      ...base,
      state: 'done',
      doneCount: base.doneCount + 1,
      // Indexed as a JQL date (nextAdlFirstDoneAt): to the second.
      firstDoneAt: base.firstDoneAt ?? indexDate(input.now),
      lastDoneAt: indexDate(input.now),
    };
  }
  if (!input.done && base.state === 'done') {
    return { ...base, state: 'open', reworkCount: base.reworkCount + 1 };
  }
  return base;
}

/** One status change from the work item's history: when (ISO), and whether it reached a Done status. */
export type StatusChange = { at: string; toDone: boolean };

/**
 * The outcome rebuilt from the work item's status history since the decision. The same history
 * always gives the same outcome, so jobs that run twice, in parallel or out of order agree, and
 * a quick Done → In Progress is counted even when both jobs read the later status.
 * Tracking fields (AI-Fit at start, trackedAt, lane) are kept from `prev` for the same decision.
 */
export function outcomeFromHistory(
  prev: Outcome | null,
  input: { decision: DecisionProperty | null; readiness: StoredResult | null; changes: StatusChange[]; now: string },
): Outcome | null {
  const d = input.decision;
  if (!d || d.status !== 'decided') return null;
  const kept = startOf(prev, d, input.readiness, input.now);
  let o: Outcome = { ...kept, state: 'open', firstDoneAt: null, lastDoneAt: null, doneCount: 0, reworkCount: 0 };
  // Compared as instants: decidedAt is stored to the second, changes carry milliseconds.
  const from = Date.parse(d.decidedAt);
  const since = [...input.changes].filter((c) => Date.parse(c.at) >= from).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const c of since) o = nextOutcome(o, { decision: d, readiness: input.readiness, done: c.toDone, now: c.at })!;
  return o;
}

/**
 * An outcome with its review rework, derived at read time from `next.adl.reviews` (never stored
 * in the outcome). Rework counts once per item: reopened OR changes requested, never both.
 */
export type Delivered = { outcome: Outcome; reviewRework?: boolean };

export const isReworked = (e: Delivered) => e.outcome.reworkCount > 0 || e.reviewRework === true;

export type OptionStats = { option: Option; delivered: number; reworked: number };
export type BandStats = { band: Band; delivered: number; reworked: number };
export type DeliveryStats = {
  delivered: number;
  reworked: number;
  byOption: OptionStats[];
  /** Agent and hybrid deliveries only, by AI-Fit band when tracking started. */
  byBand: BandStats[];
  /** Where the rework came from (an item can be in both; `reworked` counts it once). */
  reworkSources: { review: number; reopened: number };
};

const OPTIONS: Option[] = ['agent', 'hybrid', 'human'];
const BANDS: Band[] = ['agent', 'hybrid', 'human'];

/** Aggregate delivered outcomes. Rework = reopened after Done, or changes requested in review. */
export function deliveryStats(items: (Outcome | Delivered)[]): DeliveryStats {
  const entries: Delivered[] = items.map((x) => ('outcome' in x ? x : { outcome: x }));
  const delivered = entries.filter((e) => e.outcome.doneCount > 0);
  const reworked = (list: Delivered[]) => list.filter(isReworked).length;
  const delegated = delivered.filter((e) => e.outcome.option !== 'human');
  return {
    delivered: delivered.length,
    reworked: reworked(delivered),
    byOption: OPTIONS.map((option) => {
      const list = delivered.filter((e) => e.outcome.option === option);
      return { option, delivered: list.length, reworked: reworked(list) };
    }).filter((s) => s.delivered > 0),
    byBand: BANDS.map((band) => {
      const list = delegated.filter((e) => e.outcome.aiFitBand === band);
      return { band, delivered: list.length, reworked: reworked(list) };
    }).filter((s) => s.delivered > 0),
    reworkSources: {
      review: delivered.filter((e) => e.reviewRework === true).length,
      reopened: delivered.filter((e) => e.outcome.reworkCount > 0).length,
    },
  };
}

/** "(1 by review, 1 reopened)", or '' without rework. */
export function reworkSourceText(s: { review: number; reopened: number }): string {
  const parts = [s.review ? `${s.review} by review` : '', s.reopened ? `${s.reopened} reopened` : ''].filter(Boolean);
  return parts.length ? `(${parts.join(', ')})` : '';
}

/** One wording for every outcome line on the board: "8 delivered · 1 reworked (13%)". */
export const outcomeLine = (s: { delivered: number; reworked: number }) =>
  `${s.delivered} delivered · ${s.reworked} reworked (${s.delivered === 0 ? 0 : Math.round((s.reworked / s.delivered) * 100)}%)`;

/** Share delivered without rework, 0–100. */
export const firstTimeRightPct = (s: { delivered: number; reworked: number }) =>
  s.delivered === 0 ? 0 : Math.round(((s.delivered - s.reworked) / s.delivered) * 100);
