import { describe, expect, it } from 'vitest';
import { validateParams } from '../../src/poker/domain/validation';
import { DEFAULT_POKER_SETTINGS as S } from '../../src/poker/domain/types';
import type { LaneRef } from '../../src/poker/domain/lanes';

const lanes: LaneRef[] = [{ key: 'docs', name: 'Docs', implementer: 'claude-code', mode: 'supervised', scope: [], gateCount: 2 }] as unknown as LaneRef[];
const agent = { option: 'agent', modelTier: 'medium', tokenBudget: 200_000, iterationLimit: 5, reviewer: 'human' };

describe('the lane is optional in a vote, not in a decision', () => {
  it('a vote may leave the lane out', () => {
    expect(validateParams(agent, S, { lanes, readiness: null, laneOptional: true })).toMatchObject({ ok: true, value: { lane: null, laneMode: null } });
  });
  it('a decision still needs a lane when lanes are configured', () => {
    expect(validateParams(agent, S, { lanes, readiness: null })).toMatchObject({ ok: false, error: { field: 'lane' } });
  });
  it('a lane given in a vote must still exist', () => {
    expect(validateParams({ ...agent, lane: 'gone' }, S, { lanes, readiness: null, laneOptional: true })).toMatchObject({ ok: false, error: { field: 'lane' } });
  });
});
