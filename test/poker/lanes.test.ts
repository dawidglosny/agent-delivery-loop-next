import { describe, expect, it } from 'vitest';
import { DEFAULT_LANES } from '../../src/aifit/engine/lanes';
import { aggregate, suggestLane } from '../../src/poker/domain/aggregate';
import { RISK_CAP_DOMAINS } from '../../src/aifit/engine/rubric';
import {
  isRoutable,
  LANE_GUARD_MIN_DOMAINS,
  laneGuard,
  laneStatus,
  toGuardReadiness,
  toLaneRef,
  type GuardReadiness,
  type LaneRef,
} from '../../src/poker/domain/lanes';
import { decisionLabel, statusLozenge, toProperty, type DecisionProperty } from '../../src/poker/domain/property';
import { buildDecision, newSession, reveal } from '../../src/poker/domain/session';
import { DEFAULT_POKER_SETTINGS as S, type Decision, type Reviewer, type Vote } from '../../src/poker/domain/types';
import { validateParams } from '../../src/poker/domain/validation';
import { decisionText, groupOf } from '../../src/rovo/format';
import { toRow } from '../../src/project/resolvers';
import { decisionLaneState } from '../../src/poker/domain/lanes';

const LANES: LaneRef[] = DEFAULT_LANES.map(toLaneRef); // feature (plan-first), tests (autonomous), ui (plan-first), docs (autonomous)
const SAFE: GuardReadiness = { capped: false, bandCapped: false, domains: [] };
const CAPPED: GuardReadiness = { capped: true, bandCapped: true, domains: ['payments'] };
// One sensitive domain, no AI-Fit band cap: the guard still triggers.
const ONE_DOMAIN: GuardReadiness = { capped: true, bandCapped: false, domains: ['payments'] };
const autonomous = { mode: 'autonomous-run' as const };
const supervised = { mode: 'plan-first' as const };

const agentInput = (lane: unknown, reviewer: Reviewer = 'human') => ({
  option: 'agent',
  modelTier: 'medium',
  tokenBudget: 200_000,
  iterationLimit: 5,
  reviewer,
  lane,
});

let n = 0;
const vote = (lane: string | null | undefined, option: Vote['option'] = 'agent', reviewer: Reviewer = 'human'): Vote => ({
  voterId: `v${n++}`,
  option,
  modelTier: option === 'human' ? null : 'medium',
  tokenBudget: option === 'human' ? 0 : 200_000,
  iterationLimit: option === 'human' ? 0 : 5,
  reviewer: option === 'human' ? null : reviewer,
  ...(lane === undefined ? {} : { lane }),
});

describe('toGuardReadiness', () => {
  it('treats missing and empty results as unknown (fail closed)', () => {
    expect(toGuardReadiness(null)).toBeNull();
    expect(toGuardReadiness(undefined)).toBeNull();
    expect(toGuardReadiness({ isEmpty: true, bandCapped: false, criteria: [] })).toBeNull();
  });

  it('triggers on the AI-Fit cap or on any one sensitive domain', () => {
    expect(LANE_GUARD_MIN_DOMAINS).toBe(1);
    expect(toGuardReadiness({ bandCapped: true, capDomains: ['payments'] })).toEqual({ capped: true, bandCapped: true, domains: ['payments'] });
    expect(toGuardReadiness({ bandCapped: false, criteria: [{ domains: ['auth', 'security', 'payments'] }, {}] })).toEqual({
      capped: true,
      bandCapped: false,
      domains: ['auth', 'security', 'payments'],
    });
    expect(toGuardReadiness({ bandCapped: false, criteria: [{ domains: ['payments'] }] })).toEqual(ONE_DOMAIN);
    expect(toGuardReadiness({ bandCapped: false })).toEqual(SAFE);
    expect(toGuardReadiness({ bandCapped: false, criteria: [{}, { domains: [] }] })).toEqual(SAFE);
    // A domain repeated across criteria counts once.
    expect(toGuardReadiness({ bandCapped: false, criteria: [{ domains: ['auth', 'auth'] }, { domains: ['auth'] }] })).toEqual({
      capped: true,
      bandCapped: false,
      domains: ['auth'],
    });
  });

  it('leaves the AI-Fit band cap at its own threshold', () => {
    expect(RISK_CAP_DOMAINS).toBe(3);
  });
});

