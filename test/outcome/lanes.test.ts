import { describe, expect, it } from 'vitest';
import { DEFAULT_LANES } from '../../src/aifit/engine/lanes';
import type { StoredResult } from '../../src/aifit/engine/types';
import { nextOutcome, type Outcome } from '../../src/outcome/domain';
import { laneEvidence, laneOf, laneRecords, MIN_SAMPLE, trackRecordText, type OutcomeEntry } from '../../src/outcome/lanes';
import { outcomesCacheKey, cachedFor, clearOutcomesCache } from '../../src/outcome/cache';
import { projectClause } from '../../src/outcome/service';
import { hashAccount } from '../../src/infra/store';
import { laneRiskWarning, toGuardReadiness, toLaneRef } from '../../src/poker/domain/lanes';
import type { DecisionProperty } from '../../src/poker/domain/property';
import { validateParams } from '../../src/poker/domain/validation';
import { DEFAULT_POKER_SETTINGS as S } from '../../src/poker/domain/types';
import { toRow } from '../../src/project/resolvers';

const LANES = DEFAULT_LANES.map(toLaneRef); // feature (plan-first), tests (autonomous), ui (plan-first), docs (autonomous)
const SAFE = toGuardReadiness({ bandCapped: false, criteria: [] });
const RISKY = toGuardReadiness({ bandCapped: false, criteria: [{ domains: ['payments'] }] });

const decision = (over: Partial<DecisionProperty> = {}): DecisionProperty => ({
  schemaVersion: 1,
  status: 'decided',
  option: 'agent',
  modelTier: 'medium',
  tokenBudget: 200000,
  iterationLimit: 5,
  reviewer: 'human',
  lane: 'tests',
  laneMode: 'autonomous-run',
  consensusPct: 100,
  voteCount: 1,
  round: 1,
  decidedBy: 'a',
  decidedAt: '2026-12-18T08:00:00.000Z',
  note: '',
  ...over,
});

let n = 0;
const outcome = (over: Partial<Outcome> = {}): Outcome => ({
  schemaVersion: 1,
  decidedAt: `2026-12-${String(1 + (n++ % 28)).padStart(2, '0')}T00:00:00.000Z`,
  option: 'agent',
  modelTier: 'medium',
  reviewer: 'human',
  lane: 'tests',
  laneMode: 'autonomous-run',
  aiFitScore: 90,
  aiFitBand: 'agent',
  state: 'done',
  trackedAt: 't',
  firstDoneAt: 't',
  lastDoneAt: 't',
  doneCount: 1,
  reworkCount: 0,
  ...over,
});
const entry = (over: Partial<Outcome> = {}, d: DecisionProperty | null = null): OutcomeEntry => ({ outcome: outcome(over), decision: d });
const many = (k: number, over: Partial<Outcome> = {}) => Array.from({ length: k }, () => entry(over));

describe('outcomes carry the lane', () => {
  it('nextOutcome copies the lane and its mode from the decision; human work has none', () => {
    const readiness = { score: 90, band: 'agent' } as StoredResult;
    expect(nextOutcome(null, { decision: decision(), readiness, done: false, now: 't' })).toMatchObject({ lane: 'tests', laneMode: 'autonomous-run' });
    expect(nextOutcome(null, { decision: decision({ lane: undefined, laneMode: undefined }), readiness, done: false, now: 't' })).toMatchObject({ lane: null, laneMode: null });
    expect(nextOutcome(null, { decision: decision({ option: 'human' }), readiness, done: false, now: 't' })).toMatchObject({ lane: null, laneMode: null });
  });

  it('laneOf: old outcomes take the lane only from the same decision, otherwise none', () => {
    const old = outcome({ lane: undefined, laneMode: undefined, decidedAt: 'D1' });
    expect(laneOf({ outcome: old, decision: decision({ decidedAt: 'D1' }) })).toEqual({ lane: 'tests', mode: 'autonomous-run' });
    expect(laneOf({ outcome: old, decision: decision({ decidedAt: 'D2' }) })).toEqual({ lane: null, mode: null });
    expect(laneOf({ outcome: old, decision: null })).toEqual({ lane: null, mode: null });
    expect(laneOf({ outcome: outcome({ lane: 'docs', laneMode: null }), decision: decision() })).toEqual({ lane: 'docs', mode: null });
  });
});

