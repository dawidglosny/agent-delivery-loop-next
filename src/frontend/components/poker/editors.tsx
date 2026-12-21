// Task Poker UI: the vote form controls (option, lane, model, budget, reviewer, estimate).
import React from 'react';
import { Box, Button, ButtonGroup, Icon, Inline, Label, Pressable, RadioGroup, Select, Stack, Text, Tooltip, xcss } from '@forge/react';
import { laneRiskWarning, type GuardReadiness, type LaneRef } from '../../../poker/domain/lanes';
import { laneFit, type FitReadiness, type LaneFit } from '../../../poker/domain/fit';
import { DEFAULT_POKER_SETTINGS as SETTINGS, hasHumanEffort, type Option, type Reviewer, type SegmentKey } from '../../../poker/domain/types';
import { type Params, OPTIONS, TIER_SHORT, TIER_HINT, budgetOptions, iterationOptions, reviewerOptions, hint, pill, pillSelected, fieldBox, blockerOf, laneLabel, type Records } from './shared';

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
              <Text weight="medium" color={value === o.value ? 'color.text.selected' : 'color.text'}>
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
    <Inline space="space.075" shouldWrap>
      {SETTINGS.storyPointDeck.map((n) => (
        <Button
          key={n}
          isSelected={value === n}
          iconBefore={value === n ? 'check' : undefined}
          isDisabled={disabled}
          onClick={() => onChange(value === n ? null : n)}
        >
          {String(n)}
        </Button>
      ))}
    </Inline>
  </Stack>
);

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
}) => {
  const off = (k: SegmentKey) => disabled || !!locked?.has(k);
  if (p.option === 'human') {
    return <EstimatePicker value={p.storyPoints} onChange={(n) => onChange({ ...p, storyPoints: n })} disabled={off('storyPoints')} />;
  }
  if (p.option !== 'agent' && p.option !== 'hybrid') return null;
  const blocker = blockerOf(p, lanes, readiness);
  return (
    <Stack space="space.150">
      <LanePicker p={p} lanes={lanes} onChange={onChange} disabled={off('lane')} records={records} readiness={readiness} fit={fit} />
      <Inline space="space.200" shouldWrap alignBlock="start">
        <Box xcss={fieldBox}>
          <Stack space="space.050">
            <Text size="small" weight="medium">
              Model tier
            </Text>
            <ButtonGroup label="Model tier">
              {SETTINGS.modelTiers.map((t) => (
                <Tooltip key={t} content={TIER_HINT[t]}>
                  <Button
                    isSelected={p.modelTier === t}
                    iconBefore={p.modelTier === t ? 'check' : undefined}
                    isDisabled={off('modelTier')}
                    onClick={() => onChange({ ...p, modelTier: t })}
                  >
                    {TIER_SHORT[t]}
                  </Button>
                </Tooltip>
              ))}
            </ButtonGroup>
            {hint(TIER_HINT[p.modelTier])}
          </Stack>
        </Box>
        <Box xcss={fieldBox}>
          <Stack space="space.050">
            <Label labelFor="tp-budget">Token budget</Label>
            <Select
              inputId="tp-budget"
              spacing="compact"
              isDisabled={off('tokenBudget')}
              options={budgetOptions}
              value={budgetOptions.find((o) => o.value === p.tokenBudget)}
              onChange={(o: { value: number }) => onChange({ ...p, tokenBudget: o.value })}
            />
            {hint('The agent stops once it has used this many tokens.')}
          </Stack>
        </Box>
        <Box xcss={fieldBox}>
          <Stack space="space.050">
            <Label labelFor="tp-iterations">Iteration limit</Label>
            <Select
              inputId="tp-iterations"
              spacing="compact"
              isDisabled={off('iterationLimit')}
              options={iterationOptions}
              value={iterationOptions.find((o) => o.value === p.iterationLimit)}
              onChange={(o: { value: number }) => onChange({ ...p, iterationLimit: o.value })}
            />
            {hint('Build, test and fix rounds before the agent stops.')}
          </Stack>
        </Box>
      </Inline>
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
        {hint(
          p.reviewer === 'human'
            ? 'A person approves the pull request before it merges, so estimate their effort below.'
            : 'An AI reviewer checks the pull request; no person is planned, so there is nothing to estimate.',
        )}
      </Stack>
      {hasHumanEffort(p) && (
        <EstimatePicker
          label="Human effort (story points)"
          help={p.option === 'hybrid' ? 'Finishing the draft and reviewing the PR.' : "Reviewing the agent's PR."}
          value={p.storyPoints}
          onChange={(n) => onChange({ ...p, storyPoints: n })}
          disabled={off('storyPoints')}
        />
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

