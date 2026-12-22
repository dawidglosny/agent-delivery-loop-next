import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, isApplicable, scoreIssue } from '../../src/aifit/engine';
import type { StoredResult } from '../../src/aifit/engine/types';
import type { DecisionProperty } from '../../src/poker/domain/property';
import type { Group } from '../../src/rovo/format';
import { GROUP_ORDER, isListed, nextStep, readIntroState, showIntro, sortRows, stepsOpen, topGap } from '../../src/project/domain';
import { toRow } from '../../src/project/resolvers';
import * as F from '../aifit/fixtures';

const stored = (r: ReturnType<typeof scoreIssue>): StoredResult => ({ ...r, scoredAt: '2026-12-17T10:00:00.000Z' });
const tp14 = stored(scoreIssue(F.F01, DEFAULT_SETTINGS)); // 72, hybrid, projected 95
const perfect = stored(scoreIssue(F.F02, DEFAULT_SETTINGS)); // 100, agent
const decision = (over: Partial<DecisionProperty> = {}): DecisionProperty => ({
  schemaVersion: 1,
  status: 'decided',
  option: 'agent',
  modelTier: 'medium',
  tokenBudget: 200_000,
  iterationLimit: 5,
  reviewer: 'human',
  consensusPct: 100,
  voteCount: 1,
  round: 1,
  decidedBy: 'acc',
  decidedAt: '2026-12-17T10:00:00.000Z',
  note: '',
  ...over,
});
const blocked = (r: StoredResult, ...keys: string[]): StoredResult => ({ ...r, gaps: [...r.gaps, { id: 'C4.1', missing: 10, action: null, params: { keys } }] });
const step = (readiness: StoredResult | null, d: DecisionProperty | null = null, over: Partial<Parameters<typeof nextStep>[0]> = {}) =>
  nextStep({ readiness, decision: d, laneState: null, handedOff: false, ...over });

describe('nextStep: one thing a person does next', () => {
  it('without a decision, follows the score', () => {
    expect(step(null)).toBe('Score it');
    expect(step({ ...tp14, isEmpty: true })).toBe('Add a description and acceptance criteria');
    expect(step(perfect)).toBe('Decide in Task Poker');
    expect(step(tp14)).toBe(`Fix ${tp14.gaps.length} gaps`);
    expect(step({ ...tp14, gaps: tp14.gaps.slice(0, 1) })).toBe('Fix 1 gap');
    expect(step({ ...tp14, gaps: [] })).toBe('Decide in Task Poker');
    expect(step({ ...tp14, bandCapped: true })).toBe('Decide in Task Poker (human review)');
  });

  it('a blocker comes before the score, and is named', () => {
    expect(step(blocked(perfect, 'KAN-6'))).toBe('Finish KAN-6 first');
    expect(step(blocked(tp14, 'KAN-6', 'KAN-7', 'KAN-8'))).toBe('Finish KAN-6, KAN-7 and KAN-8 first');
  });

  it('the team decision wins over the score', () => {
    expect(step(tp14, decision({ status: 'voting' }))).toBe('Finish the vote in Task Poker');
    expect(step(perfect, decision({ option: 'human' }))).toBe('Plan it for a person');
    expect(step(perfect, decision(), { laneState: { status: 'blocked' } })).toBe('Re-decide in Task Poker');
    expect(step(perfect, decision(), { handedOff: true })).toBe('Follow it on Agent work');
    expect(step(blocked(perfect, 'KAN-6'), decision())).toBe('Finish KAN-6 first');
    expect(step(null, decision())).toBe('Hand off with the brief');
    expect(step(perfect, decision(), { laneState: { status: 'ok' } })).toBe('Hand off with the brief');
  });
});

describe('topGap', () => {
  it('names the gap worth the most points and counts the rest', () => {
    const g = topGap(tp14)!;
    const max = Math.max(...tp14.gaps.map((x) => x.missing));
    expect(g.more).toBe(tp14.gaps.length - 1);
    expect(g.title.length).toBeGreaterThan(0);
    expect(tp14.gaps.find((x) => x.missing === max)).toBeDefined();
  });
  it('the first of equal gaps wins', () => {
    const two = { ...tp14, gaps: [{ id: 'C2.3', missing: 5, action: null }, { id: 'C1.2', missing: 5, action: 'addCriteria' }] } as StoredResult;
    expect(topGap(two)).toEqual({ title: 'Scope boundary missing', more: 1 });
  });
  it('is null without a score, for an empty item, or with no gaps', () => {
    expect(topGap(null)).toBeNull();
    expect(topGap({ ...tp14, isEmpty: true })).toBeNull();
    expect(topGap(perfect)).toBeNull();
  });
});

