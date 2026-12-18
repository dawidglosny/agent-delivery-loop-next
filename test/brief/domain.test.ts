import { describe, expect, it } from 'vitest';
import { buildBrief, descriptionText, type BriefInput } from '../../src/brief/domain';
import { extractAdf } from '../../src/aifit/engine/adf';
import type { AdfNode, StoredResult } from '../../src/aifit/engine/types';
import type { DecisionProperty } from '../../src/poker/domain/property';
import { DEFAULT_LANES } from '../../src/aifit/engine/lanes';
import { toLaneRef } from '../../src/poker/domain/lanes';

const t = (text: string) => ({ type: 'text', text });
const doc = {
  type: 'doc',
  version: 1,
  content: [
    { type: 'paragraph', content: [t('Retry the export when storage returns 503.')] },
    { type: 'heading', attrs: { level: 3 }, content: [t('Acceptance criteria')] },
    {
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [t('Given a 503, when exporting, then retry 3 times')] }] },
      ],
    },
  ],
} as unknown as AdfNode;

const decision = (over: Partial<DecisionProperty> = {}): DecisionProperty => ({
  schemaVersion: 1,
  status: 'decided',
  option: 'agent',
  modelTier: 'medium',
  tokenBudget: 200000,
  iterationLimit: 5,
  reviewer: 'human',
  consensusPct: 100,
  voteCount: 3,
  round: 1,
  decidedBy: 'acc-1',
  decidedAt: '2026-12-18T08:00:00.000Z',
  note: 'Use the existing backoff helper',
  ...over,
});

const readiness = {
  score: 85,
  band: 'hybrid',
  bandCapped: true,
  criteria: [{ id: 'C5', points: 5, max: 20, failed: [], domains: ['payments'] }],
  gaps: [{ id: 'C3.4', missing: 3, action: 'linkDesign' }],
} as unknown as StoredResult;

const input = (over: Partial<BriefInput> = {}): BriefInput => ({
  key: 'KAN-6',
  summary: 'Retry the nightly export',
  description: extractAdf(doc),
  acField: null,
  decision: decision(),
  readiness,
  blockers: [{ key: 'KAN-5', done: false }],
  links: ['https://figma.com/file/abc'],
  ...over,
});

describe('buildBrief', () => {
  it('needs a final, non-human decision', () => {
    expect(buildBrief(input({ decision: null }))).toMatchObject({ ok: false, reason: 'NO_DECISION' });
    expect(buildBrief(input({ decision: decision({ status: 'voting' }) }))).toMatchObject({ ok: false, reason: 'NO_DECISION' });
    expect(buildBrief(input({ decision: decision({ option: 'human' }) }))).toMatchObject({ ok: false, reason: 'HUMAN' });
  });

  it('carries the decision, task, context, risk and working agreement', () => {
    const b = buildBrief(input());
    if (!b.ok) throw new Error('expected a brief');
    expect(b.title).toBe('Agent brief: KAN-6');
    const text = b.text;
    expect(text).toContain('# Agent brief: KAN-6 Retry the nightly export');
    expect(text).toContain('- Model tier: Medium');
    expect(text).toContain('- Token budget: up to 200k tokens');
    expect(text).toContain('- Iteration limit: 5');
    expect(text).toContain('a person reviews the pull request');
    expect(text).toContain('Team note: Use the existing backoff helper');
    expect(text).toContain('### Acceptance criteria');
    expect(text).toContain('- Given a 503, when exporting, then retry 3 times');
    expect(text).toContain('- https://figma.com/file/abc');
    expect(text).toContain('Depends on: KAN-5 (open)');
    expect(text).toContain('Do not start until KAN-5 is done.');
    expect(text).toContain('AI-Fit 85/100, Ready with gaps (capped by risk)');
    expect(text).toMatch(/Risk: touches .*payments/i);
    expect(text).toContain('Known gap: No design or Figma link');
  });

  it('describes hybrid work and agent review', () => {
    const b = buildBrief(input({ decision: decision({ option: 'hybrid', reviewer: 'agent', note: '' }), blockers: [] }));
    if (!b.ok) throw new Error('expected a brief');
    expect(b.text).toContain('Hybrid: you draft the change');
    expect(b.text).toContain('another agent reviews');
    expect(b.text).not.toContain('Team note');
    expect(b.text).not.toContain('Do not start until');
  });

  it('handles a missing description and score', () => {
    const b = buildBrief(input({ description: null, readiness: null, links: [] }));
    if (!b.ok) throw new Error('expected a brief');
    expect(b.text).toContain('(No description. Ask for details before starting.)');
    expect(b.text).toContain('- Not scored yet.');
    expect(b.text).toContain('- No linked design or spec.');
  });
});

