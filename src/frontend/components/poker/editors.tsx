// Task Poker UI: the vote form controls (option, lane, model, budget, reviewer, estimate).
import React, { useState } from 'react';
import { Box, Button, Checkbox, Icon, Inline, Label, Pressable, RadioGroup, Select, Stack, Text, Tooltip, xcss } from '@forge/react';
import { laneRiskWarning, type GuardReadiness, type LaneRef } from '../../../poker/domain/lanes';
import { laneFit, type FitReadiness, type LaneFit } from '../../../poker/domain/fit';
import { DEFAULT_POKER_SETTINGS as SETTINGS, hasHumanEffort, type ModelTier, type Option, type Reviewer, type SegmentKey } from '../../../poker/domain/types';
import { type Params, OPTIONS, TIER_SHORT, TIER_HINT, budgetOptions, iterationOptions, reviewerOptions, hint, pill, pillSelected, blockerOf, laneLabel, type Records } from './shared';

export const LanePicker = ({
  p,
  lanes,
  onChange,
  disabled,
  records,
  readiness,
  fit,
}: {
  p: Params;
  lanes: LaneRef[];
  onChange: (p: Params) => void;
  disabled?: boolean;
  records?: Records;
  readiness: GuardReadiness;
  fit?: FitReadiness;
}) => {
  const warning = laneRiskWarning(lanes.find((l) => l.key === p.lane) ?? null, readiness, p.reviewer);
  const laneFitNow = laneFit(lanes.find((l) => l.key === p.lane), fit);
  return lanes.length === 0 ? (
    <Text size="small" color="color.text.subtle">
      No lanes are set up, so this decision has no lane. A Jira admin can add lanes in Agent Delivery Loop settings (Next).
    </Text>
  ) : (
    <Stack space="space.050">
      <Label id="tp-lane-label" labelFor="tp-lane">
        Lane
      </Label>
      <RadioGroup
        aria-labelledby="tp-lane-label"
        name="tp-lane"
        isDisabled={disabled}
        options={lanes.map((l) => ({ label: laneLabel(l, records?.[l.key]), value: l.key }))}
        value={p.lane ?? undefined}
        onChange={(e) => onChange({ ...p, lane: (e.target.value as string) || null })}
      />
      {warning && (
        <Text size="small" color="color.text.warning">
          {warning}
        </Text>
      )}
      <FitLine fit={laneFitNow} />
    </Stack>
  );
};

/** Lane-vs-task fit: a warning on a mismatch, a quiet line otherwise. Never a blocker. */
export const FitLine = ({ fit }: { fit: LaneFit }) =>
  fit.status === 'na' ? null : (
    <Text size="small" color={fit.status === 'mismatch' ? 'color.text.warning' : 'color.text.subtle'}>
      {fit.reason}
    </Text>
  );

// ---------- building blocks

/** Compact delivery picker: icon buttons, the description in a tooltip. */
export const OptionCards = ({
  value,
  onChange,
  disabled,
  label = 'Who builds it?',
}: {
  value: Option | null;
  onChange: (o: Option) => void;
  disabled?: boolean;
  label?: string;
}) => (
  <Stack space="space.075">
    <Text size="small" weight="medium">
      {label}
    </Text>
    <Inline space="space.100" shouldWrap>
      {OPTIONS.map((o) => (
        <Tooltip key={o.value} content={o.text}>
          <Pressable
            xcss={value === o.value ? pillSelected : pill}
            isDisabled={disabled}
            onClick={() => onChange(o.value)}
          >
            <Inline space="space.075" alignBlock="center" shouldWrap>
              <Icon glyph={o.icon} label="" color={value === o.value ? 'color.icon.selected' : 'color.icon'} />
              <Text as="span" weight="medium" color={value === o.value ? 'color.text.selected' : 'color.text'}>
                {o.label}
              </Text>
              {/* Not by colour alone: a check (read out as "selected") marks the choice. */}
              {value === o.value && <Icon glyph="check-circle" label="selected" color="color.icon.selected" />}
            </Inline>
          </Pressable>
        </Tooltip>
      ))}
    </Inline>
  </Stack>
);

/** Section divider in the vote form. */
const divider = xcss({ height: '1px', backgroundColor: 'color.border' });
export const Divider = () => <Box xcss={divider} />;
// Model, tokens and iterations: the same compact select, so the row is one height.
const modelBox = xcss({ width: '64px' });
const budgetBox = xcss({ width: '92px' });
const tierOptions = SETTINGS.modelTiers.map((t) => ({ label: TIER_SHORT[t], value: t }));
const iterationsBox = xcss({ width: '60px' });
/** Story point cards: wide enough for two digits. */
const card = xcss({ width: '40px' });

/** Planning poker for human work: pick a card; pick it again to clear. */
export const EstimatePicker = ({
  value,
  onChange,
  disabled,
  label = 'Estimate (story points)',
  help,
}: {
  value: number | null;
  onChange: (n: number | null) => void;
  disabled?: boolean;
  label?: string;
  help?: string;
}) => (
  <Stack space="space.075">
    <Text size="small" weight="medium">
      {label}
    </Text>
    {help && hint(help)}
    <Inline space="space.050" shouldWrap>
      {SETTINGS.storyPointDeck.map((n) => (
        <Box key={n} xcss={card}>
          <Button shouldFitContainer isSelected={value === n} isDisabled={disabled} onClick={() => onChange(value === n ? null : n)}>
            {String(n)}
          </Button>
        </Box>
      ))}
    </Inline>
  </Stack>
);