describe('laneGuard (fail-closed rule)', () => {
  it('blocks a risk-capped item in an autonomous lane with AI review, naming both ways out', () => {
    const r = laneGuard({ option: 'agent', lane: autonomous, reviewer: 'agent', readiness: CAPPED });
    expect(r).toEqual({ ok: false, reason: 'Payments risk cap: an autonomous lane needs a human reviewer, or pick a supervised lane.' });
  });

  it('lets the same item through with a human reviewer or a supervised lane', () => {
    expect(laneGuard({ option: 'agent', lane: autonomous, reviewer: 'human', readiness: CAPPED }).ok).toBe(true);
    expect(laneGuard({ option: 'agent', lane: supervised, reviewer: 'agent', readiness: CAPPED }).ok).toBe(true);
  });

  it('blocks when there is no usable AI-Fit score', () => {
    const r = laneGuard({ option: 'agent', lane: autonomous, reviewer: 'agent', readiness: null });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/^No AI-Fit score/);
    // Empty work items read as null, so they are blocked too.
    expect(laneGuard({ option: 'agent', lane: autonomous, reviewer: 'agent', readiness: toGuardReadiness({ isEmpty: true, bandCapped: false }) }).ok).toBe(false);
  });

  it('applies to hybrid, never to human, and never without a lane', () => {
    expect(laneGuard({ option: 'hybrid', lane: autonomous, reviewer: 'agent', readiness: CAPPED }).ok).toBe(false);
    expect(laneGuard({ option: 'human', lane: null, reviewer: null, readiness: null }).ok).toBe(true);
    expect(laneGuard({ option: 'human', lane: autonomous, reviewer: 'agent', readiness: CAPPED }).ok).toBe(true);
    expect(laneGuard({ option: 'agent', lane: null, reviewer: 'agent', readiness: null }).ok).toBe(true);
  });

  it('passes an item with no sensitive domains and names several domains', () => {
    expect(laneGuard({ option: 'agent', lane: autonomous, reviewer: 'agent', readiness: SAFE }).ok).toBe(true);
    const r = laneGuard({ option: 'agent', lane: autonomous, reviewer: 'agent', readiness: { capped: true, bandCapped: true, domains: ['auth', 'payments', 'auth'] } });
    expect(!r.ok && r.reason).toMatch(/^Auth and payments risk cap:/);
    const bare = laneGuard({ option: 'agent', lane: autonomous, reviewer: 'agent', readiness: { capped: true, bandCapped: true, domains: [] } });
    expect(!bare.ok && bare.reason).toMatch(/^Risk cap:/);
  });

  it('blocks one sensitive domain without an AI-Fit cap, and says "risk", not "risk cap"', () => {
    const r = laneGuard({ option: 'agent', lane: autonomous, reviewer: 'agent', readiness: ONE_DOMAIN });
    expect(r).toEqual({ ok: false, reason: 'Payments risk: an autonomous lane needs a human reviewer, or pick a supervised lane.' });
    expect(laneGuard({ option: 'agent', lane: autonomous, reviewer: 'human', readiness: ONE_DOMAIN }).ok).toBe(true);
    expect(laneGuard({ option: 'agent', lane: supervised, reviewer: 'agent', readiness: ONE_DOMAIN }).ok).toBe(true);
  });
});

describe('validateParams with lanes', () => {
  const ctx = { lanes: LANES, readiness: SAFE };

  it('needs an existing lane for agent and hybrid when lanes are defined', () => {
    expect(validateParams(agentInput(undefined), S, ctx)).toMatchObject({ ok: false, error: { field: 'lane', message: 'Choose a lane.' } });
    expect(validateParams(agentInput(''), S, ctx)).toMatchObject({ ok: false, error: { field: 'lane' } });
    expect(validateParams(agentInput('qa'), S, ctx)).toMatchObject({ ok: false, error: { field: 'lane', message: 'This lane no longer exists. Pick another.' } });
    expect(validateParams(agentInput('tests'), S, ctx)).toMatchObject({ ok: true, value: { lane: 'tests', laneMode: 'autonomous-run' } });
    expect(validateParams({ ...agentInput('feature'), option: 'hybrid' }, S, ctx)).toMatchObject({ ok: true, value: { lane: 'feature', laneMode: 'plan-first' } });
  });

  it('allows no lane when the admin has none, but rejects a made-up one', () => {
    const none = { lanes: [], readiness: SAFE };
    expect(validateParams(agentInput(undefined), S, none)).toMatchObject({ ok: true, value: { lane: null, laneMode: null } });
    expect(validateParams(agentInput('tests'), S, none)).toMatchObject({ ok: false, error: { field: 'lane' } });
  });

  it('drops the lane for human, with or without one in the input', () => {
    expect(validateParams({ option: 'human', lane: 'tests' }, S, ctx)).toMatchObject({ ok: true, value: { lane: null, laneMode: null } });
    expect(validateParams({ option: 'human' }, S, { lanes: LANES, readiness: null })).toMatchObject({ ok: true, value: { lane: null } });
  });

  it('runs the risk guard and reports it on the reviewer field', () => {
    const capped = { lanes: LANES, readiness: CAPPED };
    expect(validateParams(agentInput('tests', 'agent'), S, capped)).toMatchObject({ ok: false, error: { field: 'reviewer', code: 'VALIDATION' } });
    expect(validateParams(agentInput('tests', 'human'), S, capped).ok).toBe(true);
    expect(validateParams(agentInput('feature', 'agent'), S, capped).ok).toBe(true);
    expect(validateParams(agentInput('tests', 'agent'), S, { lanes: LANES, readiness: null }).ok).toBe(false);
  });
});

