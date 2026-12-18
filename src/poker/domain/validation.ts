import { fail, ok, type ModelTier, type Option, type Outcome, type PokerSettings, type Reviewer } from './types';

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
};

export type DelegationParams = {
  option: Option;
  modelTier: ModelTier | null;
  tokenBudget: number;
  iterationLimit: number;
  reviewer: Reviewer | null;
  storyPoints: number | null;
};

/**
 * TP-FR-10/11 and IA-FR-01: agent and hybrid need tier, budget, iterations and
 * reviewer from the allowed sets; for human they are dropped.
 */
export function validateParams(input: VoteInput, s: PokerSettings): Outcome<DelegationParams> {
  const option = input.option;
  if (typeof option !== 'string' || !OPTIONS.includes(option as Option)) {
    return fail('VALIDATION', 'Choose Human, Agent or Hybrid.', 'option');
  }
  if (option === 'human') {
    const sp = input.storyPoints;
    if (sp !== undefined && sp !== null && (typeof sp !== 'number' || !s.storyPointDeck.includes(sp))) {
      return fail('VALIDATION', 'Pick an estimate from the deck.', 'storyPoints');
    }
    return ok({ option: 'human', modelTier: null, tokenBudget: 0, iterationLimit: 0, reviewer: null, storyPoints: (sp as number | null | undefined) ?? null });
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
  return ok({
    option: option as Option,
    modelTier: input.modelTier as ModelTier,
    tokenBudget: input.tokenBudget,
    iterationLimit: input.iterationLimit,
    reviewer: input.reviewer as Reviewer,
    storyPoints: null,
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
