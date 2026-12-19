import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, scoreIssue } from '../../src/aifit/engine';
import type { StoredResult } from '../../src/aifit/engine/types';
import type { DecisionProperty } from '../../src/poker/domain/property';
import { candidatesText, decisionText, groupOf, readinessText } from '../../src/rovo/format';
import { toRow } from '../../src/project/resolvers';
import { applyDraft } from '../../src/admin/resolvers';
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
  voteCount: 3,
  round: 1,
  decidedBy: 'acc',
  decidedAt: '2026-12-17T10:00:00.000Z',
  note: '',
  ...over,
});
const c = (readiness: StoredResult | null, d: DecisionProperty | null = null) => ({ key: 'TP-1', summary: 's', readiness, decision: d });

describe('Rovo grouping (spec delta §6)', () => {
  it('the team decision wins over the score', () => {
    expect(groupOf(c(tp14, decision()))).toBe('ready');
    expect(groupOf(c(perfect, decision({ option: 'human' })))).toBe('keepHuman');
    expect(groupOf(c(tp14, decision({ status: 'voting' })))).toBe('quickWin');
  });

  it('groups by score without a decision', () => {
    expect(groupOf(c(null))).toBe('unscored');
    expect(groupOf(c(perfect))).toBe('ready');
    expect(groupOf(c(tp14))).toBe('quickWin');
    expect(groupOf(c({ ...tp14, bandCapped: true }))).toBe('keepHuman');
    expect(groupOf(c({ ...tp14, band: 'human', projectedScore: 70 }))).toBe('needsWork');
    expect(groupOf(c({ ...tp14, projectedScore: 75 }))).toBe('needsWork');
  });

  it('a decided item already handed off is In delivery, not ready (board review)', () => {
    expect(groupOf({ ...c(tp14, decision()), handedOff: true })).toBe('inDelivery');
    expect(groupOf({ ...c(tp14, decision()), handedOff: false })).toBe('ready');
    // A human decision or an undecided item never counts as handed off.
    expect(groupOf({ ...c(tp14, decision({ option: 'human' })), handedOff: true })).toBe('keepHuman');
    expect(groupOf({ ...c(perfect), handedOff: true })).toBe('ready');
  });

  it('quick wins are Ready with gaps and at most two gaps away (board review)', () => {
    const gap = tp14.gaps[0]!;
    expect(groupOf(c({ ...tp14, gaps: [gap] }))).toBe('quickWin');
    expect(groupOf(c({ ...tp14, gaps: [gap, gap] }))).toBe('quickWin');
    expect(groupOf(c({ ...tp14, gaps: [gap, gap, gap], projectedScore: 100 }))).toBe('needsWork');
    // A Not ready item is never a quick win, however high its projection, and a low score is not "Keep human".
    expect(groupOf(c({ ...tp14, score: 52, band: 'human', gaps: [gap], projectedScore: 100 }))).toBe('needsWork');
  });

  it('describes decisions', () => {
    expect(decisionText(null)).toBe('no team decision yet');
    expect(decisionText(decision({ status: 'voting' }))).toBe('Task Poker vote in progress');
    expect(decisionText(decision())).toBe('team decided: Agent (M model, ≤ 200k tokens, 5 iterations, human review; 100% consensus)');
    expect(decisionText(decision({ option: 'hybrid', reviewer: 'agent', tokenBudget: 1_000_000 }))).toContain('≤ 1M tokens, 5 iterations, AI review');
    expect(decisionText(decision({ option: 'human' }))).toBe('team decided: Human (100% consensus)');
  });

  it('readiness text cites the score, gaps and projection', () => {
    const text = readinessText('TP-14', tp14);
    expect(text).toContain('TP-14: AI-Fit 72/100, Ready with gaps.');
    expect(text).toContain('Projected score after the fixes: 95.');
    expect(readinessText('TP-9', null)).toContain('has not scored');
  });

  it('candidates text groups items in a fixed order', () => {
    const text = candidatesText('TP', 'active sprint', [
      { key: 'TP-2', summary: 'Export', readiness: perfect, decision: null },
      { key: 'TP-14', summary: 'Registration', readiness: tp14, decision: null },
      { key: 'TP-3', summary: 'Unscored', readiness: null, decision: null },
    ]);
    expect(text.indexOf('Ready for an agent')).toBeLessThan(text.indexOf('Quick wins'));
    expect(text).toContain('- TP-14 "Registration": AI-Fit 72, 2 gap(s), projected 95; no team decision yet');
    expect(text).toContain('Not scored yet');
    expect(candidatesText('TP', 'active sprint', [])).toBe('No open work items found in TP (active sprint).');
  });
});

describe('project rows', () => {
  it('maps search results with properties', () => {
    const row = toRow({
      id: '10015',
      key: 'TP-14',
      fields: { summary: 'Registration', issuetype: { name: 'Story' }, status: { name: 'To Do' } },
      properties: { 'next.aifit.result': tp14, 'next.taskpoker.decision': decision() },
    });
    expect(row).toMatchObject({ score: 72, band: 'hybrid', gapCount: 2, projectedScore: 95, group: 'ready', decision: { option: 'agent' } });
    expect(toRow({ id: '1', key: 'TP-1' })).toMatchObject({ score: null, group: 'unscored', summary: '' });
    const handed = { id: '10015', key: 'TP-14', properties: { 'next.aifit.result': tp14, 'next.taskpoker.decision': decision() } };
    expect(toRow(handed, [], true).group).toBe('inDelivery');
  });
});

describe('admin settings draft', () => {
  it('keeps unknown values and clears optional fields', () => {
    const s = { ...DEFAULT_SETTINGS, storyPointsFieldId: 'customfield_1' };
    const next = applyDraft(s, { thresholds: { agent: 85, hybrid: 60 }, storyPointsFieldId: '' as unknown as undefined, designDomains: [' Figma.com ', ''] });
    expect(next.thresholds).toEqual({ agent: 85, hybrid: 60 });
    expect(next.storyPointsFieldId).toBeUndefined();
    expect(next.designDomains).toEqual(['figma.com']);
    expect(next.weights).toEqual(DEFAULT_SETTINGS.weights);
    expect(applyDraft(s, {}).storyPointsFieldId).toBe('customfield_1');
  });
});
