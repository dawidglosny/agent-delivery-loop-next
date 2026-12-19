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
  /** Already handed off for the current decision (dispatched, run recorded, rework or attention). Optional: Rovo leaves it out. */
  handedOff?: boolean;
};

export type Group = 'ready' | 'quickWin' | 'keepHuman' | 'unscored' | 'needsWork' | 'inDelivery';

/** A quick win is a "Ready with gaps" item at most this many gaps away from Agent-ready. */
export const QUICK_WIN_MAX_GAPS = 2;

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
    if (c.laneState && !isRoutable(c.laneState.status)) return 'needsWork';
    // Handed off is no longer "ready": the Agent work tab tracks it from here.
    return c.handedOff ? 'inDelivery' : 'ready';
  }
  if (!r) return 'unscored';
  if (r.bandCapped) return 'keepHuman';
  if (r.band === 'agent') return 'ready';
  // Only "Ready with gaps" items a fix or two from Agent-ready are quick (a 52 with 5 gaps is not).
  if (r.band === 'hybrid' && r.gaps.length > 0 && r.gaps.length <= QUICK_WIN_MAX_GAPS && r.projectedScore >= 80) return 'quickWin';
  // Keep human is a decision (Task Poker or a risk cap), never a low score: a low score needs refinement.
  return 'needsWork';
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
  inDelivery: 'In delivery (handed off to an agent)',
};

export function candidatesText(projectKey: string, scope: string, items: Candidate[]): string {
  if (items.length === 0) return `No open work items found in ${projectKey} (${scope}).`;
  const groups = new Map<Group, Candidate[]>();
  for (const c of items) groups.set(groupOf(c), [...(groups.get(groupOf(c)) ?? []), c]);
  const out = [`${items.length} open work items in ${projectKey} (${scope}).`];
  for (const g of ['ready', 'quickWin', 'needsWork', 'keepHuman', 'inDelivery', 'unscored'] as Group[]) {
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
