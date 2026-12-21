import type { LaneMode } from '../../aifit/engine/types';
import { finalizeGuard } from './gate';
import { laneGuard, type GuardReadiness, type LaneRef } from './lanes';
import { fail, hasHumanEffort, ok, type ModelTier, type Option, type Outcome, type PokerSettings, type Reviewer } from './types';

const OPTIONS: readonly Option[] = ['human', 'agent', 'hybrid'];
const REVIEWERS: readonly Reviewer[] = ['human', 'agent'];
const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
export const MAX_NOTE = 280;

export type VoteInput = {
  option?: unknown;
  modelTier?: unknown;
  tokenBudget?: unknown;
  iterationLimit?: unknown;
  reviewer?: unknown;
  storyPoints?: unknown;
  lane?: unknown;
};

/**
 * Lanes from the admin settings and the work item's readiness, both read on the server.
 * At finalize `readiness` is the fresh result and `seen` the stored one the voters saw,
 * so the guard runs on fresh data and says when the score changed since the vote.
 */
export type LaneContext = {
  lanes: LaneRef[];
  readiness: GuardReadiness;
  seen?: GuardReadiness;
  /** A vote may leave the lane out (the voter has no view on it); a decision may not. */
  laneOptional?: boolean;
};
const NO_LANES: LaneContext = { lanes: [], readiness: null };

export type DelegationParams = {
  option: Option;
  modelTier: ModelTier | null;
  tokenBudget: number;
  iterationLimit: number;
  reviewer: Reviewer | null;
  storyPoints: number | null;
  lane: string | null;
  laneMode: LaneMode | null;
};

/**
 * TP-FR-10/11 and IA-FR-01: agent and hybrid need tier, budget, iterations and
 * reviewer from the allowed sets; for human they are dropped. The story point estimate
 * is kept for human votes and for agent or hybrid votes a person reviews.
 * Lanes: agent and hybrid need an existing lane when the admin defined any, and the
 * risk guard must pass (an autonomous lane on a risk-capped item needs a human reviewer).
 */
export function validateParams(input: VoteInput, s: PokerSettings, ctx: LaneContext = NO_LANES): Outcome<DelegationParams> {
  const option = input.option;
  if (typeof option !== 'string' || !OPTIONS.includes(option as Option)) {
    return fail('VALIDATION', 'Choose Human, Agent or Hybrid.', 'option');
  }
  const sp = input.storyPoints;
  if (sp !== undefined && sp !== null && (typeof sp !== 'number' || !s.storyPointDeck.includes(sp))) {
    return fail('VALIDATION', 'Pick an estimate from the deck.', 'storyPoints');
  }
  const storyPoints = (sp as number | null | undefined) ?? null;
  if (option === 'human') {
    return ok({
      option: 'human',
      modelTier: null,
      tokenBudget: 0,
      iterationLimit: 0,
      reviewer: null,
      storyPoints,
      lane: null,
      laneMode: null,
    });
  }
  if (typeof input.modelTier !== 'string' || !s.modelTiers.includes(input.modelTier as ModelTier)) {
    return fail('VALIDATION', 'Choose a model tier.', 'modelTier');
  }
  if (typeof input.tokenBudget !== 'number' || !s.tokenBudgets.includes(input.tokenBudget)) {
    return fail('VALIDATION', 'Choose a token budget from the list.', 'tokenBudget');
  }
  if (typeof input.iterationLimit !== 'number' || !s.iterationLimits.includes(input.iterationLimit)) {
    return fail('VALIDATION', 'Choose an iteration limit from the list.', 'iterationLimit');
  }
  if (typeof input.reviewer !== 'string' || !REVIEWERS.includes(input.reviewer as Reviewer)) {
    return fail('VALIDATION', 'Choose who reviews the result.', 'reviewer');
  }
  let lane: LaneRef | null = null;
  if (input.lane !== undefined && input.lane !== null && input.lane !== '') {
    lane = ctx.lanes.find((l) => l.key === input.lane) ?? null;
    if (!lane) return fail('VALIDATION', 'This lane no longer exists. Pick another.', 'lane');
  } else if (ctx.lanes.length > 0 && !ctx.laneOptional) {
    return fail('VALIDATION', 'Choose a lane.', 'lane');
  }
  const who = { option: option as Option, lane, reviewer: input.reviewer as Reviewer };
  const guard = ctx.seen === undefined ? laneGuard({ ...who, readiness: ctx.readiness }) : finalizeGuard({ ...who, stored: ctx.seen, fresh: ctx.readiness });
  if (!guard.ok) return fail('VALIDATION', guard.reason, 'reviewer');
  return ok({
    option: option as Option,
    modelTier: input.modelTier as ModelTier,
    tokenBudget: input.tokenBudget,
    iterationLimit: input.iterationLimit,
    reviewer: input.reviewer as Reviewer,
    // Only a person reviewing makes human effort to estimate; an AI review drops it.
    storyPoints: input.reviewer === 'human' ? storyPoints : null,
    lane: lane?.key ?? null,
    laneMode: lane?.mode ?? null,
  });
}

/** Replace control characters (notes are single-line) and enforce the 280-character limit. */
export function validateNote(note: unknown): Outcome<string> {
  if (note === undefined || note === null) return ok('');
  if (typeof note !== 'string') return fail('VALIDATION', 'The note must be text.', 'note');
  // eslint-disable-next-line no-control-regex
  const clean = note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (clean.length > MAX_NOTE) return fail('VALIDATION', `Keep the note under ${MAX_NOTE + 1} characters.`, 'note');
  return ok(clean);
}

export function validateParticipants(ids: unknown, s: PokerSettings): Outcome<string[]> {
  if (ids === undefined) return ok([]);
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !ACCOUNT_ID.test(id))) {
    return fail('VALIDATION', 'Pick people from the list.', 'participantIds');
  }
  const unique = [...new Set(ids as string[])];
  if (unique.length > s.maxParticipants) {
    return fail('VALIDATION', `Add at most ${s.maxParticipants} people.`, 'participantIds');
  }
  return ok(unique);
}

export function validateSprintBudget(plannedTokens: unknown): Outcome<number> {
  if (typeof plannedTokens !== 'number' || !Number.isInteger(plannedTokens) || plannedTokens < 0 || plannedTokens > 100_000_000) {
    return fail('VALIDATION', 'Use a whole number from 0 to 100,000,000.', 'plannedTokens');
  }
  return ok(plannedTokens);
}
