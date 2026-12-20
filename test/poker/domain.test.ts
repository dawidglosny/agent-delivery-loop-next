import { describe, expect, it } from 'vitest';
import { aggregate, median, snapUp } from '../../src/poker/domain/aggregate';
import { decisionLabel, statusLozenge, toProperty } from '../../src/poker/domain/property';
import {
  applyTimer,
  authorize,
  buildDecision,
  checkVote,
  currentVotes,
  markDecided,
  newSession,
  nextRound,
  reopen,
  restoreDecided,
  resolveRole,
  reveal,
  NO_EDITORS_MESSAGE,
  startTimer,
  withParticipant,
  type Action,
} from '../../src/poker/domain/session';
import { DEFAULT_POKER_SETTINGS as S, type ModelTier, type Reviewer, type Role, type Vote } from '../../src/poker/domain/types';
import { validateNote, validateParams, validateParticipants, validateSprintBudget } from '../../src/poker/domain/validation';
import { suggestionFromReadiness } from '../../src/shared/suggestion';

let n = 0;
const agent = (tier: ModelTier, budget: number, iters: number, reviewer: Reviewer = 'human'): Vote => ({
  voterId: `u${n++}`,
  option: 'agent',
  modelTier: tier,
  tokenBudget: budget,
  iterationLimit: iters,
  reviewer,
});
const hybrid = (tier: ModelTier, budget: number, iters: number, reviewer: Reviewer = 'human'): Vote => ({
  ...agent(tier, budget, iters, reviewer),
  option: 'hybrid',
});
const human = (): Vote => ({ voterId: `u${n++}`, option: 'human', modelTier: null, tokenBudget: 0, iterationLimit: 0, reviewer: null });