describe('suggested lane', () => {
  it('is the most voted lane', () => {
    const r = aggregate([vote('tests'), vote('tests'), vote('feature')], S, LANES, SAFE);
    expect(r.suggested.lane).toBe('tests');
  });

  it('breaks a tie towards a supervised lane, then the admin order', () => {
    expect(aggregate([vote('docs'), vote('ui')], S, LANES, SAFE).suggested.lane).toBe('ui');
    expect(aggregate([vote('ui'), vote('feature')], S, LANES, SAFE).suggested.lane).toBe('feature');
  });

  it('falls back to a supervised voted lane when the top lane fails the guard', () => {
    const votes = [vote('tests', 'agent', 'agent'), vote('tests', 'agent', 'agent'), vote('feature', 'agent', 'agent')];
    expect(aggregate(votes, S, LANES, CAPPED).suggested.lane).toBe('feature');
    expect(aggregate(votes.slice(0, 2), S, LANES, CAPPED).suggested.lane).toBeNull();
  });

  it('ignores votes cast before lanes existed and lanes that were removed', () => {
    expect(aggregate([vote(undefined), vote(null)], S, LANES, SAFE).suggested.lane).toBeNull();
    expect(aggregate([vote('qa'), vote('qa'), vote('docs')], S, LANES, SAFE).suggested.lane).toBe('docs');
    expect(aggregate([vote('tests')], S).suggested.lane).toBeNull(); // no lanes configured
  });

  it('checks a hybrid winner with the guard too', () => {
    expect(suggestLane([vote('tests', 'hybrid', 'agent')], 'hybrid', 'agent', LANES, CAPPED)).toBeNull();
  });

  it('is part of the revealed result', () => {
    const s = newSession({ id: 's', issueId: '1', projectId: '1', facilitatorId: 'a', participantIds: [], now: '2026-12-18T10:00:00.000Z' });
    const r = reveal(s, [vote('docs')], S, '2026-12-18T10:01:00.000Z', { lanes: LANES, readiness: SAFE });
    expect(r.ok && r.value.result?.suggested.lane).toBe('docs');
  });
});

describe('lane in the stored decision', () => {
  const decision = (over: Partial<Decision> = {}): Decision => ({
    option: 'agent',
    modelTier: 'medium',
    tokenBudget: 200_000,
    iterationLimit: 5,
    reviewer: 'human',
    note: '',
    consensusPct: 100,
    voteCount: 1,
    round: 1,
    decidedBy: 'a',
    decidedAt: '2026-12-18T10:00:00.000Z',
    ...over,
  });

  it('writes lane and laneMode, and clears them for human', () => {
    expect(toProperty(decision({ lane: 'tests', laneMode: 'autonomous-run' }))).toMatchObject({ lane: 'tests', laneMode: 'autonomous-run' });
    expect(toProperty(decision({ option: 'human', lane: 'tests', laneMode: 'autonomous-run' }))).toMatchObject({ lane: null, laneMode: null });
    expect(toProperty(decision())).toMatchObject({ lane: null, laneMode: null });
  });

  it('buildDecision carries the validated lane', () => {
    const s = newSession({ id: 's', issueId: '1', projectId: '1', facilitatorId: 'a', participantIds: [], now: '2026-12-18T10:00:00.000Z' });
    const p = validateParams(agentInput('feature'), S, { lanes: LANES, readiness: SAFE });
    if (!p.ok) throw new Error();
    expect(buildDecision(s, p.value, '', 'a', '2026-12-18T10:00:00.000Z')).toMatchObject({ lane: 'feature', laneMode: 'plan-first' });
  });

  it('labels show the lane key', () => {
    expect(decisionLabel({ option: 'agent', modelTier: 'medium', reviewer: 'human', lane: 'tests' })).toBe('Agent · tests · M · Human review');
    expect(decisionLabel({ option: 'agent', modelTier: 'medium', reviewer: 'human' })).toBe('Agent · M · Human review');
    expect(decisionLabel({ option: 'agent', modelTier: 'medium', reviewer: 'human', lane: 'tests' }, true, 'Tests')).toBe('Agent · Tests · M · Human review');
    expect(statusLozenge('DECIDED', undefined, { option: 'hybrid', modelTier: 'large', reviewer: 'human', lane: 'ui' }).label).toBe('Hybrid · ui · L');
  });

  it('Rovo text names the lane when there is one', () => {
    const p = toProperty(decision({ lane: 'tests', laneMode: 'autonomous-run' })) as DecisionProperty;
    expect(decisionText(p)).toContain('tests lane');
    expect(decisionText(toProperty(decision()))).not.toContain('lane');
  });
});