describe('descriptionText', () => {
  it('keeps headings and lists', () => {
    expect(descriptionText(extractAdf(doc))).toBe(
      'Retry the export when storage returns 503.\n\n### Acceptance criteria\n- Given a 503, when exporting, then retry 3 times',
    );
  });
});

describe('buildBrief and lanes (fail closed)', () => {
  const lanes = DEFAULT_LANES.map(toLaneRef);
  const laned = (over: Partial<DecisionProperty> = {}) => decision({ lane: 'feature', laneMode: 'plan-first', reviewer: 'agent', ...over });

  it('builds a brief when the lane is unchanged and the rule passes', () => {
    expect(buildBrief(input({ decision: laned(), lanes })).ok).toBe(true);
  });

  it('refuses when the lane changed mode since the decision', () => {
    const switched = lanes.map((l) => (l.key === 'feature' ? { ...l, mode: 'autonomous-run' as const } : l));
    const b = buildBrief(input({ decision: laned(), lanes: switched }));
    expect(b).toMatchObject({ ok: false, reason: 'NOT_ROUTABLE' });
    expect(!b.ok && b.message).toMatch(/^Not ready to hand off: The Feature lane changed/);
  });

  it('refuses when the lane was removed or no lanes are passed', () => {
    expect(buildBrief(input({ decision: laned(), lanes: lanes.filter((l) => l.key !== 'feature') }))).toMatchObject({ reason: 'NOT_ROUTABLE' });
    expect(buildBrief(input({ decision: laned() }))).toMatchObject({ reason: 'NOT_ROUTABLE' });
  });

  it('refuses an autonomous lane with AI review on a risk-capped item', () => {
    const b = buildBrief(input({ decision: laned({ lane: 'tests', laneMode: 'autonomous-run' }), lanes }));
    expect(!b.ok && b.message).toMatch(/Payments risk cap/);
    expect(buildBrief(input({ decision: laned({ lane: 'tests', laneMode: 'autonomous-run', reviewer: 'human' }), lanes })).ok).toBe(true);
  });

  it('refuses when a rescore finds one sensitive domain without an AI-Fit cap', () => {
    const oneDomain = { ...readiness, bandCapped: false };
    const autonomousAi = laned({ lane: 'tests', laneMode: 'autonomous-run' });
    const b = buildBrief(input({ decision: autonomousAi, lanes, readiness: oneDomain }));
    expect(b).toMatchObject({ ok: false, reason: 'NOT_ROUTABLE' });
    expect(!b.ok && b.message).toBe('Not ready to hand off: Payments risk: an autonomous lane needs a human reviewer, or pick a supervised lane.');
    const noDomains = { ...readiness, bandCapped: false, criteria: [{ ...readiness.criteria[0], domains: [] }] };
    expect(buildBrief(input({ decision: autonomousAi, lanes, readiness: noDomains as never })).ok).toBe(true);
  });

  it('keeps working for decisions without a lane', () => {
    expect(buildBrief(input({ lanes: [] })).ok).toBe(true);
  });
});
