import { describe, expect, it } from 'vitest';
import type { StoredResult } from '../../src/aifit/engine/types';
import { finalizeGuard, gateReadinessFrom, SCORE_CHANGED } from '../../src/poker/domain/gate';
import { toGuardReadiness } from '../../src/poker/domain/lanes';
import { validateParams } from '../../src/poker/domain/validation';
import { DEFAULT_POKER_SETTINGS as S } from '../../src/poker/domain/types';
import { DEFAULT_LANES } from '../../src/aifit/engine/lanes';
import { toLaneRef } from '../../src/poker/domain/lanes';

const result = (domains: string[], over: Partial<StoredResult> = {}) =>
  ({
    score: 85,
    band: 'agent',
    bandCapped: false,
    criteria: [{ id: 'C5', points: 20, max: 20, failed: [], domains }],
    gaps: [],
    scoredAt: '2026-12-18T10:00:00.000Z',
    isEmpty: false,
    ...over,
  }) as unknown as StoredResult;

const cleanResult = result([]);
const clean = toGuardReadiness(cleanResult);
const payments = toGuardReadiness(result(['payments']));
const autonomous = { mode: 'autonomous-run' as const };
const supervised = { mode: 'plan-first' as const };

describe('gateReadinessFrom (fail closed)', () => {
  it('trusts only a fresh, non-empty scored result', () => {
    expect(gateReadinessFrom({ outcome: { status: 'scored', result: cleanResult } })).toBe(cleanResult);
  });

  it('gives null for not applicable, empty, missing results and thrown errors', () => {
    expect(gateReadinessFrom({ outcome: { status: 'notApplicable' } })).toBeNull();
    expect(gateReadinessFrom({ outcome: { status: 'scored', result: result([], { isEmpty: true }) } })).toBeNull();
    expect(gateReadinessFrom({ outcome: { status: 'scored' } as never })).toBeNull();
    expect(gateReadinessFrom({ error: new Error('403') })).toBeNull();
  });
});

describe('finalizeGuard (fresh result at finalize)', () => {
  const agentAi = { option: 'agent' as const, lane: autonomous, reviewer: 'agent' as const };

  it('blocks when the fresh score finds a domain the voters did not see, and says the score changed', () => {
    expect(finalizeGuard({ ...agentAi, stored: clean, fresh: payments })).toEqual({
      ok: false,
      reason: `Payments risk: an autonomous lane needs a human reviewer, or pick a supervised lane. ${SCORE_CHANGED}`,
    });
  });

  it('does not say the score changed when the stored result already blocked', () => {
    const r = finalizeGuard({ ...agentAi, stored: payments, fresh: payments });
    expect(!r.ok && r.reason).not.toContain(SCORE_CHANGED);
  });

  it('passes when the fresh score is clean, even if the stored one was risky', () => {
    expect(finalizeGuard({ ...agentAi, stored: payments, fresh: clean }).ok).toBe(true);
  });

  it('when scoring failed (fresh null): AI review on an autonomous lane is refused, supervised and no lane pass', () => {
    const fresh = toGuardReadiness(gateReadinessFrom({ error: new Error('Jira unavailable') }));
    const r = finalizeGuard({ ...agentAi, stored: clean, fresh });
    expect(!r.ok && r.reason).toMatch(/^No AI-Fit score for this work item yet:/);
    expect(!r.ok && r.reason).not.toContain(SCORE_CHANGED);
    expect(finalizeGuard({ ...agentAi, lane: supervised, stored: clean, fresh }).ok).toBe(true);
    expect(finalizeGuard({ ...agentAi, lane: null, stored: clean, fresh }).ok).toBe(true);
    expect(finalizeGuard({ ...agentAi, reviewer: 'human', stored: clean, fresh }).ok).toBe(true);
  });
});

describe('validateParams at finalize (fresh result wins)', () => {
  const lanes = DEFAULT_LANES.map(toLaneRef);
  const input = (lane: string, reviewer: 'agent' | 'human') => ({ option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer, lane });

  it('refuses on the fresh result even when the stored one was clean, and explains the change', () => {
    const r = validateParams(input('tests', 'agent'), S, { lanes, readiness: payments, seen: clean });
    expect(r).toMatchObject({ ok: false, error: { field: 'reviewer', message: expect.stringMatching(/^Payments risk:.*changed since the vote\.$/) } });
  });

  it('passes on a clean fresh result even when the stored one was risky', () => {
    expect(validateParams(input('tests', 'agent'), S, { lanes, readiness: clean, seen: payments }).ok).toBe(true);
  });

  it('when fresh scoring failed: supervised lane and human reviewer pass, autonomous with AI review is refused', () => {
    expect(validateParams(input('feature', 'agent'), S, { lanes, readiness: null, seen: clean }).ok).toBe(true);
    expect(validateParams(input('tests', 'human'), S, { lanes, readiness: null, seen: clean }).ok).toBe(true);
    const r = validateParams(input('tests', 'agent'), S, { lanes, readiness: null, seen: clean });
    expect(r).toMatchObject({ ok: false, error: { field: 'reviewer', message: expect.stringMatching(/^No AI-Fit score/) } });
  });
});