describe('laneStatus', () => {
  const d = (over: Partial<Pick<DecisionProperty, 'option' | 'reviewer' | 'lane' | 'laneMode'>> = {}) => ({
    option: 'agent' as const,
    reviewer: 'human' as Reviewer | null,
    lane: 'tests' as string | null,
    laneMode: 'autonomous-run' as DecisionProperty['laneMode'],
    ...over,
  });

  it('none for human decisions, decisions without a lane and old properties', () => {
    expect(laneStatus(d({ option: 'human', reviewer: null }), LANES, SAFE).status).toBe('none');
    expect(laneStatus(d({ lane: null, laneMode: null }), LANES, SAFE).status).toBe('none');
    expect(laneStatus({ option: 'agent', reviewer: 'human' }, LANES, SAFE).status).toBe('none');
  });

  it('ok when the lane still exists unchanged and the guard passes', () => {
    expect(laneStatus(d(), LANES, SAFE)).toMatchObject({ status: 'ok', reason: null, lane: { key: 'tests' } });
  });

  it('unknown when the lane was removed', () => {
    const r = laneStatus(d(), LANES.filter((l) => l.key !== 'tests'), SAFE);
    expect(r).toMatchObject({ status: 'unknown', lane: null });
    expect(r.reason).toContain('"tests" no longer exists');
  });

  it('changed when the mode differs from the snapshot, including a lane re-added under the same key', () => {
    const switched = LANES.map((l) => (l.key === 'feature' ? { ...l, mode: 'autonomous-run' as const } : l));
    const r = laneStatus(d({ lane: 'feature', laneMode: 'plan-first', reviewer: 'agent' }), switched, CAPPED);
    expect(r.status).toBe('changed');
    expect(r.reason).toContain('Re-decide');
    // A lane without a snapshot cannot be compared: fail closed.
    expect(laneStatus(d({ laneMode: undefined }), LANES, SAFE).status).toBe('changed');
  });

  it('blocked when the guard fails on current data', () => {
    expect(laneStatus(d({ reviewer: 'agent' }), LANES, CAPPED)).toMatchObject({ status: 'blocked', reason: expect.stringMatching(/risk cap/) });
    expect(laneStatus(d({ reviewer: 'agent' }), LANES, null).status).toBe('blocked');
  });

  it('a stored decision becomes blocked when a rescore finds one sensitive domain', () => {
    const decided = d({ reviewer: 'agent' });
    expect(laneStatus(decided, LANES, SAFE).status).toBe('ok');
    const rescored = toGuardReadiness({ bandCapped: false, criteria: [{ domains: ['payments'] }] });
    expect(laneStatus(decided, LANES, rescored)).toEqual({
      status: 'blocked',
      lane: LANES[1],
      reason: 'Payments risk: an autonomous lane needs a human reviewer, or pick a supervised lane.',
    });
  });

  it('only ok and none are routable', () => {
    expect(['none', 'ok', 'unknown', 'changed', 'blocked'].filter((s) => isRoutable(s as never))).toEqual(['none', 'ok']);
  });
});