/**
 * The agent or hybrid vote: the lane (optional in a vote, behind a checkbox), then model, budget
 * and iterations in one row, then who reviews and the human effort. Sections are divided by a line.
 */
export const ParamsEditor = ({
  p,
  onChange,
  disabled,
  lanes,
  readiness,
  blockedNote,
  records,
  fit,
  locked,
  laneOptional = false,
}: {
  p: Params;
  onChange: (p: Params) => void;
  disabled?: boolean;
  lanes: LaneRef[];
  readiness: GuardReadiness;
  fit?: FitReadiness;
  records?: Records;
  /** Shown under a blocker, e.g. that an earlier vote stays when this draft is not sent. */
  blockedNote?: string;
  /** Segments settled in a revote of the split ones: shown, not editable. */
  locked?: ReadonlySet<SegmentKey>;
  /** A vote may skip the lane: a checkbox turns the lane picker on. */
  laneOptional?: boolean;
}) => {
  const [laneOn, setLaneOn] = useState(!laneOptional || !!p.lane);
  const off = (k: SegmentKey) => disabled || !!locked?.has(k);
  if (p.option === 'human') {
    return <EstimatePicker value={p.storyPoints} onChange={(n) => onChange({ ...p, storyPoints: n })} disabled={off('storyPoints')} />;
  }
  if (p.option !== 'agent' && p.option !== 'hybrid') return null;
  const blocker = blockerOf(p, lanes, readiness, laneOptional);
  const showLane = lanes.length === 0 || laneOn || !!p.lane;
  return (
    <Stack space="space.150">
      {laneOptional && lanes.length > 0 && (
        <Checkbox
          name="tp-lane-on"
          label="Propose a lane"
          isChecked={showLane}
          isDisabled={off('lane')}
          onChange={() => {
            const next = !showLane;
            setLaneOn(next);
            if (!next && p.lane) onChange({ ...p, lane: null });
          }}
        />
      )}
      {showLane && <LanePicker p={p} lanes={lanes} onChange={onChange} disabled={off('lane')} records={records} readiness={readiness} fit={fit} />}
      <Divider />
      <Inline space="space.100" shouldWrap alignBlock="start">
        <Box xcss={modelBox}>
          <Stack space="space.050">
            <Label labelFor="tp-model">Model</Label>
            <Select
              inputId="tp-model"
              spacing="compact"
              isDisabled={off('modelTier')}
              options={tierOptions}
              value={tierOptions.find((o) => o.value === p.modelTier)}
              onChange={(o: { value: ModelTier }) => onChange({ ...p, modelTier: o.value })}
            />
          </Stack>
        </Box>
        <Box xcss={budgetBox}>
          <Stack space="space.050">
            <Label labelFor="tp-budget">Tokens ≤</Label>
            <Select
              inputId="tp-budget"
              spacing="compact"
              isDisabled={off('tokenBudget')}
              options={budgetOptions}
              value={budgetOptions.find((o) => o.value === p.tokenBudget)}
              onChange={(o: { value: number }) => onChange({ ...p, tokenBudget: o.value })}
            />
          </Stack>
        </Box>
        <Box xcss={iterationsBox}>
          <Stack space="space.050">
            <Label labelFor="tp-iterations">Iterations</Label>
            <Select
              inputId="tp-iterations"
              spacing="compact"
              isDisabled={off('iterationLimit')}
              options={iterationOptions}
              value={iterationOptions.find((o) => o.value === p.iterationLimit)}
              onChange={(o: { value: number }) => onChange({ ...p, iterationLimit: o.value })}
            />
          </Stack>
        </Box>
      </Inline>
      {hint(`${TIER_HINT[p.modelTier]} The agent stops at the token budget or after this many build, test and fix rounds.`)}
      <Divider />
      <Stack space="space.050">
        <Label id="tp-reviewer-label" labelFor="tp-reviewer">
          Who reviews the result?
        </Label>
        <RadioGroup
          aria-labelledby="tp-reviewer-label"
          name="tp-reviewer"
          isDisabled={off('reviewer')}
          options={reviewerOptions}
          value={p.reviewer}
          onChange={(e) => onChange({ ...p, reviewer: (e.target.value as Reviewer) ?? 'human' })}
        />
      </Stack>
      {hasHumanEffort(p) ? (
        <EstimatePicker
          label="Human effort (story points)"
          help={p.option === 'hybrid' ? 'Finishing the draft and reviewing the PR.' : "Reviewing the agent's PR."}
          value={p.storyPoints}
          onChange={(n) => onChange({ ...p, storyPoints: n })}
          disabled={off('storyPoints')}
        />
      ) : (
        hint('An AI reviewer checks the pull request; no person is planned, so there is nothing to estimate.')
      )}
      {blocker && (
        <Stack space="space.025">
          <Text size="small" color={blocker.field === 'reviewer' ? 'color.text.danger' : 'color.text.subtle'}>
            {blocker.text}
          </Text>
          {blockedNote && (
            <Text size="small" color="color.text.subtle">
              {blockedNote}
            </Text>
          )}
        </Stack>
      )}
    </Stack>
  );
};