describe('aggregation fixtures (Task Poker §8.7 + reviewer)', () => {
  it('A: 3 agent / 1 human → agent, 75% majority, M · 200k · 5, reviewer human', () => {
    const r = aggregate(
      [agent('medium', 200_000, 5, 'human'), agent('medium', 100_000, 3, 'human'), agent('large', 500_000, 5, 'agent'), human()],
      S,
    );
    expect(r.distribution).toEqual({ human: 1, agent: 3, hybrid: 0 });
    expect(r.winner).toBe('agent');
    expect(r.consensusPct).toBe(75);
    expect(r.consensusLabel).toBe('majority');
    expect(r.suggested).toEqual({ option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human', storyPoints: null, lane: null });
  });

  it('B: agent vs hybrid tie → no winner, split; tier tie goes up; medians snap up', () => {
    const r = aggregate([agent('small', 50_000, 1), hybrid('medium', 200_000, 5)], S);
    expect(r.winner).toBeNull();
    expect(r.consensusPct).toBe(0);
    expect(r.consensusLabel).toBe('split');
    expect(r.suggested).toMatchObject({ option: null, modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 3 });
  });

  it('C: all human → 100% strong, no parameters', () => {
    const r = aggregate([human(), human(), human()], S);
    expect(r.winner).toBe('human');
    expect(r.consensusLabel).toBe('strong');
    expect(r.suggested).toEqual({ option: 'human', modelTier: null, tokenBudget: 0, iterationLimit: 0, reviewer: null, storyPoints: null, lane: null });
  });

  it('D: a single agent vote', () => {
    const r = aggregate([agent('large', 1_000_000, 10, 'agent')], S);
    expect(r.consensusPct).toBe(100);
    expect(r.suggested).toEqual({ option: 'agent', modelTier: 'large', tokenBudget: 1_000_000, iterationLimit: 10, reviewer: 'agent', storyPoints: null, lane: null });
  });

  it('E: tier L wins 2×, median 150k → 200k, median 4 → 5', () => {
    const r = aggregate(
      [agent('small', 50_000, 1), agent('medium', 100_000, 3), agent('large', 200_000, 5), hybrid('large', 500_000, 10)],
      S,
    );
    expect(r.winner).toBe('agent');
    expect(r.consensusPct).toBe(75);
    expect(r.suggested).toMatchObject({ modelTier: 'large', tokenBudget: 200_000, iterationLimit: 5 });
  });

  it('F: reviewer tie goes to human (IA-FR-02)', () => {
    const r = aggregate([agent('medium', 200_000, 5, 'human'), agent('medium', 200_000, 5, 'agent')], S);
    expect(r.suggested.reviewer).toBe('human');
    const r2 = aggregate([agent('medium', 200_000, 5, 'agent'), agent('medium', 200_000, 5, 'agent'), agent('medium', 200_000, 5, 'human')], S);
    expect(r2.suggested.reviewer).toBe('agent');
  });

  it('empty input', () => {
    const r = aggregate([], S);
    expect(r).toMatchObject({ totalVotes: 0, winner: null, consensusPct: 0, consensusLabel: 'split' });
  });

  it('a winner below 50% is split, not majority', () => {
    const r = aggregate(
      [
        agent('small', 50_000, 1),
        agent('small', 50_000, 1),
        agent('small', 50_000, 1),
        human(),
        human(),
        hybrid('small', 50_000, 1),
        hybrid('small', 50_000, 1),
      ],
      S,
    );
    expect(r.winner).toBe('agent');
    expect(r.consensusPct).toBe(43);
    expect(r.consensusLabel).toBe('split');
  });

  it('median and snapUp', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBe(0);
    expect(snapUp(125_000, S.tokenBudgets)).toBe(200_000);
    expect(snapUp(5_000_000, S.tokenBudgets)).toBe(1_000_000);
    expect(snapUp(3, S.iterationLimits)).toBe(3);
  });
});

describe('roles and authorization (§3.1)', () => {
  it('resolves roles', () => {
    expect(resolveRole({ accountId: 'a', facilitatorId: 'a', canEdit: true, canAdmin: false })).toBe('facilitator');
    expect(resolveRole({ accountId: 'b', facilitatorId: 'a', canEdit: true, canAdmin: false })).toBe('participant');
    expect(resolveRole({ accountId: 'b', facilitatorId: 'a', canEdit: false, canAdmin: false })).toBe('viewer');
    expect(resolveRole({ accountId: 'c', facilitatorId: 'a', canEdit: true, canAdmin: true })).toBe('admin');
    expect(resolveRole({ accountId: 'a', facilitatorId: null, canEdit: true, canAdmin: false })).toBe('participant');
  });

  const table: [Action, Role, 'VOTING' | 'REVEALED' | 'DECIDED' | null, string | true][] = [
    ['start', 'participant', null, true],
    ['start', 'viewer', null, 'FORBIDDEN'],
    ['vote', 'viewer', 'VOTING', 'FORBIDDEN'], // AC-09
    ['vote', 'participant', 'VOTING', true],
    ['vote', 'participant', 'REVEALED', 'INVALID_STATE'],
    ['vote', 'participant', null, 'NOT_FOUND'],
    ['reveal', 'participant', 'VOTING', 'FORBIDDEN'], // AC-10
    ['reveal', 'admin', 'VOTING', true], // AC-10
    ['reveal', 'facilitator', 'REVEALED', true],
    ['reveal', 'facilitator', 'DECIDED', 'INVALID_STATE'],
    ['resetRound', 'facilitator', 'VOTING', true],
    ['resetRound', 'facilitator', 'REVEALED', 'INVALID_STATE'],
    ['revote', 'facilitator', 'REVEALED', true],
    ['revote', 'facilitator', 'VOTING', 'INVALID_STATE'],
    ['startTimer', 'facilitator', 'VOTING', true],
    ['finalize', 'facilitator', 'REVEALED', true],
    ['finalize', 'facilitator', 'VOTING', 'INVALID_STATE'],
    ['finalize', 'participant', 'REVEALED', 'FORBIDDEN'],
    ['reopen', 'admin', 'DECIDED', true],
    ['reopen', 'facilitator', 'VOTING', 'INVALID_STATE'],
    ['cancel', 'facilitator', 'DECIDED', true],
    ['cancel', 'participant', 'VOTING', 'FORBIDDEN'],
    ['cancel', 'admin', null, 'NOT_FOUND'],
  ];
  it.each(table)('%s by %s in %s → %s', (action, role, state, expected) => {
    const r = authorize(action, role, state);
    if (expected === true) expect(r.ok).toBe(true);
    else expect(r.ok ? 'ok' : r.error.code).toBe(expected);
  });
});

describe('session lifecycle', () => {
  const now = '2026-12-17T10:00:00.000Z';
  const later = (s: number) => new Date(Date.parse(now) + s * 1000).toISOString();
  const fresh = () =>
    newSession({ id: 's1', issueId: '10014', projectId: '100', facilitatorId: 'a', participantIds: ['b', 'a', 'c'], now });

  it('AC-01: starts in VOTING round 1 with the facilitator as participant', () => {
    const s = fresh();
    expect(s).toMatchObject({ state: 'VOTING', round: 1, facilitatorId: 'a' });
    expect(s.participantIds).toEqual(['a', 'b', 'c']);
  });

  it('auto-joins a voter (TP-FR-08)', () => {
    expect(withParticipant(fresh(), 'd').participantIds).toEqual(['a', 'b', 'c', 'd']);
    const s = fresh();
    expect(withParticipant(s, 'a')).toBe(s);
  });

  it('counts only current-round votes of participants', () => {
    const s = { ...fresh(), round: 2 };
    const votes = [
      { ...agent('small', 50_000, 1), voterId: 'a', round: 2 },
      { ...agent('small', 50_000, 1), voterId: 'b', round: 1 },
      { ...agent('small', 50_000, 1), voterId: 'zz', round: 2 },
    ];
    expect(currentVotes(s, votes).map((v) => v.voterId)).toEqual(['a']);
  });

  it('counts one vote per voter: an old unhashed key and a new one, the newest wins', () => {
    const s = fresh();
    const old = { ...agent('small', 50_000, 1), voterId: 'a', round: 1, updatedAt: '2026-12-01T10:00:00.000Z' };
    const newer = { ...human(), voterId: 'a', round: 1, updatedAt: '2026-12-01T10:05:00.000Z' };
    expect(currentVotes(s, [old, newer])).toEqual([newer]);
    expect(currentVotes(s, [newer, old])).toEqual([newer]);
  });

  it('reveal needs a vote and is idempotent; AC-05 shows the aggregation', () => {
    expect(reveal(fresh(), [], S, now)).toMatchObject({ ok: false, error: { code: 'NO_VOTES' } });
    const votes = [agent('medium', 200_000, 5), agent('medium', 100_000, 3), agent('large', 500_000, 5), human()];
    const r = reveal(fresh(), votes, S, now);
    if (!r.ok) throw new Error('expected ok');
    expect(r.value.state).toBe('REVEALED');
    expect(r.value.result?.consensusLabel).toBe('majority');
    const again = reveal(r.value, [], S, later(5));
    expect(again).toEqual({ ok: true, value: r.value });
  });

  it('AC-13: reset clears the round; revote keeps history', () => {
    const s = nextRound(fresh(), now);
    expect(s).toMatchObject({ round: 2, state: 'VOTING' });
    expect(s.history).toEqual([]);
    const revealed = reveal(fresh(), [human()], S, now);
    if (!revealed.ok) throw new Error();
    const revoted = nextRound(revealed.value, later(1));
    expect(revoted.round).toBe(2);
    expect(revoted.history).toHaveLength(1);
    expect(revoted.result).toBeNull();
  });

  it('history keeps the last 10 rounds', () => {
    let s = fresh();
    for (let i = 0; i < 12; i++) {
      const r = reveal(s, [human()], S, now);
      if (!r.ok) throw new Error();
      s = nextRound(r.value, now);
    }
    expect(s.history).toHaveLength(10);
    expect(s.history[0]!.round).toBe(3);
  });

  it('AC-11 / AC-12: timer expiry reveals lazily and rejects late votes', () => {
    const t = startTimer(fresh(), 10, now);
    if (!t.ok) throw new Error();
    expect(checkVote(t.value, 1, later(5)).ok).toBe(true);
    expect(checkVote(t.value, 1, later(11))).toMatchObject({ ok: false, error: { code: 'TIMER_EXPIRED' } });
    expect(applyTimer(t.value, [human()], S, later(5))).toBe(t.value);
    expect(applyTimer(t.value, [human(), human()], S, later(30)).state).toBe('REVEALED');
    const noVotes = applyTimer(t.value, [], S, later(30));
    expect(noVotes).toMatchObject({ state: 'VOTING', timerEndsAt: null });
    expect(startTimer(fresh(), 30, now)).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it('rejects votes on a stale round or in the wrong state', () => {
    expect(checkVote(fresh(), 2, now)).toMatchObject({ ok: false, error: { code: 'ROUND_MISMATCH' } });
    const r = reveal(fresh(), [human()], S, now);
    if (!r.ok) throw new Error();
    expect(checkVote(r.value, 1, now)).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
  });

  it('AC-07: finalize builds the property; reopen moves to VOTING with history', () => {
    const r = reveal(fresh(), [agent('medium', 200_000, 5), agent('medium', 200_000, 5), agent('medium', 200_000, 5), human()], S, now);
    if (!r.ok) throw new Error();
    const params = validateParams({ option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'agent' }, S);
    if (!params.ok) throw new Error();
    const d = buildDecision(r.value, params.value, 'Reuse existing form components', 'a', later(60));
    const decided = markDecided(r.value, d, later(60));
    expect(decided.state).toBe('DECIDED');
    expect(toProperty(d)).toEqual({
      schemaVersion: 1,
      status: 'decided',
      option: 'agent',
      modelTier: 'medium',
      tokenBudget: 200_000,
      iterationLimit: 5,
      reviewer: 'agent',
      storyPoints: null,
      lane: null,
      laneMode: null,
      consensusPct: 75,
      voteCount: 4,
      round: 1,
      decidedBy: 'a',
      decidedAt: later(60).replace(".000Z", "Z"), // indexed to the second
      note: 'Reuse existing form components',
    });
    const reopened = reopen(decided, later(120));
    expect(reopened).toMatchObject({ state: 'VOTING', round: 2 });
    expect(reopened.decision).toEqual(d);
    expect(reopened.history.at(-1)?.decision).toEqual(d);
  });

  it('cancelling a reopened session restores the decided round, even after more rounds', () => {
    const r = reveal(fresh(), [agent('medium', 200_000, 5), human()], S, now);
    if (!r.ok) throw new Error();
    const params = validateParams({ option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human' }, S);
    if (!params.ok) throw new Error();
    const d = buildDecision(r.value, params.value, '', 'a', later(60));
    const decided = markDecided(r.value, d, later(60));
    const reopened = reopen(decided, later(120));
    const again = reveal(reopened, [human()], S, later(130));
    if (!again.ok) throw new Error();
    const third = nextRound(again.value, later(140));
    expect(third.round).toBe(3);

    const restored = restoreDecided(third, later(150));
    expect(restored).toMatchObject({ state: 'DECIDED', round: 1, decision: d, result: decided.result, timerEndsAt: null });
    expect(restored?.history).toEqual(decided.history);
    // Already decided: nothing to restore. No decision or no history: the caller deletes the session.
    expect(restoreDecided(decided, later(150))).toBe(decided);
    expect(restoreDecided(fresh(), later(150))).toBeNull();
    expect(restoreDecided({ ...reopened, history: [] }, later(150))).toBeNull();
  });

  it('TP-FR-62: a voter who lost Edit permission is left out of the result, and named', () => {
    const votes = [{ ...human(), voterId: 'a' }, { ...agent('small', 50_000, 1), voterId: 'b' }, { ...agent('small', 50_000, 1), voterId: 'c' }];
    const r = reveal(fresh(), votes, S, now, undefined, ['b', 'zz']);
    if (!r.ok) throw new Error('expected ok');
    expect(r.value.result).toMatchObject({ totalVotes: 2, notCounted: ['b'] });
    expect(r.value.result?.distribution).toMatchObject({ human: 1, agent: 1 });
    // The left-out vote is not current any more, so the revealed view does not list it.
    const stored = votes.map((v) => ({ ...v, round: 1 }));
    expect(currentVotes(r.value, stored).map((v) => v.voterId)).toEqual(['a', 'c']);
  });

  it('TP-FR-62: nobody left out gives the result without notCounted (old results read the same)', () => {
    const r = reveal(fresh(), [{ ...human(), voterId: 'a' }], S, now, undefined, ['b']);
    if (!r.ok) throw new Error('expected ok');
    expect(r.value.result).not.toHaveProperty('notCounted');
  });

  it('TP-FR-62: when no vote counts, reveal says why and the timer only stops', () => {
    expect(reveal(fresh(), [{ ...human(), voterId: 'b' }], S, now, undefined, ['b'])).toMatchObject({
      ok: false,
      error: { code: 'NO_VOTES', message: NO_EDITORS_MESSAGE },
    });
    const t = startTimer(fresh(), 10, now);
    if (!t.ok) throw new Error();
    expect(applyTimer(t.value, [{ ...human(), voterId: 'b' }], S, later(30), undefined, ['b'])).toMatchObject({ state: 'VOTING', timerEndsAt: null });
    const revealed = applyTimer(t.value, [{ ...human(), voterId: 'b' }, { ...human(), voterId: 'c' }], S, later(30), undefined, ['b']);
    expect(revealed.result).toMatchObject({ totalVotes: 1, notCounted: ['b'] });
  });
});

describe('validation', () => {
  it('AC-02: human drops parameters; agent requires them', () => {
    expect(validateParams({ option: 'human', modelTier: 'large', tokenBudget: 1, reviewer: 'agent' }, S)).toEqual({
      ok: true,
      value: { option: 'human', modelTier: null, tokenBudget: 0, iterationLimit: 0, reviewer: null, storyPoints: null, lane: null, laneMode: null },
    });
    const bad: [Record<string, unknown>, string][] = [
      [{ option: 'robot' }, 'option'],
      [{ option: 'agent' }, 'modelTier'],
      [{ option: 'agent', modelTier: 'medium', tokenBudget: 123 }, 'tokenBudget'],
      [{ option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 7 }, 'iterationLimit'],
      [{ option: 'hybrid', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5 }, 'reviewer'],
    ];
    for (const [input, field] of bad) {
      const r = validateParams(input, S);
      expect(r.ok ? 'ok' : r.error.field).toBe(field);
    }
  });

  it('notes are cleaned and limited to 280 characters', () => {
    expect(validateNote('  a\u0007b\n ')).toEqual({ ok: true, value: 'a b' });
    expect(validateNote(undefined)).toEqual({ ok: true, value: '' });
    expect(validateNote('x'.repeat(281)).ok).toBe(false);
    expect(validateNote(5).ok).toBe(false);
  });

  it('participants: valid account ids, at most 20, deduplicated', () => {
    expect(validateParticipants(['5b10ac8d82e05b22cc7d4ef5', '5b10ac8d82e05b22cc7d4ef5'], S)).toEqual({
      ok: true,
      value: ['5b10ac8d82e05b22cc7d4ef5'],
    });
    expect(validateParticipants(['bad id!'], S).ok).toBe(false);
    expect(validateParticipants(Array.from({ length: 21 }, (_, i) => `u${i}`), S).ok).toBe(false);
    expect(validateParticipants(undefined, S)).toEqual({ ok: true, value: [] });
  });

  it('sprint budget is a whole number from 0 to 100M', () => {
    expect(validateSprintBudget(1_000_000)).toEqual({ ok: true, value: 1_000_000 });
    expect(validateSprintBudget(-1).ok).toBe(false);
    expect(validateSprintBudget(1.5).ok).toBe(false);
    expect(validateSprintBudget(100_000_001).ok).toBe(false);
  });
});

describe('labels', () => {
  it('AC-15 / IA-FR-05: decision labels', () => {
    expect(decisionLabel({ option: 'agent', modelTier: 'medium', reviewer: 'agent' })).toBe('Agent · M · AI review');
    expect(decisionLabel({ option: 'hybrid', modelTier: 'large', reviewer: 'human' })).toBe('Hybrid · L · Human review');
    expect(decisionLabel({ option: 'human', modelTier: null, reviewer: null })).toBe('Human');
    expect(statusLozenge('DECIDED', undefined, { option: 'agent', modelTier: 'medium', reviewer: 'agent' })).toEqual({
      label: 'Agent · M',
      appearance: 'success',
    });
    expect(statusLozenge('VOTING', { voted: 2, total: 5 })).toEqual({ label: 'Voting 2/5', appearance: 'inprogress' });
    expect(statusLozenge('REVEALED').appearance).toBe('moved');
    expect(statusLozenge('NONE')).toEqual({ label: 'Not started', appearance: 'default' });
    expect(statusLozenge('DECIDED').label).toBe('Decided');
  });

  it('toProperty clears parameters for human decisions', () => {
    const p = toProperty({
      option: 'human',
      modelTier: 'large',
      tokenBudget: 5,
      iterationLimit: 5,
      reviewer: 'agent',
      note: '',
      consensusPct: 100,
      voteCount: 3,
      round: 1,
      decidedBy: 'a',
      decidedAt: 'x',
    });
    expect(p).toMatchObject({ modelTier: null, tokenBudget: 0, iterationLimit: 0, reviewer: null });
  });

  it('IA-FR-13: AI-Fit suggestion from the band', () => {
    expect(suggestionFromReadiness(null)).toBeNull();
    expect(suggestionFromReadiness({ band: 'agent', bandCapped: false })).toEqual({ option: 'agent', text: 'AI-Fit suggests: Agent' });
    expect(suggestionFromReadiness({ band: 'hybrid', bandCapped: true })?.text).toBe('AI-Fit suggests: Hybrid (capped by risk)');
    expect(suggestionFromReadiness({ band: 'human', bandCapped: false })?.option).toBe('human');
  });
});

describe('human estimates (planning poker)', () => {
  it('validates the estimate against the deck', () => {
    expect(validateParams({ option: 'human', storyPoints: 5 }, S)).toMatchObject({ ok: true, value: { storyPoints: 5 } });
    expect(validateParams({ option: 'human' }, S)).toMatchObject({ ok: true, value: { storyPoints: null } });
    expect(validateParams({ option: 'human', storyPoints: 4 }, S)).toMatchObject({ ok: false, error: { field: 'storyPoints' } });
  });
  it('suggests the median of human estimates, snapped up to the deck', () => {
    const v = (sp: number | null): Vote => ({ ...human(), storyPoints: sp });
    expect(aggregate([v(3), v(5), v(8)], S).suggested.storyPoints).toBe(5);
    expect(aggregate([v(3), v(5)], S).suggested.storyPoints).toBe(5); // median 4 → 5
    expect(aggregate([v(null), agent('medium', 200_000, 5)], S).suggested.storyPoints).toBeNull();
  });
});

describe('human effort estimates with a human reviewer', () => {
  const est = (vote: Vote, sp: number | null): Vote => ({ ...vote, storyPoints: sp });

  it('keeps the estimate when a person reviews, drops it for an AI review', () => {
    const base = { modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, storyPoints: 3 };
    expect(validateParams({ option: 'agent', reviewer: 'human', ...base }, S)).toMatchObject({ ok: true, value: { storyPoints: 3 } });
    expect(validateParams({ option: 'hybrid', reviewer: 'human', ...base }, S)).toMatchObject({ ok: true, value: { storyPoints: 3 } });
    expect(validateParams({ option: 'agent', reviewer: 'agent', ...base }, S)).toMatchObject({ ok: true, value: { storyPoints: null } });
    expect(validateParams({ option: 'agent', reviewer: 'human', ...base, storyPoints: undefined }, S)).toMatchObject({ ok: true, value: { storyPoints: null } });
    expect(validateParams({ option: 'agent', reviewer: 'human', ...base, storyPoints: 4 }, S)).toMatchObject({ ok: false, error: { field: 'storyPoints' } });
  });

  it('suggests the median of the winning option only, never mixing build and review effort', () => {
    const r = aggregate([est(agent('medium', 200_000, 5), 1), est(agent('medium', 200_000, 5), 2), est(agent('medium', 200_000, 5), 3), est(human(), 13)], S);
    expect(r.suggested.storyPoints).toBe(2);
    // Human wins: only the human estimates count.
    expect(aggregate([est(human(), 5), est(human(), 8), est(agent('medium', 200_000, 5), 1)], S).suggested.storyPoints).toBe(8);
    // An AI-reviewed vote carries no human effort, even if a value slipped in.
    expect(aggregate([est(agent('medium', 200_000, 5, 'agent'), 3)], S).suggested.storyPoints).toBeNull();
    // A tie leaves the estimate to the facilitator.
    expect(aggregate([est(human(), 5), est(agent('medium', 200_000, 5), 1)], S).suggested.storyPoints).toBeNull();
  });

  it('writes the estimate to the property only with a human reviewer', () => {
    const d = (option: 'agent' | 'hybrid', reviewer: Reviewer) =>
      toProperty({ option, modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer, storyPoints: 3, note: '', consensusPct: 100, voteCount: 1, round: 1, decidedBy: 'u', decidedAt: '2026-12-19T00:00:00Z' });
    expect(d('agent', 'human').storyPoints).toBe(3);
    expect(d('hybrid', 'human').storyPoints).toBe(3);
    expect(d('agent', 'agent').storyPoints).toBeNull();
  });

  it('shows the estimate next to the human review', () => {
    expect(decisionLabel({ option: 'agent', modelTier: 'medium', reviewer: 'human', storyPoints: 2 })).toBe('Agent · M · Human review (2 SP)');
    expect(decisionLabel({ option: 'agent', modelTier: 'medium', reviewer: 'human', storyPoints: 2 }, false)).toBe('Agent · M');
    expect(decisionLabel({ option: 'agent', modelTier: 'medium', reviewer: 'agent', storyPoints: 2 })).toBe('Agent · M · AI review');
  });

  it('still reads an older agent decision property without story points', () => {
    const old = { schemaVersion: 1, status: 'decided', option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human' } as const;
    expect(decisionLabel(old)).toBe('Agent · M · Human review');
    expect(decisionLabel({ ...old, storyPoints: null })).toBe('Agent · M · Human review');
  });
});
