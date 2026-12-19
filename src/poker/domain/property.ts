import type { LaneMode } from '../../aifit/engine/types';
import { hasHumanEffort, type Decision, type ModelTier, type Option, type Reviewer } from './types';

/** Public contract `next.taskpoker.decision` (Task Poker §8.4 + reviewer, IA-FR-04). */
export type DecisionProperty = {
  schemaVersion: 1;
  status: 'decided' | 'voting';
  option: Option;
  modelTier: ModelTier | null;
  tokenBudget: number;
  iterationLimit: number;
  reviewer: Reviewer | null;
  /**
   * Team estimate of the human effort: building it (human), or reviewing (agent) and
   * finishing (hybrid) when a person reviews. Absent in older properties; older agent
   * and hybrid properties always carry null.
   */
  storyPoints?: number | null;
  /** Lane key, searchable as nextTpLane (absent in older properties; null for human or without lanes). */
  lane?: string | null;
  /** The lane's mode when decided (absent in older properties), see laneStatus. */
  laneMode?: LaneMode | null;
  consensusPct: number;
  voteCount: number;
  round: number;
  decidedBy: string;
  decidedAt: string;
  note: string;
};

export const DECISION_PROPERTY_KEY = 'next.taskpoker.decision';

export function toProperty(d: Decision, status: 'decided' | 'voting' = 'decided'): DecisionProperty {
  const human = d.option === 'human';
  return {
    schemaVersion: 1,
    status,
    option: d.option,
    modelTier: human ? null : d.modelTier,
    tokenBudget: human ? 0 : d.tokenBudget,
    iterationLimit: human ? 0 : d.iterationLimit,
    reviewer: human ? null : d.reviewer,
    storyPoints: hasHumanEffort(d) ? (d.storyPoints ?? null) : null,
    lane: human ? null : (d.lane ?? null),
    laneMode: human ? null : (d.laneMode ?? null),
    consensusPct: d.consensusPct,
    voteCount: d.voteCount,
    round: d.round,
    decidedBy: d.decidedBy,
    decidedAt: d.decidedAt,
    note: d.note,
  };
}

const TIER_SHORT: Record<ModelTier, string> = { small: 'S', medium: 'M', large: 'L' };
const OPTION_LABEL: Record<Option, string> = { human: 'Human', agent: 'Agent', hybrid: 'Hybrid' };

/** "Agent · tests · M · AI review", "Hybrid · L · Human review (3 SP)" or "Human · 5 SP" (TP-FR-41, IA-FR-05). */
export function decisionLabel(
  d: Pick<DecisionProperty, 'option' | 'modelTier' | 'reviewer'> & { storyPoints?: number | null; lane?: string | null },
  withReviewer = true,
  /** The lane's display name when the caller has the lanes; the key otherwise. */
  laneName?: string,
): string {
  if (d.option === 'human' || !d.modelTier) {
    return typeof d.storyPoints === 'number' ? `${OPTION_LABEL[d.option]} · ${d.storyPoints} SP` : OPTION_LABEL[d.option];
  }
  const lane = d.lane ? (laneName ?? d.lane) : null;
  const base = `${OPTION_LABEL[d.option]}${lane ? ` · ${lane}` : ''} · ${TIER_SHORT[d.modelTier]}`;
  if (!withReviewer || !d.reviewer) return base;
  const points = d.reviewer === 'human' && typeof d.storyPoints === 'number' ? ` (${d.storyPoints} SP)` : '';
  return `${base} · ${d.reviewer === 'agent' ? 'AI review' : 'Human review'}${points}`;
}

export type StatusLozenge = {
  label: string;
  appearance: 'default' | 'inprogress' | 'moved' | 'success';
};

/** Collapsed panel status (TP-FR-41). */
export function statusLozenge(
  state: 'NONE' | 'VOTING' | 'REVEALED' | 'DECIDED',
  counts?: { voted: number; total: number },
  decision?: Pick<DecisionProperty, 'option' | 'modelTier' | 'reviewer' | 'lane'> | null,
): StatusLozenge {
  switch (state) {
    case 'VOTING':
      return { label: `Voting ${counts?.voted ?? 0}/${counts?.total ?? 0}`, appearance: 'inprogress' };
    case 'REVEALED':
      return { label: 'Revealed', appearance: 'moved' };
    case 'DECIDED':
      return decision ? { label: decisionLabel(decision, false), appearance: 'success' } : { label: 'Decided', appearance: 'success' };
    default:
      return { label: 'Not started', appearance: 'default' };
  }
}
