// Lanes in Task Poker decisions (ROADMAP "Next: lanes with guardrails"). Pure, no Forge imports.
import { domainList } from '../../aifit/copy';
import { isAutonomous } from '../../aifit/engine/lanes';
import type { Lane, LaneMode, RiskDomain } from '../../aifit/engine/types';
import type { Option, Reviewer } from './types';

/** What Task Poker needs to know about a lane (a trimmed copy of the admin's Lane). */
export type LaneRef = Pick<Lane, 'key' | 'name' | 'implementer' | 'mode' | 'scope'> & { gateCount: number; kind?: Lane['kind'] };

export const toLaneRef = (l: Lane): LaneRef => ({
  key: l.key,
  name: l.name,
  implementer: l.implementer,
  mode: l.mode,
  scope: [...l.scope],
  gateCount: l.gates.length,
  kind: l.kind,
});

/**
 * Readiness as the guard sees it. `null` means no usable AI-Fit result (not scored,
 * unreadable or an empty work item): the guard treats it as risky (fail closed).
 * `capped` is what the guard acts on; `bandCapped` only says whether AI-Fit itself
 * capped the band, so the reason can say "risk cap" or just "risk".
 */
export type GuardReadiness = { capped: boolean; bandCapped: boolean; domains: RiskDomain[] } | null;

/**
 * The lane guard is stricter than AI-Fit's band cap (RISK_CAP_DOMAINS): AI-Fit caps the
 * score's band at three sensitive domains, but handing even one of them (payments, auth…)
 * to an autonomous lane with AI review is the risk the guard exists to stop.
 */
export const LANE_GUARD_MIN_DOMAINS = 1;

type ReadinessLike = {
  isEmpty?: boolean;
  bandCapped: boolean;
  criteria?: { domains?: RiskDomain[] }[];
  capDomains?: RiskDomain[];
} | null | undefined;

/**
 * The guard triggers when AI-Fit capped the band or the work item touches at least
 * LANE_GUARD_MIN_DOMAINS sensitive domains (so a low score does not hide the risk).
 */
export function toGuardReadiness(r: ReadinessLike): GuardReadiness {
  if (!r || r.isEmpty) return null;
  // Deduplicated: a domain repeated across criteria counts once towards the cap.
  const domains = [...new Set(r.capDomains ?? r.criteria?.flatMap((c) => c.domains ?? []) ?? [])];
  return { capped: r.bandCapped || domains.length >= LANE_GUARD_MIN_DOMAINS, bandCapped: r.bandCapped, domains };
}

export type GuardResult = { ok: true } | { ok: false; reason: string };

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Fail-closed rule: an agent or hybrid decision on a risky work item (AI-Fit capped it or
 * it touches a sensitive domain) or one without a usable AI-Fit score cannot go to an autonomous lane unless a human reviews.
 * A missing lane is never autonomous: later slices treat it as supervised.
 */
export function laneGuard(p: {
  option: Option;
  lane: Pick<LaneRef, 'mode'> | null;
  reviewer: Reviewer | null;
  readiness: GuardReadiness;
}): GuardResult {
  if (p.option === 'human' || !p.lane || !isAutonomous(p.lane) || p.reviewer === 'human') return { ok: true };
  const way = 'an autonomous lane needs a human reviewer, or pick a supervised lane.';
  if (!p.readiness) return { ok: false, reason: `No AI-Fit score for this work item yet: ${way}` };
  if (!p.readiness.capped) return { ok: true };
  // "risk cap" only when AI-Fit actually capped the band; otherwise just "risk".
  const risk = p.readiness.bandCapped ? 'risk cap' : 'risk';
  const what = p.readiness.domains.length ? `${capitalize(domainList([...new Set(p.readiness.domains)]))} ${risk}` : capitalize(risk);
  return { ok: false, reason: `${what}: ${way}` };
}

export type LaneStatus = 'none' | 'ok' | 'unknown' | 'changed' | 'blocked';

export type LaneState = { status: LaneStatus; lane: LaneRef | null; reason: string | null };

/** Only these statuses may route work to an agent; `none` counts as a supervised hand-off. */
export const isRoutable = (s: LaneStatus): boolean => s === 'ok' || s === 'none';

/** laneStatus for a stored decision property; null when there is no decided decision. */
export function decisionLaneState(
  d: { status?: string; option: Option; reviewer: Reviewer | null; lane?: string | null; laneMode?: LaneMode | null } | null | undefined,
  lanes: LaneRef[],
  readiness: ReadinessLike,
): LaneState | null {
  if (!d || d.status !== 'decided') return null;
  return laneStatus(d, lanes, toGuardReadiness(readiness));
}

/**
 * The single read of a stored decision's lane against the current settings and
 * readiness, used by Task Poker, the board and Rovo.
 */
export function laneStatus(
  d: { option: Option; reviewer: Reviewer | null; lane?: string | null; laneMode?: LaneMode | null },
  lanes: LaneRef[],
  readiness: GuardReadiness,
): LaneState {
  if (d.option === 'human' || !d.lane) return { status: 'none', lane: null, reason: null };
  const lane = lanes.find((l) => l.key === d.lane) ?? null;
  if (!lane) {
    return { status: 'unknown', lane: null, reason: `The lane "${d.lane}" no longer exists. Re-decide to pick another lane.` };
  }
  // A lane without a snapshot cannot be compared, so it counts as changed (fail closed).
  if (lane.mode !== d.laneMode) {
    return { status: 'changed', lane, reason: `The ${lane.name} lane changed since the decision. Re-decide before handing it off.` };
  }
  const guard = laneGuard({ option: d.option, lane, reviewer: d.reviewer, readiness });
  if (!guard.ok) return { status: 'blocked', lane, reason: guard.reason };
  return { status: 'ok', lane, reason: null };
}

/**
 * Why an autonomous lane is risky for this work item, or null. A warning only: the
 * guard still decides what may be routed (it allows this with a human reviewer).
 * Same detection as the guard: any sensitive domain, an AI-Fit risk cap, or no score.
 */
export type LaneRisk = { kind: 'noScore' } | { kind: 'risk'; domains: RiskDomain[] };

export function laneRisk(lane: Pick<LaneRef, 'mode'> | null, readiness: GuardReadiness): LaneRisk | null {
  if (!lane || !isAutonomous(lane)) return null;
  if (!readiness) return { kind: 'noScore' };
  return readiness.capped ? { kind: 'risk', domains: [...new Set(readiness.domains)] } : null;
}

/**
 * The warning Task Poker and the board show for a risky item in an autonomous lane.
 * With a human reviewer it says so, instead of asking for one.
 */
export function laneRiskWarning(lane: Pick<LaneRef, 'mode'> | null, readiness: GuardReadiness, reviewer?: Reviewer | null): string | null {
  const r = laneRisk(lane, readiness);
  if (!r) return null;
  const what =
    r.kind === 'noScore'
      ? 'This work item has no AI-Fit score yet'
      : r.domains.length
        ? `This work item touches ${domainList(r.domains)}`
        : 'AI-Fit capped this work item for risk';
  if (reviewer === 'human') {
    const areas = r.kind === 'risk' && r.domains.length ? 'these areas' : 'anything sensitive';
    return `${what}. A person reviews it; the agent should stop and ask before changing ${areas}.`;
  }
  return `${what}. In an autonomous lane the agent works without stopping: make sure a person reviews it, or pick a supervised lane.`;
}
