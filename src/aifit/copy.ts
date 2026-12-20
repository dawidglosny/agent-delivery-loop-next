// UI copy for AI-Fit, generated from result IDs (the property stays language-neutral, spec §8.1).
// Pure module: used by the panel, the collapsed status and the Rovo actions.
import type { Band, CriterionId, CriterionResult, Gap, RiskDomain, StoredResult } from './engine/types';
import { RISK_CAP_DOMAINS } from './engine/rubric';

export type LozengeAppearance = 'default' | 'inprogress' | 'moved' | 'new' | 'removed' | 'success';

export const BAND_LABEL: Record<Band, string> = {
  agent: 'Agent-ready',
  hybrid: 'Ready with gaps',
  human: 'Not ready',
};

export const BAND_APPEARANCE: Record<Band, LozengeAppearance> = {
  agent: 'success',
  hybrid: 'moved',
  human: 'removed',
};

/** Collapsed panel status: "72 · Ready with gaps" (AF-FR-24). */
export function statusFor(result: StoredResult | null | undefined): { label: string; appearance: LozengeAppearance } {
  if (!result || typeof result.score !== 'number') return { label: 'Not scored', appearance: 'default' };
  if (result.isEmpty) return { label: 'No description', appearance: 'default' };
  return { label: `${result.score} · ${BAND_LABEL[result.band]}`, appearance: BAND_APPEARANCE[result.band] };
}

export const CRITERION_NAME: Record<CriterionId, string> = {
  C1: 'Acceptance criteria',
  C2: 'Scope and size',
  C3: 'Context and links',
  C4: 'Dependencies',
  C5: 'Risk and sensitivity',
};

const DOMAIN_LABEL: Record<RiskDomain, string> = {
  auth: 'auth',
  payments: 'payments',
  security: 'security',
  'personal-data': 'personal data',
  'data-migration': 'data migration',
  infrastructure: 'infrastructure',
};

/**
 * What the sensitive areas mean, in one sentence. Two rules meet here and both are stated, so they
 * never look inconsistent: AI-Fit caps the band only from RISK_CAP_DOMAINS areas, while Task Poker's
 * lane guard needs a human reviewer for any one of them in an autonomous lane.
 */
export function riskNote(domains: RiskDomain[], bandCapped: boolean): string | null {
  if (bandCapped) return `Touches ${domainList(domains)}, so it can't be Agent-ready: a person reviews it.`;
  if (!domains.length) return null;
  return `Touches ${domainList(domains)}. The band is capped only from ${RISK_CAP_DOMAINS} sensitive areas, but Task Poker sends this work item to an autonomous lane only with a human reviewer.`;
}

export const domainList = (domains: RiskDomain[]): string => {
  const names = domains.map((d) => DOMAIN_LABEL[d]);
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

const SHORT_REASON: Record<string, string> = {
  'C1.1': 'None found in description',
  'C1.2': 'Only one criterion',
  'C1.3': 'Vague wording',
  'C2.1': 'Has child work items',
  'C2.2': 'Estimate too large',
  'C2.3': 'No out-of-scope section',
  'C3.1': 'Description too short',
  'C3.2': 'No technical anchor',
  'C3.3': 'No reference links',
  'C3.4': 'Design link missing',
  'C4.1': 'Blocked by an open work item',
  'C4.2': 'Open questions',
};

const PASS_REASON: Record<Exclude<CriterionId, 'C5'>, string> = {
  C1: 'Testable criteria found',
  C2: 'Single deliverable, fits one PR',
  C3: 'Description, anchor and links present',
  C4: 'No blocking links or open questions',
};

/** One-line reason under a criterion name, e.g. "Design link missing". */
export function criterionReason(c: CriterionResult): string {
  if (c.id === 'C5') {
    const d = c.domains ?? [];
    return d.length ? `Touches ${domainList(d)}, human review required` : 'No sensitive areas detected';
  }
  if (c.failed.length === 0) return PASS_REASON[c.id];
  return c.failed.map((id) => SHORT_REASON[id] ?? id).join(', ');
}

export type CriterionStatus = 'pass' | 'partial' | 'fail';

export function criterionStatus(c: CriterionResult): CriterionStatus {
  if (c.max === 0 || c.points >= c.max) return 'pass';
  if (c.points === 0) return 'fail';
  return 'partial';
}

const list = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));

/** Title and help text of a gap in "Fix before delegating". */
export function gapCopy(g: Gap): { title: string; description: string } {
  const p = g.params ?? {};
  switch (g.id) {
    case 'C1.1':
      return { title: 'No acceptance criteria', description: 'Agents need testable criteria to know when the work is done.' };
    case 'C1.2':
      return { title: 'Only one acceptance criterion', description: 'Add at least one more testable criterion.' };
    case 'C1.3':
      return { title: `Vague criteria: ${list(p.terms)}`, description: 'Replace vague words with something an agent can test.' };
    case 'C2.1':
      return { title: `Has ${p.n} child work items. Delegate the children instead`, description: 'A parent is too broad for one agent run.' };
    case 'C2.2':
      return { title: `Estimate ${p.x} exceeds ${p.max}. Consider splitting`, description: 'Smaller work items need fewer agent iterations.' };
    case 'C2.3':
      return { title: 'Scope boundary missing', description: 'Say what this work item does not cover.' };
    case 'C3.1':
      return {
        title: `Description too short (${p.n} words outside the acceptance criteria)`,
        description: 'Explain the goal and the context in at least 30 words. Acceptance criteria are not counted.',
      };
    case 'C3.2':
      return { title: 'No technical anchor (component, code reference or repo)', description: 'Point the agent at the code it should change.' };
    case 'C3.3':
      return {
        title: 'No reference links (spec, docs or a related work item)',
        description:
          'Link the spec or docs, or add a "relates to" link. A design link counts as the design (C3.4), a "blocks" link as a dependency (C4).',
      };
    case 'C3.4':
      return { title: 'No design or Figma link', description: 'Link a design so UI work follows the design system.' };
    case 'C4.1':
      return { title: `Blocked by ${list(p.keys)}`, description: 'Finish the blocking work first.' };
    case 'C4.2':
      // Results saved before KAN-20 have no terms: keep the old title for them.
      return {
        title: Array.isArray(p.terms) && p.terms.length ? `Open questions in description: ${list(p.terms)}` : 'Open questions in description',
        description: 'Resolve TBD and TODO items before delegating.',
      };
    default:
      return { title: g.id, description: '' };
  }
}

/** "Fixing all gaps raises the score to about 95 (Agent-ready)" (AF-FR-12). */
export function projectionText(r: StoredResult): string | null {
  if (r.gapCount === 0 || r.projectedScore <= r.score) return null;
  const what = r.gapCount === 2 ? 'Fixing both' : r.gapCount === 1 ? 'Fixing this gap' : 'Fixing all gaps';
  return `${what} raises the score to about ${r.projectedScore} (${BAND_LABEL[r.projectedBand]})`;
}

/** "just now", "2 min ago", "3 h ago", "4 d ago". */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const ms = now.getTime() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 60_000) return 'just now';
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
}

export const thresholdsText = (t: { agent: number; hybrid: number }) =>
  `Not ready < ${t.hybrid} · Ready with gaps ${t.hybrid}–${t.agent - 1} · Agent-ready ≥ ${t.agent}`;

/** "v1.7": the admin's rubric version (settings) and the scoring engine's, from an effective version. */
export const rubricLabel = (effective: number) => `v${Math.floor(effective / 1000)}.${effective % 1000}`;
