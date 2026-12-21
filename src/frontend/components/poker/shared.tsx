// Task Poker UI: vote parameters, labels, styles and the text helpers every view uses.
import React, { type ReactNode } from 'react';
import { Text, xcss } from '@forge/react';
import type { SessionView } from '../../../poker/domain/view';
import { IMPLEMENTER_NAME, isAutonomous, MODE_NAME } from '../../../aifit/engine/lanes';
import { laneGuard, type GuardReadiness, type LaneRef } from '../../../poker/domain/lanes';
import { DEFAULT_AGENT_VOTE, DEFAULT_POKER_SETTINGS as SETTINGS, hasHumanEffort, type Focus, type ModelTier, type Option, type Result, type Reviewer, type SegmentKey, type SegmentValue, type Vote } from '../../../poker/domain/types';
import { lockedSegments, type Segment } from '../../../poker/domain/segments';

export type Params = {
  option: Option | null;
  modelTier: ModelTier;
  tokenBudget: number;
  iterationLimit: number;
  reviewer: Reviewer;
  storyPoints: number | null;
  lane: string | null;
};

export const OPTIONS: { value: Option; label: string; icon: 'person' | 'ai-agent' | 'people'; text: string }[] = [
  { value: 'human', label: 'Human', icon: 'person', text: 'A developer builds it. No agent involved. The team estimates in story points.' },
  { value: 'agent', label: 'Agent', icon: 'ai-agent', text: 'An AI agent implements it end to end; a reviewer checks the pull request.' },
  { value: 'hybrid', label: 'Hybrid', icon: 'people', text: 'An AI agent drafts it; a developer finishes and reviews.' },
];
export const OPTION_LABEL: Record<Option, string> = { human: 'Human', agent: 'Agent', hybrid: 'Hybrid' };
export const TIER_LABEL: Record<ModelTier, string> = { small: 'Small', medium: 'Medium', large: 'Large' };
export const TIER_SHORT: Record<ModelTier, string> = { small: 'S', medium: 'M', large: 'L' };
export const TIER_HINT: Record<ModelTier, string> = {
  small: 'Small model: cheapest, for small mechanical changes.',
  medium: 'Medium model: the default for most work.',
  large: 'Large model: most capable, for hard or cross-cutting work.',
};
export const CONSENSUS: Record<string, { label: string; appearance: 'success' | 'moved' | 'removed' }> = {
  strong: { label: 'Strong', appearance: 'success' },
  majority: { label: 'Majority', appearance: 'moved' },
  split: { label: 'Split', appearance: 'removed' },
};

