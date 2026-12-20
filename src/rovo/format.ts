// Pure formatting for the Rovo actions. The grouping is computed here, not by
// the model, so the agent never invents a score or a group (spec delta §6).
import type { StoredResult } from '../aifit/engine/types';
import type { DecisionProperty } from '../poker/domain/property';
import { isRoutable, type LaneState } from '../poker/domain/lanes';
import { BAND_LABEL, CRITERION_NAME, gapCopy, rubricLabel } from '../aifit/copy';
import { openBlockers } from '../board/domain';
import { countedScore } from '../aifit/score-index';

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

const TIER = { small: 'Small', medium: 'Medium', large: 'Large' } as const;
const tokens = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${Math.round(n / 1000)}k`);

export function decisionText(d: DecisionProperty | null, laneState?: LaneState | null): string {
  if (!d) return 'no team decision yet';
  if (d.status !== 'decided') return 'Task Poker vote in progress';
  const who = d.option === 'human' ? 'Human' : d.option === 'agent' ? 'Agent' : 'Hybrid';
  if (d.option === 'human') return `team decided: Human (${d.consensusPct}% consensus)`;
  const params = `${d.modelTier ? `${TIER[d.modelTier]} model tier` : 'model tier not set'}, ≤ ${tokens(d.tokenBudget)} tokens, ${d.iterationLimit} iterations, ${
    d.reviewer === 'agent' ? 'AI review' : 'human review'
  }`;
  // The lane's name from current settings when it still exists, else its stored key.
  const lane = d.lane ? `, ${laneState?.lane?.name ?? d.lane} lane` : '';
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
    if (c.handedOff) return 'inDelivery';
    // An open blocker keeps it off "ready" until the blocking work is done (the board says the same).
    return openBlockers(r).length ? 'needsWork' : 'ready';
  }
  if (!r) return 'unscored';
  // An empty work item needs a description first, whatever points the rubric gives it (QA M3).
  if (r.isEmpty) return 'needsWork';
  if (r.bandCapped) return 'keepHuman';
  if (r.band === 'agent') return openBlockers(r).length ? 'needsWork' : 'ready';
  // Only "Ready with gaps" items a fix or two from Agent-ready are quick (a 52 with 5 gaps is not).
  if (r.band === 'hybrid' && r.gaps.length > 0 && r.gaps.length <= QUICK_WIN_MAX_GAPS && r.projectedScore >= 80) return 'quickWin';
  // Human-led is a decision (Task Poker or a risk cap), never a low score: a low score needs refinement.
  return 'needsWork';
}

export function readinessText(key: string, r: StoredResult | null): string {
  if (!r) return `${key}: AI-Fit has not scored this work item (it may be a disabled issue type).`;
  if (r.isEmpty) return `${key}: no description and no acceptance criteria, so AI-Fit does not score it. Add both, then ask again.`;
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
  lines.push(`Scored ${r.scoredAt.slice(0, 10)}, rubric ${rubricLabel(r.rubricVersion)}.`);
  return lines.join('\n');
}

const GROUP_TITLE: Record<Group, string> = {
  ready: 'Ready for an agent',
  quickWin: 'Quick wins (fix the gaps first)',
  keepHuman: 'Human-led',
  needsWork: 'Needs refinement',
  unscored: 'Not scored yet',
  inDelivery: 'In delivery (handed off to an agent)',
};

/** The most work items one candidates call reads; a full page means there may be more. */
export const MAX_CANDIDATES = 50;

export function candidatesText(projectKey: string, scope: string, items: Candidate[]): string {
  if (items.length === 0) return `No open work items found in ${projectKey} (${scope}).`;
  const groups = new Map<Group, Candidate[]>();
  for (const c of items) groups.set(groupOf(c), [...(groups.get(groupOf(c)) ?? []), c]);
  const out = [
    items.length >= MAX_CANDIDATES
      ? `Showing the first ${MAX_CANDIDATES} open work items in ${projectKey} (${scope}), in rank order; there may be more.`
      : `${items.length} open work items in ${projectKey} (${scope}).`,
  ];
  for (const g of ['ready', 'quickWin', 'needsWork', 'keepHuman', 'inDelivery', 'unscored'] as Group[]) {
    const list = groups.get(g);
    if (!list?.length) continue;
    out.push('', `${GROUP_TITLE[g]}:`);
    for (const c of list.sort((a, b) => (countedScore(b.readiness) ?? -1) - (countedScore(a.readiness) ?? -1))) {
      const r = c.readiness;
      const score = !r
        ? 'not scored'
        : r.isEmpty
          ? 'no description, not scored'
          : `AI-Fit ${r.score}${r.gaps.length ? `, ${r.gaps.length} ${r.gaps.length === 1 ? 'gap' : 'gaps'}, projected ${r.projectedScore}` : ''}`;
      const blockers = c.handedOff ? [] : openBlockers(r);
      const blocked = blockers.length ? `; blocked by ${blockers.join(', ')} (open): finish the blocking work before handing off` : '';
      out.push(`- ${c.key} "${c.summary.slice(0, 80)}": ${score}; ${decisionText(c.decision)}${blocked}`);
    }
  }
  return out.join('\n');
}
