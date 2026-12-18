// Track record per lane, from recorded delivery outcomes (ROADMAP "Evidence-based routing").
// Pure, no Forge imports.
import { BAND_LABEL } from '../aifit/copy';
import type { Band, LaneMode } from '../aifit/engine/types';
import type { DecisionProperty } from '../poker/domain/property';
import { laneGuard, type GuardReadiness, type LaneRef } from '../poker/domain/lanes';
import { isReworked, type Outcome } from './domain';

/** Deliveries a lane needs before it is compared with others. Below that we say so and rank nothing. */
export const MIN_SAMPLE = 5;

/** An outcome with the decision property found on the same work item (for the lane fallback). */
export type OutcomeEntry = { outcome: Outcome; decision: DecisionProperty | null; reviewRework?: boolean };

export type Tally = { delivered: number; reworked: number };

/**
 * The lane an outcome belongs to. Outcomes written since lanes carry it. Older ones
 * take it from the decision only when it is the same decision (same decidedAt);
 * otherwise they count as "no lane" and are never attributed to a guessed lane.
 */
export function laneOf(e: OutcomeEntry): { lane: string | null; mode: LaneMode | null } {
  const o = e.outcome;
  if (o.lane !== undefined) return { lane: o.lane ?? null, mode: o.laneMode ?? null };
  const d = e.decision;
  if (d && d.decidedAt === o.decidedAt && d.option !== 'human') return { lane: d.lane ?? null, mode: d.laneMode ?? null };
  return { lane: null, mode: null };
}

/** Delivered agent and hybrid work: lanes do not apply to human decisions. */
const delivered = (entries: OutcomeEntry[]) => entries.filter((e) => e.outcome.doneCount > 0 && e.outcome.option !== 'human');

const tally = (list: OutcomeEntry[]): Tally => ({
  delivered: list.length,
  reworked: list.filter(isReworked).length,
});

/**
 * One row of the board's "By lane" table. `current` counts outcomes made in the lane's
 * current mode; outcomes recorded with another mode go to `earlierMode` and are never
 * ranked (an autonomous lane must not inherit its supervised history). Outcomes with a
 * lane but no recorded mode count with their lane's current mode.
 */
export type LaneRecord = {
  /** null: work decided without a lane (before lanes existed). */
  key: string | null;
  name: string | null;
  removed: boolean;
  current: Tally;
  earlierMode: Tally;
};

export function laneRecords(entries: OutcomeEntry[], lanes: LaneRef[], band?: Band | null): LaneRecord[] {
  const list = delivered(entries).filter((e) => band == null || e.outcome.aiFitBand === band);
  const tagged = list.map((e) => ({ e, ...laneOf(e) }));
  const rows: LaneRecord[] = lanes.map((l) => {
    const mine = tagged.filter((t) => t.lane === l.key);
    const same = mine.filter((t) => t.mode === null || t.mode === l.mode).map((t) => t.e);
    const other = mine.filter((t) => t.mode !== null && t.mode !== l.mode).map((t) => t.e);
    return { key: l.key, name: l.name, removed: false, current: tally(same), earlierMode: tally(other) };
  });
  const known = new Set(lanes.map((l) => l.key));
  const removedKeys = [...new Set(tagged.map((t) => t.lane).filter((k): k is string => k !== null && !known.has(k)))].sort();
  for (const key of removedKeys) {
    const mine = tagged.filter((t) => t.lane === key).map((t) => t.e);
    rows.push({ key, name: null, removed: true, current: tally(mine), earlierMode: tally([]) });
  }
  const none = tagged.filter((t) => t.lane === null).map((t) => t.e);
  if (none.length) rows.push({ key: null, name: null, removed: false, current: tally(none), earlierMode: tally([]) });
  return rows;
}

export const reworkPct = (t: Tally) => (t.delivered === 0 ? 0 : Math.round((t.reworked / t.delivered) * 100));
export const firstTimeRight = (t: Tally) => (t.delivered === 0 ? 0 : 100 - reworkPct(t));

/** The short track record shown next to a lane in the picker. */
export function trackRecordText(r: LaneRecord | undefined): string {
  const t = r?.current ?? { delivered: 0, reworked: 0 };
  const earlier = r && r.earlierMode.delivered ? ` (+${r.earlierMode.delivered} before its mode changed)` : '';
  if (t.delivered === 0) return `No deliveries yet${earlier}`;
  if (t.delivered < MIN_SAMPLE) return `${t.delivered} delivered: too few to compare${earlier}`;
  return `${t.delivered} delivered, ${reworkPct(t)}% rework${earlier}`;
}

export type Evidence = {
  /** Lane key the evidence points to, or null when there is not enough to compare. */
  suggested: string | null;
  text: string;
  /** Track record per existing lane key, for the lane picker. */
  perLane: Record<string, string>;
};

const TRUNCATED = ' Based on the latest 100 delivered items.';

/**
 * A hint from recorded outcomes: never a decision. Only lanes that exist and pass the
 * lane guard in the worst case (AI review) are eligible, so an autonomous lane the
 * guard would block on this item is never suggested. Lanes are ranked only when at
 * least two eligible lanes each have MIN_SAMPLE deliveries in their current mode:
 * first at this item's AI-Fit band, else across all bands.
 */
export function laneEvidence(p: {
  entries: OutcomeEntry[];
  lanes: LaneRef[];
  band: Band | null;
  readiness: GuardReadiness;
  truncated: boolean;
  minSample?: number;
}): Evidence {
  const min = p.minSample ?? MIN_SAMPLE;
  const all = laneRecords(p.entries, p.lanes);
  const perLane = Object.fromEntries(p.lanes.map((l) => [l.key, trackRecordText(all.find((r) => r.key === l.key))]));
  const eligible = p.lanes.filter((l) => laneGuard({ option: 'agent', lane: l, reviewer: 'agent', readiness: p.readiness }).ok);
  const excluded = p.lanes.length > eligible.length;
  const tail = `${excluded ? ' Autonomous lanes are left out: this work item is risky or unscored.' : ''}${p.truncated ? TRUNCATED : ''}`;

  const rank = (records: LaneRecord[]) =>
    eligible
      .map((l, i) => ({ l, i, t: records.find((r) => r.key === l.key)?.current ?? { delivered: 0, reworked: 0 } }))
      .filter((x) => x.t.delivered >= min)
      .sort((a, b) => firstTimeRight(b.t) - firstTimeRight(a.t) || b.t.delivered - a.t.delivered || a.i - b.i);

  const atBand = p.band ? rank(laneRecords(p.entries, p.lanes, p.band)) : [];
  const ranked = atBand.length >= 2 ? atBand : rank(all);
  if (ranked.length < 2) {
    return { suggested: null, text: `Evidence: not enough delivered work to compare lanes yet (needs ${min} per lane).${tail}`, perLane };
  }
  const basis = ranked === atBand && p.band ? `among ${BAND_LABEL[p.band]} work items` : 'across all AI-Fit bands';
  const [top, ...rest] = ranked;
  const others = rest
    .slice(0, 2)
    .map((x) => `${x.l.name}: ${x.t.delivered}, ${firstTimeRight(x.t)}%`)
    .join('; ');
  return {
    suggested: top!.l.key,
    text: `Evidence: ${top!.l.name} lane, ${top!.t.delivered} delivered ${basis}, ${firstTimeRight(top!.t)}% first-time right (${others}).${tail}`,
    perLane,
  };
}