describe('laneRecords', () => {
  it('counts delivered agent and hybrid work per lane, in its current mode only', () => {
    const rows = laneRecords(
      [
        ...many(3),
        entry({ reworkCount: 1 }),
        entry({ laneMode: 'plan-first' }), // tests was supervised then: kept apart
        entry({ laneMode: null }), // lane without a mode counts with the lane
        entry({ doneCount: 0, state: 'open' }), // not delivered
        entry({ option: 'human', lane: null }), // human work is not lane work
        entry({ lane: 'qa' }), // removed lane
        entry({ lane: undefined, laneMode: undefined }), // before lanes
      ],
      LANES,
    );
    const tests = rows.find((r) => r.key === 'tests')!;
    expect(tests.current).toEqual({ delivered: 5, reworked: 1 });
    expect(tests.earlierMode).toEqual({ delivered: 1, reworked: 0 });
    expect(rows.find((r) => r.key === 'qa')).toMatchObject({ removed: true, current: { delivered: 1, reworked: 0 } });
    expect(rows.find((r) => r.key === null)).toMatchObject({ current: { delivered: 1, reworked: 0 } });
    expect(rows.find((r) => r.key === 'feature')!.current.delivered).toBe(0);
  });

  it('filters by AI-Fit band at start', () => {
    const rows = laneRecords([...many(2), ...many(3, { aiFitBand: 'hybrid' })], LANES, 'hybrid');
    expect(rows.find((r) => r.key === 'tests')!.current.delivered).toBe(3);
  });

  it('track record text says when the sample is too small', () => {
    const rows = (k: number, extra: OutcomeEntry[] = []) => laneRecords([...many(k), ...extra], LANES).find((r) => r.key === 'tests');
    expect(trackRecordText(undefined)).toBe('No deliveries yet');
    expect(trackRecordText(rows(2))).toBe('2 delivered: too few to compare');
    expect(trackRecordText(rows(MIN_SAMPLE - 1, [entry({ reworkCount: 1 })]))).toBe('5 delivered, 20% rework');
    expect(trackRecordText(rows(0, [entry({ laneMode: 'edit' })]))).toBe('No deliveries yet (+1 before its mode changed)');
  });
});

describe('laneEvidence (a hint only)', () => {
  const base = { lanes: LANES, band: null, readiness: SAFE, truncated: false };

  it('ranks nothing below the sample size and says so', () => {
    const e = laneEvidence({ ...base, entries: [...many(4), ...many(9, { lane: 'feature', laneMode: 'plan-first' })] });
    expect(e.suggested).toBeNull();
    expect(e.text).toBe('Evidence: not enough delivered work to compare lanes yet (needs 5 per lane).');
    expect(e.perLane.tests).toBe('4 delivered: too few to compare');
  });

  it('ranks by first-time right, then volume, then admin order', () => {
    const entries = [
      ...many(5, { lane: 'feature', laneMode: 'plan-first' }),
      entry({ lane: 'feature', laneMode: 'plan-first', reworkCount: 1 }),
      ...many(5),
      ...many(5, { lane: 'ui', laneMode: 'plan-first' }),
    ];
    const e = laneEvidence({ ...base, entries });
    // tests and ui are both 100% with 5: tests comes first in the admin order.
    expect(e.suggested).toBe('tests');
    expect(e.text).toBe('Evidence: Tests lane, 5 delivered across all AI-Fit bands, 100% first-time right (UI: 5, 100%; Feature: 6, 83%).');
  });

  it('never suggests an autonomous lane the guard would block on a risky item', () => {
    const entries = [...many(8), ...many(5, { lane: 'feature', laneMode: 'plan-first', reworkCount: 1 }), ...many(5, { lane: 'ui', laneMode: 'plan-first' })];
    const e = laneEvidence({ ...base, entries, readiness: RISKY });
    expect(e.suggested).toBe('ui');
    expect(e.text).toContain('Autonomous lanes are left out: this work item is risky or unscored.');
    expect(laneEvidence({ ...base, entries, readiness: null }).suggested).toBe('ui');
  });

  it('prefers the item band and falls back to all bands, saying which', () => {
    const atAgent = [...many(5), ...many(5, { lane: 'docs', laneMode: 'autonomous-run', reworkCount: 1 })];
    expect(laneEvidence({ ...base, entries: atAgent, band: 'agent' }).text).toContain('5 delivered among Agent-ready work items');
    expect(laneEvidence({ ...base, entries: atAgent, band: 'hybrid' }).text).toContain('across all AI-Fit bands');
  });

  it('ignores history from another mode when ranking', () => {
    const entries = [...many(5, { laneMode: 'plan-first' }), ...many(5, { lane: 'docs', laneMode: 'autonomous-run' })];
    expect(laneEvidence({ ...base, entries }).suggested).toBeNull();
  });

  it('says when it is based on the latest 100 items', () => {
    expect(laneEvidence({ ...base, entries: [], truncated: true }).text).toMatch(/Based on the latest 100 delivered items\.$/);
  });
});

