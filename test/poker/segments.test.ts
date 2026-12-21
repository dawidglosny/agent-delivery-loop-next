import { describe, expect, it } from 'vitest';
import { aggregate, bindingOf } from '../../src/poker/domain/aggregate';
import { newSession, nextRound, reopen, reveal } from '../../src/poker/domain/session';
import {
  agentPoints,
  applyFocus,
  effortOf,
  focusFor,
  lockedSegments,
  middleHalf,
  overallOf,
  segmentsOf,
  sizeOf,
  splitSegments,
  type Segment,
} from '../../src/poker/domain/segments';
import { DEFAULT_POKER_SETTINGS as S, type Option, type Result, type Session, type Vote } from '../../src/poker/domain/types';

const vote = (voterId: string, option: Option, p: Partial<Vote> = {}): Vote =>
  option === 'human'
    ? { voterId, option, modelTier: null, tokenBudget: 0, iterationLimit: 0, reviewer: null, storyPoints: p.storyPoints ?? null }
    : { voterId, option, modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human', storyPoints: null, lane: 'docs', ...p };

// Close to the design's example: 8 votes, Hybrid ahead of Agent, human effort spread 2..13.
const votes: Vote[] = [
  vote('anna', 'hybrid', { storyPoints: 5, tokenBudget: 100_000 }),
  vote('bartosz', 'hybrid', { storyPoints: 5 }),
  vote('ola', 'hybrid', { storyPoints: 2, modelTier: 'small' }),
  vote('piotr', 'hybrid', { storyPoints: 3, lane: 'feature' }),
  vote('kasia', 'agent', { reviewer: 'agent', tokenBudget: 100_000 }),
  vote('marek', 'agent', { reviewer: 'agent', iterationLimit: 10 }),
  vote('ewa', 'agent', { modelTier: 'large', tokenBudget: 500_000, storyPoints: 3 }),
  vote('tomek', 'human', { storyPoints: 13 }),
];
const seg = (xs: Segment[], key: Segment['key']) => xs.find((x) => x.key === key)!;

describe('segments', () => {
  const r = aggregate(votes, S);
  const xs = segmentsOf(votes, r, S, true);

  it('reads who builds as a plurality with its share', () => {
    const o = seg(xs, 'option');
    expect(o.proposal).toBe('hybrid');
    expect(o.pct).toBe(50);
    expect(o.agreement).toBe('majority');
    expect(o.buckets.map((b) => [b.value, b.count])).toEqual([
      ['hybrid', 4],
      ['agent', 3],
      ['human', 1],
    ]);
  });

  it('leaves human votes out of agent segments as n/a', () => {
    const t = seg(xs, 'modelTier');
    expect(t.na).toEqual(['tomek']);
    expect(t.proposal).toBe('medium');
    expect(t.agreement).toBe('strong');
    expect(t.buckets.map((b) => b.count)).toEqual([1, 5, 1]);
  });

  it('calls an ordinal segment strong when votes sit next to the proposal', () => {
    expect(seg(xs, 'tokenBudget').agreement).toBe('strong');
    expect(seg(xs, 'iterationLimit').agreement).toBe('strong');
  });

  it('counts only the estimates cast with the proposed option for human effort', () => {
    const h = seg(xs, 'storyPoints');
    expect(h.na.sort()).toEqual(['ewa', 'kasia', 'marek', 'tomek']);
    expect(h.range).toEqual({ min: 2, max: 5 });
    expect(h.proposal).toBe(r.suggested.storyPoints);
  });

  it('splits a wide spread and names the extremes to hear first', () => {
    const wide = [vote('a', 'human', { storyPoints: 2 }), vote('b', 'human', { storyPoints: 3 }), vote('c', 'human', { storyPoints: 5 }), vote('d', 'human', { storyPoints: 13 })];
    const rw = aggregate(wide, S);
    const h = seg(segmentsOf(wide, rw, S, false), 'storyPoints');
    expect(h.agreement).toBe('split');
    expect(h.range).toEqual({ min: 2, max: 13 });
    expect(h.hearFirst.map((x) => x.voterId)).toEqual(['d', 'a']);
  });

  it('splits two far values with the same count', () => {
    const far = [vote('a', 'agent', { modelTier: 'small' }), vote('b', 'agent', { modelTier: 'large' })];
    expect(seg(segmentsOf(far, aggregate(far, S), S, false), 'modelTier').agreement).toBe('split');
    const near = [vote('a', 'agent', { modelTier: 'medium' }), vote('b', 'agent', { modelTier: 'large' })];
    expect(seg(segmentsOf(near, aggregate(near, S), S, false), 'modelTier').agreement).not.toBe('split');
  });

  it('splits a categorical tie and names the smallest group', () => {
    const tie = [vote('a', 'agent'), vote('b', 'agent'), vote('c', 'human'), vote('d', 'human'), vote('e', 'hybrid')];
    const o = seg(segmentsOf(tie, aggregate(tie, S), S, false), 'option');
    expect(o.proposal).toBeNull();
    expect(o.agreement).toBe('split');
    expect(o.hearFirst.map((x) => x.voterId)).toEqual(['e']);
  });

  it('does not ask about a segment nobody voted on', () => {
    const noEstimate = [vote('a', 'agent'), vote('b', 'agent')];
    const h = seg(segmentsOf(noEstimate, aggregate(noEstimate, S), S, false), 'storyPoints');
    expect(h.relevant).toBe(false);
    expect(h.reason).toBe('Nobody voted on this.');
  });

  it('leaves the lane row out without lanes and marks agent rows not needed for a human proposal', () => {
    const hs = [vote('a', 'human', { storyPoints: 3 }), vote('b', 'human', { storyPoints: 3 }), vote('c', 'agent')];
    const ys = segmentsOf(hs, aggregate(hs, S), S, false);
    expect(ys.some((x) => x.key === 'lane')).toBe(false);
    expect(seg(ys, 'modelTier').relevant).toBe(false);
    expect(seg(ys, 'storyPoints').relevant).toBe(true);
  });
});

describe('binding vote', () => {
  it('lowers the plurality to the executor option, never raises it', () => {
    const r = aggregate(votes, S, [], null, 'tomek');
    expect(r.winner).toBe('hybrid');
    expect(r.suggested.option).toBe('human');
    expect(r.suggested.storyPoints).toBe(13);
    expect(r.binding).toEqual({ executorId: 'tomek', executorOption: 'human', cappedFrom: 'hybrid' });
    const up = aggregate(votes, S, [], null, 'kasia');
    expect(up.suggested.option).toBe('hybrid');
    expect(up.binding?.cappedFrom).toBeNull();
  });

  it('names the cap as the reason and hears the executor first', () => {
    const r = aggregate(votes, S, [], null, 'tomek');
    const o = seg(segmentsOf(votes, r, S, true), 'option');
    expect(o.reason).toMatch(/binding vote lowers hybrid to human/);
    expect(o.agreement).toBe('split');
  });

  it('does nothing without an executor, when they did not vote, or on a tie', () => {
    expect(bindingOf('agent', votes, null)).toBeUndefined();
    expect(bindingOf('agent', votes, 'nobody')).toEqual({ executorId: 'nobody', executorOption: null, cappedFrom: null });
    expect(bindingOf(null, votes, 'tomek')?.cappedFrom).toBeNull();
  });

  it('is stored on the revealed result; old results without it still read', () => {
    const s = newSession({ id: 's', issueId: '1', projectId: 'p', facilitatorId: 'anna', participantIds: votes.map((v) => v.voterId), now: 't0' });
    const r = reveal(s, votes, S, 't1', undefined, [], 'tomek');
    expect(r.ok && r.value.result?.binding?.executorId).toBe('tomek');
    const old = { ...aggregate(votes, S) } as Result;
    delete old.binding;
    expect(segmentsOf(votes, old, S, true)).toHaveLength(7);
  });
});

describe('effort', () => {
  it('maps the token budget step to agent points', () => {
    expect([50_000, 100_000, 200_000, 500_000, 1_000_000].map((b) => agentPoints(b, S))).toEqual([1, 2, 3, 5, 8]);
    expect(agentPoints(150_000, S)).toBe(3);
  });

  it('adds the human estimate and the agent points; unknown when a person did not estimate', () => {
    expect(effortOf({ option: 'hybrid', reviewer: 'human', tokenBudget: 200_000, storyPoints: 5 }, S)).toEqual({ human: 5, agent: 3, points: 8 });
    expect(effortOf({ option: 'agent', reviewer: 'agent', tokenBudget: 100_000 }, S)).toEqual({ human: null, agent: 2, points: 2 });
    expect(effortOf({ option: 'human', reviewer: null, tokenBudget: 0, storyPoints: 8 }, S)).toEqual({ human: 8, agent: null, points: 8 });
    expect(effortOf({ option: 'human', reviewer: null, tokenBudget: 0, storyPoints: null }, S)).toBeNull();
    expect(effortOf({ option: null, reviewer: null, tokenBudget: 0 }, S)).toBeNull();
  });

  it('sizes points as XS to XL', () => {
    expect([1, 3, 9, 24, 55].map(sizeOf)).toEqual(['XS', 'S', 'M', 'L', 'XL']);
  });

  it('gives the middle half of the votes', () => {
    expect(middleHalf([])).toBeNull();
    expect(middleHalf([1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual({ from: 3, to: 7 });
  });

  it('summarises the proposal, each vote and how many segments split', () => {
    const r = aggregate(votes, S);
    const xs = segmentsOf(votes, r, S, true);
    const o = overallOf(votes, r, xs, S);
    expect(o.proposal?.points).toBe((r.suggested.storyPoints ?? 0) + 3);
    expect(o.votes.map((v) => v.voterId)).toContain('tomek');
    expect(o.splitCount).toBe(splitSegments(xs).length);
    expect(o.agreement).toBe(o.splitCount === 0 ? 'high' : o.splitCount === 1 ? 'medium' : 'low');
  });
});

describe('revote of the split segments', () => {
  const split = [vote('a', 'agent', { modelTier: 'small' }), vote('b', 'agent', { modelTier: 'large' }), vote('c', 'agent', { modelTier: 'small' }), vote('d', 'agent', { modelTier: 'large' })];
  const r = aggregate(split, S);
  const xs = segmentsOf(split, r, S, false);

  it('opens only the split segments and settles the rest on the proposal', () => {
    const f = focusFor(xs, 1)!;
    expect(f.open).toEqual(['modelTier']);
    expect(f.settled).toMatchObject({ option: 'agent', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human' });
    expect(lockedSegments(f).has('modelTier')).toBe(false);
    expect(lockedSegments(f).has('option')).toBe(true);
  });

  it('opens human effort whenever who builds is open', () => {
    const f = focusFor(
      xs.map((x) => (x.key === 'option' ? { ...x, agreement: 'split' } : x)),
      1,
    )!;
    expect(f.open).toContain('storyPoints');
  });

  it('is null when nothing is split', () => {
    const calm = [vote('a', 'agent'), vote('b', 'agent')];
    expect(focusFor(segmentsOf(calm, aggregate(calm, S), S, false), 1)).toBeNull();
  });

  it('overrides settled values the client sent, keeps the open ones', () => {
    const f = focusFor(xs, 1)!;
    const sent = applyFocus({ option: 'human', modelTier: 'large', tokenBudget: 1_000_000, iterationLimit: 1, reviewer: 'agent', lane: 'feature' }, f);
    expect(sent).toMatchObject({ option: 'agent', modelTier: 'large', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human', lane: 'feature' });
    expect(applyFocus({ option: 'human' }, null)).toEqual({ option: 'human' });
  });

  it('carries the focus into the new round; a reset keeps it, reopen and a full revote drop it', () => {
    const s0 = newSession({ id: 's', issueId: '1', projectId: 'p', facilitatorId: 'a', participantIds: [], now: 't0' });
    const shown = reveal(s0, split, S, 't1');
    if (!shown.ok) throw new Error('reveal');
    const f = focusFor(xs, 1)!;
    const s1 = nextRound(shown.value, 't2', f);
    expect(s1.focus).toEqual(f);
    expect(nextRound(s1, 't3').focus).toEqual(f);
    const again = reveal(s1, split, S, 't4');
    if (!again.ok) throw new Error('reveal');
    expect(nextRound(again.value, 't5').focus).toBeNull();
    expect(reopen({ ...again.value, state: 'DECIDED' } as Session, 't6').focus).toBeNull();
  });

  it('reads a stored session saved before focus existed', () => {
    const old = newSession({ id: 's', issueId: '1', projectId: 'p', facilitatorId: 'a', participantIds: [], now: 't0' }) as Session;
    expect('focus' in old).toBe(false);
    expect(lockedSegments(old.focus).size).toBe(0);
    expect(applyFocus({ option: 'agent' }, old.focus)).toEqual({ option: 'agent' });
  });
});
