import { describe, expect, it } from 'vitest';
import { countedScore, indexCurrent, scoreIndex, withIndex } from '../../src/aifit/score-index';

const r = { score: 72, band: 'hybrid' as const, gapCount: 2, projectedScore: 95 };

describe('score index (QA M3)', () => {
  it('copies the four JQL fields, none for an empty work item', () => {
    expect(scoreIndex(r)).toEqual({ score: 72, band: 'hybrid', gapCount: 2, projectedScore: 95 });
    expect(scoreIndex({ ...r, isEmpty: false })).toEqual(scoreIndex(r));
    expect(scoreIndex({ ...r, isEmpty: true })).toBeUndefined();
  });

  it('withIndex sets, refreshes or removes the copy', () => {
    expect(withIndex(r).index).toEqual(scoreIndex(r));
    expect(withIndex({ ...r, index: { score: 1, band: 'human' as const, gapCount: 0, projectedScore: 1 } }).index).toEqual(scoreIndex(r));
    const empty = withIndex({ ...r, isEmpty: true, index: scoreIndex(r) });
    expect('index' in empty).toBe(false);
  });

  it('indexCurrent: missing, stale or left on an empty item is not current', () => {
    expect(indexCurrent(withIndex(r))).toBe(true);
    expect(indexCurrent(r)).toBe(false);
    expect(indexCurrent({ ...withIndex(r), score: 80 })).toBe(false);
    expect(indexCurrent({ ...r, isEmpty: true })).toBe(true);
    expect(indexCurrent({ ...r, isEmpty: true, index: scoreIndex(r) })).toBe(false);
  });

  it('countedScore leaves empty items and missing results out', () => {
    expect(countedScore({ score: 52, isEmpty: true })).toBeNull();
    expect(countedScore({ score: 52 })).toBe(52);
    expect(countedScore(null)).toBeNull();
    expect(countedScore(undefined)).toBeNull();
  });
});