describe('the outcomes cache is per user', () => {
  it('keys by project and hashed account, never the raw account id', () => {
    expect(outcomesCacheKey('KAN', 'acc-1')).toBe(`KAN:${hashAccount('acc-1')}`);
    expect(outcomesCacheKey('KAN', 'acc-1')).not.toBe(outcomesCacheKey('KAN', 'acc-2'));
    expect(outcomesCacheKey('KAN', 'acc-1')).not.toContain('acc-1');
  });

  it('serves a user from cache for 5 minutes and never another user', async () => {
    clearOutcomesCache();
    let calls = 0;
    const load = async () => ++calls;
    expect(await cachedFor(outcomesCacheKey('KAN', 'a'), load, 0)).toBe(1);
    expect(await cachedFor(outcomesCacheKey('KAN', 'a'), load, 60_000)).toBe(1);
    expect(await cachedFor(outcomesCacheKey('KAN', 'b'), load, 60_000)).toBe(2);
    expect(await cachedFor(outcomesCacheKey('KAN', 'a'), load, 5 * 60_000 + 1)).toBe(3);
  });

  it('builds project clauses only from a key or numeric id', () => {
    expect(projectClause('KAN')).toBe('project = "KAN"');
    expect(projectClause('10000')).toBe('project = 10000');
    expect(() => projectClause('KAN" OR 1=1')).toThrow();
  });
});

describe('risky item in an autonomous lane: a warning, not a block', () => {
  const tests = LANES[1]!;
  const feature = LANES[0]!;

  it('warns for an autonomous lane with a sensitive domain or no score', () => {
    expect(laneRiskWarning(tests, RISKY)).toBe(
      'This work item touches payments. In an autonomous lane the agent works without stopping: make sure a person reviews it, or pick a supervised lane.',
    );
    expect(laneRiskWarning(tests, null)).toMatch(/^This work item has no AI-Fit score yet\./);
    expect(laneRiskWarning(tests, RISKY, 'human')).toBe('This work item touches payments. A person reviews it; the agent should stop and ask before changing these areas.');
    expect(laneRiskWarning(tests, RISKY, 'agent')).toMatch(/make sure a person reviews it/);
    expect(laneRiskWarning(tests, null, 'human')).toBe(
      'This work item has no AI-Fit score yet. A person reviews it; the agent should stop and ask before changing anything sensitive.',
    );
    expect(laneRiskWarning(tests, { capped: true, bandCapped: true, domains: [] }, 'human')).toMatch(/before changing anything sensitive\.$/);
    expect(laneRiskWarning(tests, { capped: true, bandCapped: true, domains: [] })).toMatch(/^AI-Fit capped this work item for risk\./);
  });

  it('does not warn for supervised lanes, no lane, or a clean item', () => {
    expect(laneRiskWarning(feature, RISKY)).toBeNull();
    expect(laneRiskWarning(null, RISKY)).toBeNull();
    expect(laneRiskWarning(tests, SAFE)).toBeNull();
  });

  it('finalize still passes with a human reviewer', () => {
    const input = { option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human', lane: 'tests' };
    expect(validateParams(input, S, { lanes: LANES, readiness: RISKY, seen: RISKY }).ok).toBe(true);
  });

  it('the board flags a routable risky decision, not a held one', () => {
    const risky = { bandCapped: false, isEmpty: false, criteria: [{ domains: ['payments'] }], gaps: [], score: 85, band: 'agent' };
    const row = (d: DecisionProperty) => toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': risky, 'next.taskpoker.decision': d } }, LANES);
    expect(row(decision()).riskWarning).toMatch(/touches payments\. A person reviews it;/);
    expect(row(decision({ reviewer: 'agent' })).riskWarning).toBeNull(); // blocked: the hold explains it
    expect(row(decision({ lane: 'feature', laneMode: 'plan-first' })).riskWarning).toBeNull();
  });
});
