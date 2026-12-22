// The Work items tab before hand-off: what to fix, what to do next, and in which order. Pure: no Forge imports.
import { gapCopy } from '../aifit/copy';
import type { StoredResult } from '../aifit/engine/types';
import { openBlockers } from '../board/domain';
import type { DecisionProperty } from '../poker/domain/property';
import { isRoutable, type LaneStatus } from '../poker/domain/lanes';
import type { Group } from '../rovo/format';

/** Closest to a decision first; work past the decision (kept human, handed off) last. */
export const GROUP_ORDER: Record<Group, number> = { ready: 0, quickWin: 1, needsWork: 2, unscored: 3, keepHuman: 4, inDelivery: 5 };

/** Lists every gap with its fix; the board shows the one worth the most points and how many more there are. */
export function topGap(r: StoredResult | null): { title: string; more: number } | null {
  if (!r || r.isEmpty || !r.gaps.length) return null;
  const top = r.gaps.reduce((a, g) => (g.missing > a.missing ? g : a));
  return { title: gapCopy(top).title, more: r.gaps.length - 1 };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const keys = (k: string[]) => (k.length > 1 ? `${k.slice(0, -1).join(', ')} and ${k[k.length - 1]}` : k[0]);

/**
 * The one thing a person does next on an open work item, following the same branches as groupOf:
 * the team's decision wins over the score, and a blocker or a lane that can't take the work comes first.
 */
export function nextStep(p: {
  readiness: StoredResult | null;
  decision: DecisionProperty | null;
  laneState: { status: LaneStatus } | null;
  handedOff: boolean;
}): string {
  const r = p.readiness;
  const d = p.decision;
  const blockers = openBlockers(r);
  if (d?.status === 'voting') return 'Finish the vote in Task Poker';
  if (d?.status === 'decided') {
    if (d.option === 'human') return 'Plan it for a person';
    if (p.laneState && !isRoutable(p.laneState.status)) return 'Re-decide in Task Poker';
    if (p.handedOff) return 'Follow it on Agent work';
    if (blockers.length) return `Finish ${keys(blockers)} first`;
    return 'Hand off with the brief';
  }
  if (!r) return 'Score it';
  if (r.isEmpty) return 'Add a description and acceptance criteria';
  if (blockers.length) return `Finish ${keys(blockers)} first`;
  // A risk cap keeps a person in the loop: the team decides how, not the score.
  if (r.bandCapped) return 'Decide in Task Poker (human review)';
  if (r.band === 'agent') return 'Decide in Task Poker';
  return r.gaps.length ? `Fix ${plural(r.gaps.length, 'gap', 'gaps')}` : 'Decide in Task Poker';
}

type Sortable = { key: string; group: Group; score: number | null; projectedScore: number | null };
const desc = (a: number | null, b: number | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : b - a);

/** By group (GROUP_ORDER), then the highest projected score, then the highest score (no score last), then by key. */
export function sortRows<T extends Sortable>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      GROUP_ORDER[a.group] - GROUP_ORDER[b.group] ||
      desc(a.projectedScore, b.projectedScore) ||
      desc(a.score, b.score) ||
      a.key.localeCompare(b.key, 'en', { numeric: true }),
  );
}

/**
 * Whether an open work item belongs on the Work items tab: AI-Fit scores its type, or the team decided on it
 * anyway (a decision is never hidden). A type AI-Fit skips would otherwise sit in "Not scored" for good.
 */
export const isListed = (scoredType: boolean, decision: DecisionProperty | null): boolean => scoredType || decision !== null;

/**
 * Whether the board opens with its introduction. Open until the person hides it, and always open on a
 * board with nothing on it yet, where it is the only thing that says what to do.
 */
/** The board counts demo work items up to this many (there are ten). */
export const DEMO_COUNT_LIMIT = 20;

export function showIntro(hidden: boolean, rowCount: number): boolean {
  return !hidden || rowCount === 0;
}

/**
 * Whether the introduction's steps start expanded. On the first visit, and on an empty board, they are the
 * point of the introduction; after that they start collapsed so the board itself is in view.
 */
export function stepsOpen(seen: boolean, rowCount: number): boolean {
  return !seen || rowCount === 0;
}

/** The board introduction's per-person state, as stored. v1 had only `hidden`. */
export type IntroState = { hidden?: boolean; seen?: boolean };

/** Reads any stored shape: a missing or malformed value reads as not hidden and not seen. */
export function readIntroState(raw: unknown): { hidden: boolean; seen: boolean } {
  const s = raw && typeof raw === 'object' ? (raw as IntroState) : {};
  return { hidden: s.hidden === true, seen: s.seen === true };
}