export const formatTokens = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${Math.round(n / 1000)}k`);
export const budgetOptions = SETTINGS.tokenBudgets.map((n) => ({ label: formatTokens(n), value: n }));
export const iterationOptions = SETTINGS.iterationLimits.map((n) => ({ label: String(n), value: n }));
export const reviewerOptions = [
  { label: 'A person reviews the PR', value: 'human' },
  { label: 'Another agent reviews the PR', value: 'agent' },
];
export const hint = (text: string) => (
  <Text size="small" color="color.text.subtle">
    {text}
  </Text>
);

// Every control in the vote form is 32px high, like a default Button and a compact Select:
// 2px padding + the 24px icon + a 2px border on both states, so selecting does not resize it.
export const pillBase = {
  paddingBlock: 'space.025',
  paddingInline: 'space.150',
  borderRadius: 'border.radius.200',
  borderStyle: 'solid',
  borderWidth: 'border.width.selected',
} as const;
export const pill = xcss({
  ...pillBase,
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface',
  ':hover': { backgroundColor: 'elevation.surface.hovered' },
});
export const pillSelected = xcss({
  ...pillBase,
  borderColor: 'color.border.selected',
  backgroundColor: 'color.background.selected',
  ':hover': { backgroundColor: 'color.background.selected.hovered' },
});
export const shareBox = xcss({ width: '120px' });

export const paramsFrom = (v: Partial<Vote> | null | undefined, fallbackOption: Option | null = null): Params => ({
  option: (v?.option as Option | undefined) ?? fallbackOption,
  modelTier: (v?.modelTier as ModelTier | null | undefined) ?? DEFAULT_AGENT_VOTE.modelTier,
  tokenBudget: v?.tokenBudget || DEFAULT_AGENT_VOTE.tokenBudget,
  iterationLimit: v?.iterationLimit || DEFAULT_AGENT_VOTE.iterationLimit,
  reviewer: (v?.reviewer as Reviewer | null | undefined) ?? DEFAULT_AGENT_VOTE.reviewer,
  storyPoints: (v?.storyPoints as number | null | undefined) ?? null,
  lane: (v?.lane as string | null | undefined) ?? null,
});

export const payloadOf = (p: Params) =>
  !p.option
    ? { option: p.option }
    : p.option === 'human'
    ? { option: p.option, storyPoints: p.storyPoints }
    : {
        option: p.option,
        modelTier: p.modelTier,
        tokenBudget: p.tokenBudget,
        iterationLimit: p.iterationLimit,
        reviewer: p.reviewer,
        lane: p.lane,
        ...(hasHumanEffort(p) ? { storyPoints: p.storyPoints } : {}),
      };

/** Why agent or hybrid parameters cannot be submitted yet, checked again on the server. */
export const blockerOf = (
  p: Params,
  lanes: LaneRef[],
  readiness: GuardReadiness,
  /** A vote may skip the lane; a decision may not. */
  laneOptional = false,
): { field: 'lane' | 'reviewer'; text: string } | null => {
  if (p.option !== 'agent' && p.option !== 'hybrid') return null;
  const lane = lanes.find((l) => l.key === p.lane) ?? null;
  if (lanes.length > 0 && !lane && !laneOptional) return { field: 'lane', text: 'Pick a lane.' };
  const g = laneGuard({ option: p.option, lane, reviewer: p.reviewer, readiness });
  return g.ok ? null : { field: 'reviewer', text: g.reason };
};

export const laneLabel = (l: LaneRef, record?: string) =>
  [
    `${l.name} · ${isAutonomous(l) ? 'Autonomous' : 'Supervised'} · ${IMPLEMENTER_NAME[l.implementer]}, ${MODE_NAME[l.mode].toLowerCase()}, ${l.gateCount} gate${l.gateCount === 1 ? '' : 's'}`,
    record ? ` — ${record}` : '',
    l.scope?.length ? ` · Scope: ${l.scope.join('; ')}` : '',
  ].join('');

/** Track record per lane key (a hint from delivery outcomes), when loaded. */
export type Records = Record<string, string> | undefined;

export const keyList = (keys: string[]) => (keys.length > 1 ? `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}` : keys[0]);

export const paramsText = (
  v: {
  lane?: string | null;
  option: Option;
  modelTier: ModelTier | null;
  tokenBudget: number;
  iterationLimit: number;
  reviewer: Reviewer | null;
  storyPoints?: number | null;
  },
  lanes: LaneRef[] = [],
) =>
  v.option === 'human' || !v.modelTier
    ? typeof v.storyPoints === 'number'
      ? `${v.storyPoints} story points`
      : 'No agent · no estimate'
    : `${v.lane ? `${lanes.find((l) => l.key === v.lane)?.name ?? v.lane} lane · ` : ''}${TIER_LABEL[v.modelTier]} · ≤ ${formatTokens(v.tokenBudget)} tokens · ${v.iterationLimit} iterations · ${v.reviewer === 'agent' ? 'AI review' : 'Human review'}${v.reviewer === 'human' && typeof v.storyPoints === 'number' ? ` (${v.storyPoints} SP)` : ''}`;

/** What every session view gets from the panel. */
export type ViewProps = {
  s: NonNullable<SessionView['session']>;
  view: SessionView;
  lanes: LaneRef[];
  guardReadiness: GuardReadiness;
  canAct: boolean;
  canFacilitate: boolean;
  busy: boolean;
  call: (fn: string, payload?: Record<string, unknown>) => Promise<void>;
  /** The question and the AI-Fit line. */
  header: ReactNode;
  /** The last action's notice, if any. */
  notice: ReactNode;
  /** The cancel control, for the facilitator. */
  cancel: ReactNode;
  records: Records;
};

// ---------- results by segment (redesign)

export const SEGMENT_LABEL: Record<SegmentKey, string> = {
  option: 'Who builds',
  lane: 'Lane',
  modelTier: 'Model tier',
  tokenBudget: 'Token budget',
  iterationLimit: 'Iteration limit',
  reviewer: 'Reviewer',
  storyPoints: 'Human effort',
};

/** How a segment's proposal is found, under its name. */
export const segmentRule = (x: Pick<Segment, 'key' | 'kind'>) =>
  x.key === 'storyPoints' ? 'Median, rounded up to the deck' : x.kind === 'ordinal' ? 'Ordinal · median' : 'Categorical · plurality';

/** A segment value as the table shows it: short, in the voter's words. */
export const valueLabel = (key: SegmentKey, v: SegmentValue | null | undefined, lanes: LaneRef[] = []): string => {
  if (v === null || v === undefined) return '—';
  if (key === 'option') return OPTION_LABEL[v as Option] ?? String(v);
  if (key === 'lane') return lanes.find((l) => l.key === v)?.name ?? String(v);
  if (key === 'modelTier') return TIER_SHORT[v as ModelTier] ?? String(v);
  if (key === 'tokenBudget') return `≤${formatTokens(v as number)}`;
  if (key === 'reviewer') return v === 'agent' ? 'Agent' : 'Person';
  if (key === 'storyPoints') return `${v} SP`;
  return String(v);
};

/** Settled segments of a focused round, put into a draft vote. */
export const withFocus = (p: Params, focus: Focus | null | undefined): Params => {
  if (!focus) return p;
  const locked = lockedSegments(focus);
  const s = focus.settled;
  const next: Params = { ...p };
  if (locked.has('option')) next.option = s.option as Option;
  if (locked.has('lane')) next.lane = s.lane as string;
  if (locked.has('modelTier')) next.modelTier = s.modelTier as ModelTier;
  if (locked.has('tokenBudget')) next.tokenBudget = s.tokenBudget as number;
  if (locked.has('iterationLimit')) next.iterationLimit = s.iterationLimit as number;
  if (locked.has('reviewer')) next.reviewer = s.reviewer as Reviewer;
  if (locked.has('storyPoints')) next.storyPoints = s.storyPoints as number;
  return next;
};

/** The revealed suggestion as a decision form, with the agent defaults where it has none. */
export const paramsFromSuggestion = (sug: Result['suggested']): Params => ({
  option: sug.option,
  modelTier: sug.modelTier ?? DEFAULT_AGENT_VOTE.modelTier,
  tokenBudget: sug.tokenBudget || DEFAULT_AGENT_VOTE.tokenBudget,
  iterationLimit: sug.iterationLimit || DEFAULT_AGENT_VOTE.iterationLimit,
  reviewer: sug.reviewer ?? DEFAULT_AGENT_VOTE.reviewer,
  storyPoints: sug.storyPoints ?? null,
  lane: sug.lane ?? null,
});
