import type { Features } from './features';
import { effectiveRubricVersion } from './settings';
import type { Band, CriterionId, CriterionResult, Gap, GapAction, ScoreResult, Settings } from './types';

/** Default sub-check points (spec §4.2). Scaled to the configured criterion weight. */
const BASE: Record<Exclude<CriterionId, 'C5'>, { id: string; points: number }[]> = {
  C1: [
    { id: 'C1.1', points: 12 },
    { id: 'C1.2', points: 4 },
    { id: 'C1.3', points: 4 },
  ],
  C2: [
    { id: 'C2.1', points: 8 },
    { id: 'C2.2', points: 6 },
    { id: 'C2.3', points: 6 },
  ],
  C3: [
    { id: 'C3.1', points: 8 },
    { id: 'C3.2', points: 7 },
    { id: 'C3.3', points: 7 },
    { id: 'C3.4', points: 3 },
  ],
  C4: [
    { id: 'C4.1', points: 10 },
    { id: 'C4.2', points: 5 },
  ],
};

const ACTIONS: Record<string, GapAction> = {
  'C1.1': 'addCriteria',
  'C1.2': 'addCriteria',
  'C1.3': null,
  'C2.1': null,
  'C2.2': null,
  'C2.3': 'addCriteria',
  'C3.1': null,
  'C3.2': null,
  'C3.3': null,
  'C3.4': 'linkDesign',
  'C4.1': null,
  'C4.2': null,
};

export const MIN_WORDS = 30;
/** Domains detected at or above this count cap the band at hybrid. */
export const RISK_CAP_DOMAINS = 3;

/**
 * Scale sub-check points to `weight`, rounding each and giving the remainder to
 * the first sub-check, so the parts always add up to the weight.
 */
export function scaleSubChecks(base: { id: string; points: number }[], weight: number): Map<string, number> {
  const total = base.reduce((a, b) => a + b.points, 0);
  const scaled = base.map((b) => Math.round((b.points * weight) / total));
  const remainder = weight - scaled.reduce((a, b) => a + b, 0);
  scaled[0] = (scaled[0] ?? 0) + remainder;
  return new Map(base.map((b, i) => [b.id, scaled[i] ?? 0]));
}

export function bandFor(score: number, settings: Settings): Band {
  if (score >= settings.thresholds.agent) return 'agent';
  if (score >= settings.thresholds.hybrid) return 'hybrid';
  return 'human';
}

function capped(band: Band, domainCount: number): { band: Band; capped: boolean } {
  if (band === 'agent' && domainCount >= RISK_CAP_DOMAINS) return { band: 'hybrid', capped: true };
  return { band, capped: false };
}

export function score(f: Features, settings: Settings, inputHash: string): ScoreResult {
  const passed: Record<string, boolean> = {
    'C1.1': f.acPresent,
    'C1.2': f.acPresent && f.acItems.length >= 2,
    'C1.3': f.acPresent && f.vagueTerms.length === 0,
    'C2.1': f.childCount === 0,
    'C2.2': f.storyPoints === null || f.storyPoints <= settings.maxStoryPoints,
    'C2.3': f.scopeStated,
    'C3.1': f.descriptionWords >= MIN_WORDS,
    'C3.2': f.technicalAnchor,
    'C3.3': f.referenceLink,
    'C3.4': !f.uiSignal || f.designLink,
    'C4.1': f.blockedBy.length === 0,
    'C4.2': !f.openQuestions,
  };

  const params: Record<string, Gap['params']> = {
    'C1.3': { terms: f.vagueTerms },
    'C2.1': { n: f.childCount },
    'C2.2': { x: f.storyPoints ?? 0, max: settings.maxStoryPoints },
    'C3.1': { n: f.descriptionWords },
    'C4.1': { keys: f.blockedBy },
    'C4.2': { terms: f.openQuestionTerms },
  };

  const criteria: CriterionResult[] = [];
  const gaps: (Gap & { order: number })[] = [];
  let order = 0;

  for (const id of ['C1', 'C2', 'C3', 'C4'] as const) {
    const sub = scaleSubChecks(BASE[id], settings.weights[id]);
    let points = 0;
    const failed: string[] = [];
    for (const [subId, pts] of sub) {
      order++;
      if (passed[subId]) {
        points += pts;
        continue;
      }
      // C1.2 and C1.3 depend on C1.1: when C1.1 fails, only C1.1 is reported,
      // carrying the whole criterion's missing points (spec §8.1).
      if (id === 'C1' && subId !== 'C1.1' && !passed['C1.1']) continue;
      const missing = id === 'C1' && subId === 'C1.1' ? settings.weights.C1 : pts;
      failed.push(subId);
      if (missing > 0) {
        const p = params[subId];
        gaps.push({ id: subId, missing, action: ACTIONS[subId] ?? null, ...(p ? { params: p } : {}), order });
      }
    }
    criteria.push({ id, points, max: settings.weights[id], failed });
  }

  const w5 = settings.weights.C5;
  const n = f.riskDomains.length;
  const c5 = Math.max(0, w5 - Math.round((n * w5) / 4));
  criteria.push({ id: 'C5', points: c5, max: w5, failed: [], domains: f.riskDomains });

  const total = criteria.reduce((a, c) => a + c.points, 0);
  const raw = bandFor(total, settings);
  const { band, capped: bandCapped } = capped(raw, n);

  const missingSum = gaps.reduce((a, g) => a + g.missing, 0);
  const projectedScore = Math.min(100, total + missingSum);
  const projectedBand = capped(bandFor(projectedScore, settings), n).band;

  gaps.sort((a, b) => b.missing - a.missing || a.order - b.order);

  return {
    schemaVersion: 1,
    rubricVersion: effectiveRubricVersion(settings),
    score: total,
    band,
    bandCapped,
    projectedScore,
    projectedBand,
    gapCount: gaps.length,
    criteria,
    gaps: gaps.map(({ order: _o, ...g }) => g),
    inputHash,
    truncated: f.truncated,
  };
}