describe('lanes on the board and in Rovo', () => {
  const prop = (over: Partial<DecisionProperty> = {}): DecisionProperty => ({
    schemaVersion: 1,
    status: 'decided',
    option: 'agent',
    modelTier: 'medium',
    tokenBudget: 200_000,
    iterationLimit: 5,
    reviewer: 'agent',
    lane: 'tests',
    laneMode: 'autonomous-run',
    consensusPct: 100,
    voteCount: 1,
    round: 1,
    decidedBy: 'a',
    decidedAt: '2026-12-18T10:00:00.000Z',
    note: '',
    ...over,
  });
  const scored = {
    bandCapped: false,
    isEmpty: false,
    criteria: [],
    gaps: [],
    score: 85,
    band: 'agent',
    gapCount: 0,
    projectedScore: 85,
    index: { score: 85, band: 'agent', gapCount: 0, projectedScore: 85 },
  } as never;
  const capped = { bandCapped: true, isEmpty: false, criteria: [{ domains: ['payments'] }], gaps: [], score: 70, band: 'hybrid', projectedScore: 70 } as never;

  it('decisionLaneState only reads decided decisions', () => {
    expect(decisionLaneState(null, LANES, scored)).toBeNull();
    expect(decisionLaneState(prop({ status: 'voting' }), LANES, scored)).toBeNull();
    expect(decisionLaneState(prop(), LANES, scored)?.status).toBe('ok');
    expect(decisionLaneState(prop(), LANES, capped)?.status).toBe('blocked');
  });

  it('a decision that is not routable is not "ready for an agent"', () => {
    const c = (decision: DecisionProperty, readiness: unknown) => ({
      key: 'KAN-1',
      summary: '',
      readiness: readiness as never,
      decision,
      laneState: decisionLaneState(decision, LANES, readiness as never),
    });
    expect(groupOf(c(prop(), scored))).toBe('ready');
    expect(groupOf(c(prop(), capped))).toBe('needsWork');
    expect(groupOf(c(prop({ lane: 'qa' }), scored))).toBe('needsWork');
    expect(groupOf(c(prop({ option: 'human', lane: null, laneMode: null, reviewer: null }), capped))).toBe('keepHuman');
  });

  it('Rovo says why a decision is on hold', () => {
    const d = prop();
    expect(decisionText(d, decisionLaneState(d, LANES, capped))).toMatch(/Not ready to hand off: Payments risk cap/);
    expect(decisionText(d, decisionLaneState(d, LANES, scored))).not.toContain('Not ready');
  });

  it('the board row carries the lane name and the hold reason', () => {
    const row = toRow({ id: '1', key: 'KAN-1', properties: { 'next.taskpoker.decision': prop({ lane: 'qa' }), 'next.aifit.result': scored } }, LANES);
    expect(row.decision?.lane).toBe('qa');
    expect(row.laneState).toMatchObject({ status: 'unknown', name: null });
    expect(row.group).toBe('needsWork');
    const ok = toRow({ id: '1', key: 'KAN-1', properties: { 'next.taskpoker.decision': prop(), 'next.aifit.result': scored } }, LANES);
    expect(ok.laneState).toMatchObject({ status: 'ok', name: 'Tests', reason: null });
    expect(toRow({ id: '2', key: 'KAN-2' }).laneState).toBeNull();
  });

  it('the board row marks a score from an older rubric (QA M7)', () => {
    const v = (rubricVersion: number) => ({ ...(scored as object), rubricVersion }) as never;
    expect(toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': v(1006) } }, [], false, 1007).stale).toBe(true);
    expect(toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': v(1007) } }, [], false, 1007).stale).toBe(false);
    expect(toRow({ id: '1', key: 'KAN-1' }, [], false, 1007).stale).toBe(false);
  });

  it('an empty work item shows no score, needs no scoring and stays out of the average (QA M3)', () => {
    const empty = { ...(scored as object), isEmpty: true, score: 52, band: 'human', index: undefined } as never;
    const row = toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': empty } }, [], false, 1007);
    expect(row).toMatchObject({ score: null, band: null, projectedScore: null, empty: true, group: 'needsWork' });
    // Re-scored with the current rubric and no JQL copy: not outdated.
    expect(toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': { ...(empty as object), rubricVersion: 1007 } } }, [], false, 1007).stale).toBe(false);
  });

  it('a score saved before its JQL copy is outdated until re-scored (QA M3)', () => {
    const old = { ...(scored as object), rubricVersion: 1007, index: undefined } as never;
    expect(toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': old } }, [], false, 1007).stale).toBe(true);
    const leftOnEmpty = { ...(scored as object), rubricVersion: 1007, isEmpty: true } as never;
    expect(toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': leftOnEmpty } }, [], false, 1007).stale).toBe(true);
  });

  it('the board row says why the band is capped', () => {
    const twice = { ...(capped as object), criteria: [{ domains: ['payments'] }, { domains: ['payments', 'auth'] }] } as never;
    expect(toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': twice } }).capDomains).toEqual(['payments', 'auth']);
    expect(toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': scored } }).capDomains).toEqual([]);
  });
});