describe('sortRows', () => {
  const r = (key: string, group: Group, projectedScore: number | null, score: number | null) => ({ key, group, projectedScore, score });
  it('by group, then projected score, then score (none last), then key in number order', () => {
    const out = sortRows([
      r('KAN-1', 'keepHuman', 100, 100),
      r('KAN-2', 'needsWork', 80, 50),
      r('KAN-3', 'needsWork', 95, 60),
      r('KAN-4', 'ready', 100, 93),
      r('KAN-5', 'unscored', null, null),
      r('KAN-6', 'needsWork', 95, 70),
      r('KAN-10', 'quickWin', 95, 75),
      r('KAN-9', 'quickWin', 95, 75),
      r('KAN-7', 'inDelivery', 100, 100),
      r('KAN-8', 'needsWork', null, null),
    ]).map((x) => x.key);
    expect(out).toEqual(['KAN-4', 'KAN-9', 'KAN-10', 'KAN-6', 'KAN-3', 'KAN-2', 'KAN-8', 'KAN-5', 'KAN-1', 'KAN-7']);
  });
  it('has an order for every group and does not change the input', () => {
    expect(Object.keys(GROUP_ORDER).sort()).toEqual(['inDelivery', 'keepHuman', 'needsWork', 'quickWin', 'ready', 'unscored']);
    const input = [r('KAN-2', 'unscored', null, null), r('KAN-1', 'ready', 90, 90)];
    sortRows(input);
    expect(input[0]!.key).toBe('KAN-2');
  });
});

describe('a work type AI-Fit does not score (Epic)', () => {
  it('is left off the list unless the team decided on it', () => {
    const epic = isApplicable('Epic', DEFAULT_SETTINGS);
    expect(epic).toBe(false);
    expect(isListed(epic, null)).toBe(false);
    expect(isListed(epic, decision({ option: 'human' }))).toBe(true);
    expect(isListed(true, null)).toBe(true);
  });
  it('a listed row says whether its type is scored, so scoring never queues it', () => {
    const issue = { id: '1', key: 'KAN-37', fields: { summary: 'Epic', issuetype: { name: 'Epic' } } };
    expect(toRow(issue, [], false, null, false)).toMatchObject({ scoredType: false, next: 'Score it', topGap: null });
    expect(toRow(issue).scoredType).toBe(true);
  });
});

describe('toRow carries the next step and the top gap', () => {
  it('from the stored result and decision', () => {
    const row = toRow({ id: '1', key: 'KAN-1', properties: { 'next.aifit.result': tp14 } });
    expect(row.next).toBe(`Fix ${tp14.gaps.length} gaps`);
    expect(row.topGap).toEqual(topGap(tp14));
  });
});

describe('showIntro', () => {
  it('is open until the person hides it', () => {
    expect(showIntro(false, 5)).toBe(true);
    expect(showIntro(true, 5)).toBe(false);
  });

  it('stays open on an empty board, even when hidden', () => {
    expect(showIntro(true, 0)).toBe(true);
  });
});

describe('stepsOpen', () => {
  it('opens the steps on the first visit and on an empty board only', () => {
    expect(stepsOpen(false, 5)).toBe(true);
    expect(stepsOpen(true, 5)).toBe(false);
    expect(stepsOpen(true, 0)).toBe(true);
  });
});

describe('readIntroState', () => {
  it('reads the v1 shape, with only hidden, as not seen', () => {
    expect(readIntroState({ hidden: true })).toEqual({ hidden: true, seen: false });
  });

  it('reads the current shape', () => {
    expect(readIntroState({ hidden: false, seen: true })).toEqual({ hidden: false, seen: true });
  });

  it('reads nothing or a malformed value as not hidden and not seen', () => {
    expect(readIntroState(undefined)).toEqual({ hidden: false, seen: false });
    expect(readIntroState('x')).toEqual({ hidden: false, seen: false });
    expect(readIntroState({ hidden: 'yes', seen: 1 })).toEqual({ hidden: false, seen: false });
  });
});
