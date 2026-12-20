import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, scoreIssue } from '../../src/aifit/engine';
import type { StoredResult } from '../../src/aifit/engine/types';
import type { DecisionProperty } from '../../src/poker/domain/property';
import { candidatesText, decisionText, groupOf, MAX_CANDIDATES, readinessText } from '../../src/rovo/format';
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

  it('an open blocker keeps an item off "ready" until the blocking work is done (M6)', () => {
    const blocked = { ...perfect, gaps: [{ id: 'C4.1' as const, missing: 10, action: null, params: { keys: ['KAN-28'] } }] };
    expect(groupOf(c(blocked, decision()))).toBe('needsWork');
    expect(groupOf(c(blocked))).toBe('needsWork');
    // Already handed off: delivery tracks it, the blocker does not move it back.
    expect(groupOf({ ...c(blocked, decision()), handedOff: true })).toBe('inDelivery');
    // A human decision stays human.
    expect(groupOf(c(blocked, decision({ option: 'human' })))).toBe('keepHuman');
    const text = candidatesText('KAN', 'open', [{ ...c(blocked, decision()), key: 'KAN-9' }]);
    expect(text).toContain('blocked by KAN-28 (open): finish the blocking work before handing off');
    expect(candidatesText('KAN', 'open', [{ ...c(blocked, decision()), handedOff: true }])).not.toContain('blocked by');
  });

  it('an empty work item needs a description, not a score (QA M3)', () => {
    const empty = { ...perfect, isEmpty: true };
    expect(groupOf(c(empty))).toBe('needsWork');
    expect(readinessText('KAN-1', empty)).toBe('KAN-1: no description and no acceptance criteria, so AI-Fit does not score it. Add both, then ask again.');
    const text = candidatesText('KAN', 'open', [{ ...c(empty), key: 'KAN-2' }]);
    expect(text).toContain('KAN-2 "s": no description, not scored');
    expect(text).not.toContain('AI-Fit 100');
  });

  it('quick wins are Ready with gaps and at most two gaps away (board review)', () => {
    const gap = tp14.gaps[0]!;
    expect(groupOf(c({ ...tp14, gaps: [gap] }))).toBe('quickWin');
    expect(groupOf(c({ ...tp14, gaps: [gap, gap] }))).toBe('quickWin');
    expect(groupOf(c({ ...tp14, gaps: [gap, gap, gap], projectedScore: 100 }))).toBe('needsWork');
    // A Not ready item is never a quick win, however high its projection, and a low score is not "Human-led".
    expect(groupOf(c({ ...tp14, score: 52, band: 'human', gaps: [gap], projectedScore: 100 }))).toBe('needsWork');
  });

  it('describes decisions', () => {
    expect(decisionText(null)).toBe('no team decision yet');
    expect(decisionText(decision({ status: 'voting' }))).toBe('Task Poker vote in progress');
    expect(decisionText(decision())).toBe('team decided: Agent (Medium model tier, ≤ 200k tokens, 5 iterations, human review; 100% consensus)');
    expect(decisionText(decision({ option: 'hybrid', reviewer: 'agent', tokenBudget: 1_000_000 }))).toContain('≤ 1M tokens, 5 iterations, AI review');
    expect(decisionText(decision({ option: 'human' }))).toBe('team decided: Human (100% consensus)');
  });

  it('names the lane from settings, falling back to its stored key', () => {
    const d = decision({ lane: 'tests' });
    const lane = { key: 'tests', name: 'Tests', implementer: 'claude-code' as const, mode: 'autonomous-run' as const, scope: [] as string[], gateCount: 2, kind: 'tests' as const };
    expect(decisionText(d, { status: 'ok', lane, reason: null })).toContain('Agent, Tests lane (');
    expect(decisionText(d)).toContain('Agent, tests lane (');
  });

  it('readiness text cites the score, gaps and projection', () => {
    const text = readinessText('TP-14', tp14);
    expect(text).toContain('TP-14: AI-Fit 72/100, Ready with gaps.');
    expect(text).toContain('Projected score after the fixes: 95.');
    expect(readinessText('TP-9', null)).toContain('has not scored');
    // The same vX.Y the AI-Fit panel shows, never the raw stored number (e.g. 1008).
    expect(text).toMatch(/rubric v\d+\.\d+\.$/m);
    expect(text).toContain('Scored 2026-12-17, rubric');
  });

  it('candidates text groups items in a fixed order', () => {
    const text = candidatesText('TP', 'active sprint', [
      { key: 'TP-2', summary: 'Export', readiness: perfect, decision: null },
      { key: 'TP-14', summary: 'Registration', readiness: tp14, decision: null },
      { key: 'TP-3', summary: 'Unscored', readiness: null, decision: null },
    ]);
    expect(text.indexOf('Ready for an agent')).toBeLessThan(text.indexOf('Quick wins'));
    expect(text).toContain('- TP-14 "Registration": AI-Fit 72, 2 gaps, projected 95; no team decision yet');
    expect(text).toContain('Not scored yet');
    expect(candidatesText('TP', 'active sprint', [])).toBe('No open work items found in TP (active sprint).');
  });

  it('says when the list may be cut at the search limit', () => {
    const many = Array.from({ length: MAX_CANDIDATES }, (_, i) => ({ key: `TP-${i + 1}`, summary: 'x', readiness: null, decision: null }));
    expect(candidatesText('TP', 'all open work items', many)).toMatch(/^Showing the first 50 open work items in TP .*there may be more\./);
    expect(candidatesText('TP', 'all open work items', many.slice(1))).toMatch(/^49 open work items in TP/);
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
