// Pure formatting for the Rovo actions. The grouping is computed here, not by
// the model, so the agent never invents a score or a group (spec delta §6).
import type { StoredResult } from '../aifit/engine/types';
import type { DecisionProperty } from '../poker/domain/property';
import { isRoutable, type LaneState } from '../poker/domain/lanes';
import { BAND_LABEL, CRITERION_NAME, gapCopy } from '../aifit/copy';

export type Candidate = {
  key: string;
  summary: string;
  readiness: StoredResult | null;
  decision: DecisionProperty | null;
  /** The decision's lane against current settings (decisionLaneState); not routable keeps it off "ready". */
  laneState?: LaneState | null;
};

export type Group = 'ready' | 'quickWin' | 'keepHuman' | 'unscored' | 'needsWork';

const TIER = { small: 'S', medium: 'M', large: 'L' } as const;
const tokens = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${Math.round(n / 1000)}k`);

export function decisionText(d: DecisionProperty | null, laneState?: LaneState | null): string {
  if (!d) return 'no team decision yet';
  if (d.status !== 'decided') return 'Task Poker vote in progress';
  const who = d.option === 'human' ? 'Human' : d.option === 'agent' ? 'Agent' : 'Hybrid';
  if (d.option === 'human') return `team decided: Human (${d.consensusPct}% consensus)`;
  const params = `${d.modelTier ? TIER[d.modelTier] : '?'} model, ≤ ${tokens(d.tokenBudget)} tokens, ${d.iterationLimit} iterations, ${
    d.reviewer === 'agent' ? 'AI review' : 'human review'
  }`;
  const lane = d.lane ? `, ${d.lane} lane` : '';
  const hold = laneState && !isRoutable(laneState.status) && laneState.reason ? `. Not ready to hand off: ${laneState.reason}` : '';
  return `team decided: ${who}${lane} (${params}; ${d.consensusPct}% consensus)${hold}`;
}

export function groupOf(c: Candidate): Group {
  const d = c.decision?.status === 'decided' ? c.decision : null;
  const r = c.readiness;
  // The team's decision wins over the score.
  if (d) {
    if (d.option === 'human') return 'keepHuman';
    return c.laneState && !isRoutable(c.laneState.status) ? 'needsWork' : 'ready';
  }
  if (!r) return 'unscored';
  if (r.bandCapped) return 'keepHuman';
  if (r.band === 'agent') return 'ready';
  if (r.gaps.length > 0 && r.projectedScore >= 80) return 'quickWin';
  return r.band === 'human' ? 'keepHuman' : 'needsWork';
}

export function readinessText(key: string, r: StoredResult | null): string {
  if (!r) return `${key}: AI-Fit has not scored this work item (it may be a disabled issue type).`;
  const lines = [
    `${key}: AI-Fit ${r.score}/100, ${BAND_LABEL[r.band]}${r.bandCapped ? ' (band capped by risk: human review required)' : ''}.`,
    ...r.criteria.map((c) => `- ${CRITERION_NAME[c.id]}: ${c.points}/${c.max}`),
  ];
  if (r.gaps.length) {
    lines.push('Fix before delegating:');
    for (const g of r.gaps) {
      const copy = gapCopy(g);
      lines.push(`- ${copy.title} (+${g.missing}): ${copy.description}`);
    }
    lines.push(`Projected score after the fixes: ${r.projectedScore}.`);
  }
  lines.push(`Scored ${r.scoredAt}, rubric ${r.rubricVersion}.`);
  return lines.join('\n');
}

const GROUP_TITLE: Record<Group, string> = {
  ready: 'Ready for an agent',
  quickWin: 'Quick wins (fix the gaps first)',
  keepHuman: 'Keep human',
  needsWork: 'Needs refinement',
  unscored: 'Not scored yet',
};

export function candidatesText(projectKey: string, scope: string, items: Candidate[]): string {
  if (items.length === 0) return `No open work items found in ${projectKey} (${scope}).`;
  const groups = new Map<Group, Candidate[]>();
  for (const c of items) groups.set(groupOf(c), [...(groups.get(groupOf(c)) ?? []), c]);
  const out = [`${items.length} open work items in ${projectKey} (${scope}).`];
  for (const g of ['ready', 'quickWin', 'keepHuman', 'needsWork', 'unscored'] as Group[]) {
    const list = groups.get(g);
    if (!list?.length) continue;
    out.push('', `${GROUP_TITLE[g]}:`);
    for (const c of list.sort((a, b) => (b.readiness?.score ?? -1) - (a.readiness?.score ?? -1))) {
      const r = c.readiness;
      const score = r ? `AI-Fit ${r.score}${r.gaps.length ? `, ${r.gaps.length} gap(s), projected ${r.projectedScore}` : ''}` : 'not scored';
      out.push(`- ${c.key} "${c.summary.slice(0, 80)}": ${score}; ${decisionText(c.decision)}`);
    }
  }
  return out.join('\n');
}
