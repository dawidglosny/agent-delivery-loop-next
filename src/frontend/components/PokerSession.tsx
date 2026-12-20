// The Task Poker session UI. Used by the issue panel now and the project page later (TP-FR-53).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Heading,
  Icon,
  Inline,
  Label,
  Lozenge,
  Pressable,
  ProgressBar,
  RadioGroup,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
  Tooltip,
  User,
  xcss,
} from '@forge/react';
import { events, invoke, view as bridgeView } from '@forge/bridge';
import { localDay } from '../../shared/index-date';
import { IMPLEMENTER_NAME, isAutonomous, MODE_NAME } from '../../aifit/engine/lanes';
import { isRoutable, laneGuard, laneRiskWarning, toGuardReadiness, type GuardReadiness, type LaneRef } from '../../poker/domain/lanes';
import { laneFit, type FitReadiness, type LaneFit } from '../../poker/domain/fit';
import { decisionLabel } from '../../poker/domain/property';
import { domainList } from '../../aifit/copy';
import {
  DEFAULT_AGENT_VOTE,
  DEFAULT_POKER_SETTINGS as SETTINGS,
  hasHumanEffort,
  type ModelTier,
  type Option,
  type Reviewer,
  type Vote,
} from '../../poker/domain/types';
import type { SessionView } from '../../poker/domain/view';
import type { LaneEvidenceView, PokerEnvelope } from '../../poker/resolvers';
import { suggestionFromReadiness } from '../../shared/suggestion';
import { AgentBrief } from './AgentBrief';
import { AgentRun } from './AgentRun';
import { AIFIT_SCORED_EVENT, isScoredFor } from '../scoredEvent';

type Params = {
  option: Option | null;
  modelTier: ModelTier;
  tokenBudget: number;
  iterationLimit: number;
  reviewer: Reviewer;
  storyPoints: number | null;
  lane: string | null;
};

const OPTIONS: { value: Option; label: string; icon: 'person' | 'ai-agent' | 'people'; text: string }[] = [
  { value: 'human', label: 'Human', icon: 'person', text: 'A developer builds it. No agent involved. The team estimates in story points.' },
  { value: 'agent', label: 'Agent', icon: 'ai-agent', text: 'An AI agent implements it end to end; a reviewer checks the pull request.' },
  { value: 'hybrid', label: 'Hybrid', icon: 'people', text: 'An AI agent drafts it; a developer finishes and reviews.' },
];
const OPTION_LABEL: Record<Option, string> = { human: 'Human', agent: 'Agent', hybrid: 'Hybrid' };
const TIER_LABEL: Record<ModelTier, string> = { small: 'Small', medium: 'Medium', large: 'Large' };
const TIER_SHORT: Record<ModelTier, string> = { small: 'S', medium: 'M', large: 'L' };
const TIER_HINT: Record<ModelTier, string> = {
  small: 'Small model: cheapest, for small mechanical changes.',
  medium: 'Medium model: the default for most work.',
  large: 'Large model: most capable, for hard or cross-cutting work.',
};
const CONSENSUS: Record<string, { label: string; appearance: 'success' | 'moved' | 'removed' }> = {
  strong: { label: 'Strong', appearance: 'success' },
  majority: { label: 'Majority', appearance: 'moved' },
  split: { label: 'Split', appearance: 'removed' },
};

export const formatTokens = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${Math.round(n / 1000)}k`);
const budgetOptions = SETTINGS.tokenBudgets.map((n) => ({ label: `≤ ${formatTokens(n)} tokens`, value: n }));
const iterationOptions = SETTINGS.iterationLimits.map((n) => ({ label: `${n} iteration${n === 1 ? '' : 's'}`, value: n }));
const reviewerOptions = [
  { label: 'A person reviews the PR', value: 'human' },
  { label: 'Another agent reviews the PR', value: 'agent' },
];
const hint = (text: string) => (
  <Text size="small" color="color.text.subtle">
    {text}
  </Text>
);

// Every control in the vote form is 32px high, like a default Button and a compact Select:
// 2px padding + the 24px icon + a 2px border on both states, so selecting does not resize it.
const pillBase = {
  paddingBlock: 'space.025',
  paddingInline: 'space.150',
  borderRadius: 'border.radius.200',
  borderStyle: 'solid',
  borderWidth: 'border.width.selected',
} as const;
const pill = xcss({
  ...pillBase,
  borderColor: 'color.border',
  backgroundColor: 'elevation.surface',
  ':hover': { backgroundColor: 'elevation.surface.hovered' },
});
const pillSelected = xcss({
  ...pillBase,
  borderColor: 'color.border.selected',
  backgroundColor: 'color.background.selected',
  ':hover': { backgroundColor: 'color.background.selected.hovered' },
});
const shareBox = xcss({ width: '120px' });
const fieldBox = xcss({ width: '200px' });

const paramsFrom = (v: Partial<Vote> | null | undefined, fallbackOption: Option | null = null): Params => ({
  option: (v?.option as Option | undefined) ?? fallbackOption,
  modelTier: (v?.modelTier as ModelTier | null | undefined) ?? DEFAULT_AGENT_VOTE.modelTier,
  tokenBudget: v?.tokenBudget || DEFAULT_AGENT_VOTE.tokenBudget,
  iterationLimit: v?.iterationLimit || DEFAULT_AGENT_VOTE.iterationLimit,
  reviewer: (v?.reviewer as Reviewer | null | undefined) ?? DEFAULT_AGENT_VOTE.reviewer,
  storyPoints: (v?.storyPoints as number | null | undefined) ?? null,
  lane: (v?.lane as string | null | undefined) ?? null,
});

const payloadOf = (p: Params) =>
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
const blockerOf = (p: Params, lanes: LaneRef[], readiness: GuardReadiness): { field: 'lane' | 'reviewer'; text: string } | null => {
  if (p.option !== 'agent' && p.option !== 'hybrid') return null;
  const lane = lanes.find((l) => l.key === p.lane) ?? null;
  if (lanes.length > 0 && !lane) return { field: 'lane', text: 'Pick a lane.' };
  const g = laneGuard({ option: p.option, lane, reviewer: p.reviewer, readiness });
  return g.ok ? null : { field: 'reviewer', text: g.reason };
};

const laneLabel = (l: LaneRef, record?: string) =>
  [
    `${l.name} · ${isAutonomous(l) ? 'Autonomous' : 'Supervised'} · ${IMPLEMENTER_NAME[l.implementer]}, ${MODE_NAME[l.mode].toLowerCase()}, ${l.gateCount} gate${l.gateCount === 1 ? '' : 's'}`,
    record ? ` — ${record}` : '',
    l.scope?.length ? ` · Scope: ${l.scope.join('; ')}` : '',
  ].join('');

/** Track record per lane key (a hint from delivery outcomes), when loaded. */
type Records = Record<string, string> | undefined;

const LanePicker = ({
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
      No lanes are set up, so this decision has no lane. A Jira admin can add lanes in AI-Fit settings (Next).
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
const FitLine = ({ fit }: { fit: LaneFit }) =>
  fit.status === 'na' ? null : (
    <Text size="small" color={fit.status === 'mismatch' ? 'color.text.warning' : 'color.text.subtle'}>
      {fit.reason}
    </Text>
  );

// ---------- building blocks

/** Compact delivery picker: icon buttons, the description in a tooltip. */
const OptionCards = ({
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
            <Inline space="space.075" alignBlock="center">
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
const EstimatePicker = ({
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

const ParamsEditor = ({
  p,
  onChange,
  disabled,
  lanes,
  readiness,
  blockedNote,
  records,
  fit,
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
}) => {
  if (p.option === 'human') {
    return <EstimatePicker value={p.storyPoints} onChange={(n) => onChange({ ...p, storyPoints: n })} disabled={disabled} />;
  }
  if (p.option !== 'agent' && p.option !== 'hybrid') return null;
  const blocker = blockerOf(p, lanes, readiness);
  return (
    <Stack space="space.150">
      <LanePicker p={p} lanes={lanes} onChange={onChange} disabled={disabled} records={records} readiness={readiness} fit={fit} />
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
                    isDisabled={disabled}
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
              isDisabled={disabled}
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
              isDisabled={disabled}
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
          isDisabled={disabled}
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
          disabled={disabled}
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

const Participants = ({ s }: { s: NonNullable<SessionView['session']> }) => (
  <Inline space="space.150" shouldWrap>
    {s.participants.map((p) => (
      <Inline key={p.accountId} space="space.050" alignBlock="center">
        <User accountId={p.accountId} />
        <Lozenge appearance={p.hasVoted ? 'success' : 'default'}>{p.hasVoted ? 'Voted' : 'Waiting'}</Lozenge>
      </Inline>
    ))}
  </Inline>
);

/** "KAN-28" or "KAN-28 and KAN-29". */
const keyList = (keys: string[]) => (keys.length > 1 ? `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}` : keys[0]);

const ReadinessLine = ({ r, note }: { r: SessionView['readiness']; note: SessionView['readinessNote'] }) =>
  r ? (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge appearance={r.band === 'agent' ? 'success' : r.band === 'hybrid' ? 'moved' : 'removed'}>{`AI-Fit ${r.score}/100`}</Lozenge>
      {r.gapCount > 0 && <Lozenge appearance="removed">{`${r.gapCount} gap${r.gapCount === 1 ? '' : 's'}`}</Lozenge>}
      {r.bandCapped && <Lozenge appearance="removed">Capped by risk</Lozenge>}
      {r.bandCapped && (r.capDomains?.length ?? 0) > 0 && (
        <Text size="small" color="color.text.subtle">{`Touches ${domainList(r.capDomains ?? [])}: a person reviews it.`}</Text>
      )}
      {r.gapCount > 0 && <Text size="small" color="color.text.subtle">The AI-Fit panel lists the gaps and how to fix them.</Text>}
    </Inline>
  ) : (
    <Text size="small" color="color.text.subtle">
      {note ?? 'No AI-Fit score yet.'}
    </Text>
  );

const paramsText = (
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

// ---------- main component

export const PokerSession = () => {
  const [res, setRes] = useState<PokerEnvelope<SessionView> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<Params>(paramsFrom(null));
  const [final, setFinal] = useState<Params | null>(null);
  const [note, setNote] = useState('');
  const [tick, setTick] = useState(0);
  const [evidence, setEvidence] = useState<LaneEvidenceView | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const offset = useRef(0);

  const last = useRef('');
  const lastNote = useRef<string | null | undefined>(undefined);
  /** Bumped by every action: a poll that started before an action never overwrites its result. */
  const actions = useRef(0);
  /** A view was shown: later errors become a notice instead of replacing the whole panel. */
  const shown = useRef(false);
  /** Background refresh: no busy state, and no re-render when nothing changed. True when it changed. */
  const poll = useCallback(async (): Promise<boolean> => {
    const startedAt = actions.current;
    try {
      const r = (await invoke('poker.getSession', { background: true })) as PokerEnvelope<SessionView>;
      if (!r.ok || actions.current !== startedAt) return false;
      // The server leaves the unchanging "why no score" note out of a poll: keep the last one.
      if (r.data.readinessNote === undefined && !r.data.readiness) {
        const prev = lastNote.current;
        if (prev !== undefined) r.data = { ...r.data, readinessNote: prev };
      }
      lastNote.current = r.data.readinessNote;
      const key = JSON.stringify({ ...r.data, serverTime: '' });
      if (key === last.current) return false;
      last.current = key;
      offset.current = Date.parse(r.data.serverTime) - Date.now();
      setRes(r);
      setNotice(null); // the view moved on: an earlier "session has changed" note no longer applies (QA L3)
      return true;
    } catch {
      return false; // keep the current view; the next poll retries
    }
  }, []);

  const call = useCallback(async (fn: string, payload?: Record<string, unknown>) => {
    actions.current += 1;
    setBusy(true);
    // Once a view is shown, a failed action keeps it (and the vote draft) and says what went wrong.
    const failWith = (r: PokerEnvelope<SessionView> & { ok: false }) => (shown.current ? setNotice(r.error.message) : setRes(r));
    try {
      const r = (await invoke(`poker.${fn}`, payload)) as PokerEnvelope<SessionView>;
      if (r.ok) {
        shown.current = true;
        offset.current = Date.parse(r.data.serverTime) - Date.now();
        last.current = JSON.stringify({ ...r.data, serverTime: '' });
        lastNote.current = r.data.readinessNote;
        setRes(r);
        setNotice(null);
      } else if (['INVALID_STATE', 'ROUND_MISMATCH', 'TIMER_EXPIRED', 'NO_VOTES', 'VALIDATION', 'PROPERTY_WRITE_FAILED', 'RATE_LIMITED'].includes(r.error.code)) {
        setNotice(r.error.message);
        if (r.error.code !== 'VALIDATION' && r.error.code !== 'PROPERTY_WRITE_FAILED') {
          const again = (await invoke('poker.getSession')) as PokerEnvelope<SessionView>;
          if (again.ok) {
            lastNote.current = again.data.readinessNote;
            last.current = JSON.stringify({ ...again.data, serverTime: '' });
            setRes(again);
            // The refresh is done: say so instead of leaving "Refreshing…" up (QA L3).
            if (r.error.message.endsWith('Refreshing…')) setNotice('Someone changed this session. You now see the latest state: try again if you still need to.');
          }
        }
      } else failWith(r);
    } catch {
      failWith({ ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Retry.' } });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void call('getSession');
  }, [call]);

  // KAN-14: when the AI-Fit panel stores a new score for this work item, re-read the view
  // in the background, so the score replaces the missing-score note without a page reload.
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void bridgeView
      .getContext()
      .then((c) => {
        const raw = (c.extension as { issue?: { id?: string | number } } | undefined)?.issue?.id;
        const issueId = raw === undefined || raw === null ? null : String(raw);
        if (!active || !issueId) return;
        return events
          .on(AIFIT_SCORED_EVENT, async (payload?: unknown) => {
            if (isScoredFor(payload, issueId)) await poll();
          })
          .then((sub) => {
            if (active) unsubscribe = () => sub.unsubscribe();
            else sub.unsubscribe();
          });
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [poll]);

  const view = res?.ok ? res.data : null;
  const s = view?.session ?? null;

  // Keep the local vote in sync with the server copy when the round changes.
  useEffect(() => {
    setDraft(paramsFrom(view?.me.myVote));
    setConfirmCancel(false);
  }, [s?.id, s?.round]); // eslint-disable-line react-hooks/exhaustive-deps

  // Prefill the finalize form from the suggestion once per reveal (TP-FR-25).
  useEffect(() => {
    if (s?.state === 'REVEALED' && s.result) {
      const sug = s.result.suggested;
      setFinal({
        option: sug.option,
        modelTier: sug.modelTier ?? DEFAULT_AGENT_VOTE.modelTier,
        tokenBudget: sug.tokenBudget || DEFAULT_AGENT_VOTE.tokenBudget,
        iterationLimit: sug.iterationLimit || DEFAULT_AGENT_VOTE.iterationLimit,
        reviewer: sug.reviewer ?? DEFAULT_AGENT_VOTE.reviewer,
        storyPoints: sug.storyPoints ?? null,
        lane: sug.lane ?? null,
      });
      setNote('');
    }
  }, [s?.state, s?.round]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lane track record: loaded once, only while lanes are being chosen (one search, cached per user).
  const needsEvidence = !!s && (s.state === 'VOTING' || s.state === 'REVEALED') && (view?.lanes?.length ?? 0) > 0;
  useEffect(() => {
    if (!needsEvidence || evidence) return;
    void (invoke('poker.laneEvidence') as Promise<PokerEnvelope<LaneEvidenceView>>)
      .then((r) => setEvidence(r.ok ? r.data : { available: false, text: 'Track record unavailable.' }))
      .catch(() => setEvidence({ available: false, text: 'Track record unavailable.' }));
  }, [needsEvidence]); // eslint-disable-line react-hooks/exhaustive-deps
  const records = evidence?.available ? evidence.perLane : undefined;

  // Polling fallback (Task Poker §7.5). While a vote is open: every 5 s, slowing to 20 s while
  // nothing changes. Otherwise every 30 s, so a start, reopen or cancel by someone else shows up.
  useEffect(() => {
    const open = !!s && s.state !== 'DECIDED';
    let delay = open ? 5_000 : 30_000;
    let t: ReturnType<typeof setTimeout>;
    let active = true;
    const next = () => {
      t = setTimeout(async () => {
        const changed = await poll();
        if (!active) return;
        if (open) delay = changed ? 5_000 : Math.min(20_000, Math.round(delay * 1.5));
        next();
      }, delay);
    };
    next();
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [s?.state, poll]); // eslint-disable-line react-hooks/exhaustive-deps

  // Countdown (TP-FR-31/32): re-render every second, refetch at zero.
  const remaining = useMemo(() => {
    if (!s?.timerEndsAt || s.state !== 'VOTING') return null;
    return Math.max(0, Math.ceil((Date.parse(s.timerEndsAt) - (Date.now() + offset.current)) / 1000));
  }, [s?.timerEndsAt, s?.state, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (remaining === null) return;
    if (remaining === 0) {
      void poll();
      return;
    }
    const t = setTimeout(() => setTick((x) => x + 1), 1000);
    return () => clearTimeout(t);
  }, [remaining, poll]);

  if (!res) return <Spinner label="Loading Task Poker" />;
  if (!res.ok) {
    return (
      <SectionMessage appearance="error" title="Task Poker couldn't load">
        <Text>{res.error.message}</Text>
        <Button onClick={() => void call('getSession')}>Retry</Button>
      </SectionMessage>
    );
  }

  const me = view!.me;
  const lanes = view!.lanes ?? [];
  const guardReadiness = toGuardReadiness(view!.readiness);
  const canAct = me.role !== 'viewer';
  const canFacilitate = me.role === 'facilitator' || me.role === 'admin';
  const Notice = notice ? (
    <SectionMessage appearance="warning">
      <Text>{notice}</Text>
    </SectionMessage>
  ) : null;

  // ---------- no session
  if (!s) {
    return (
      <Stack space="space.150">
        <Heading size="small">Decide how this work gets delivered</Heading>
        <Text>Your team votes: a human, an AI agent, or both. The decision is saved on the work item.</Text>
        <ReadinessLine r={view!.readiness} note={view!.readinessNote} />
        {Notice}
        {canAct ? (
          <Inline>
            <Button appearance="primary" onClick={() => void call('startSession')} isDisabled={busy}>
              Start Task Poker
            </Button>
          </Inline>
        ) : (
          <Text size="small" color="color.text.subtle">
            You need edit permission on this work item to vote
          </Text>
        )}
      </Stack>
    );
  }

  // Cancel while voting or revealed: a confirm step, then the session and its votes go.
  const CancelSession = canFacilitate ? (
    confirmCancel ? (
      <SectionMessage appearance="warning" title="Cancel this session?">
        <Text>
          {s.decision
            ? 'The votes are discarded. The earlier decision stays on the work item.'
            : 'The votes are discarded and no decision is saved.'}
        </Text>
        <Inline space="space.100">
          <Button
            appearance="danger"
            isDisabled={busy}
            onClick={() => {
              setConfirmCancel(false);
              void call('cancel', { clearDecision: false });
            }}
          >
            Cancel session
          </Button>
          <Button appearance="subtle" isDisabled={busy} onClick={() => setConfirmCancel(false)}>
            Keep the session
          </Button>
        </Inline>
      </SectionMessage>
    ) : (
      <Inline>
        <Button appearance="subtle" isDisabled={busy} onClick={() => setConfirmCancel(true)}>
          Cancel session
        </Button>
      </Inline>
    )
  ) : null;

  const header = (
    <Stack space="space.100">
      <Heading size="small">Delegate this work to a human, an agent or both?</Heading>
      <ReadinessLine r={view!.readiness} note={view!.readinessNote} />
    </Stack>
  );

  // ---------- voting
  if (s.state === 'VOTING') {
    const vote = (p: Params) => {
      setDraft(p);
      // A vote that cannot pass (no lane, or the risk rule) is not sent; the editor says why. The server checks again.
      if (p.option && !blockerOf(p, lanes, guardReadiness)) void call('castVote', { round: s.round, ...payloadOf(p) });
    };
    return (
      <Stack space="space.200">
        {header}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text weight="medium">{`${s.votedCount} of ${s.participantCount} voted`}</Text>
          <Text size="small" color="color.text.subtle">
            · votes stay hidden until reveal
          </Text>
          {remaining !== null && <Lozenge appearance="inprogress">{`${remaining}s left`}</Lozenge>}
        </Inline>
        <Participants s={s} />
        {Notice}
        {canAct ? (
          <Stack space="space.150">
            <OptionCards label="Your vote: who builds it?" value={draft.option} onChange={(o) => vote({ ...draft, option: o })} disabled={busy} />
            <ParamsEditor
              p={draft}
              onChange={vote}
              disabled={busy}
              lanes={lanes}
              readiness={guardReadiness}
              fit={view!.readiness}
              records={records}
              blockedNote={me.myVote ? 'Not sent: your earlier vote stays.' : undefined}
            />
          </Stack>
        ) : (
          <Text size="small" color="color.text.subtle">
            You need edit permission on this work item to vote
          </Text>
        )}
        {canFacilitate ? (
          <Inline space="space.100" shouldWrap>
            <Button appearance="primary" onClick={() => void call('reveal', { round: s.round })} isDisabled={busy || s.votedCount === 0}>
              Reveal votes
            </Button>
            <Button onClick={() => void call('resetRound')} isDisabled={busy}>
              Reset
            </Button>
            <Button appearance="subtle" onClick={() => void call('startTimer', { seconds: 10 })} isDisabled={busy}>
              10s
            </Button>
            <Button appearance="subtle" onClick={() => void call('startTimer', { seconds: 60 })} isDisabled={busy}>
              1m
            </Button>
          </Inline>
        ) : (
          <Text size="small" color="color.text.subtle">
            Only the facilitator can reveal votes
          </Text>
        )}
        <Text size="small" color="color.text.subtle">
          After finalize, the decision is saved on the work item: the agent setup, and the story point estimate of any human work: building it, or reviewing the agent's PR.
        </Text>
        {CancelSession}
      </Stack>
    );
  }

  // ---------- revealed
  if (s.state === 'REVEALED' && s.result) {
    const r = s.result;
    const consensus = CONSENSUS[r.consensusLabel]!;
    const aiFit = suggestionFromReadiness(view!.readiness);
    return (
      <Stack space="space.200">
        {header}
        <Inline space="space.100" alignBlock="center">
          <Heading size="xsmall">Results</Heading>
          <Lozenge appearance={consensus.appearance}>{`${r.winner ? `${r.consensusPct}% ` : ''}${consensus.label}`}</Lozenge>
          {!r.winner && <Lozenge appearance="removed">Tie</Lozenge>}
        </Inline>
        {r.consensusLabel === 'split' && (
          <Text size="small" color="color.text.subtle">
            Consider a revote.
          </Text>
        )}
        {(r.notCounted?.length ?? 0) > 0 && (
          <Stack space="space.050">
            <Text size="small" color="color.text.subtle">
              {r.notCounted!.length === 1
                ? 'Not counted: this voter no longer has Edit permission on this work item.'
                : `Not counted: these ${r.notCounted!.length} voters no longer have Edit permission on this work item.`}
            </Text>
            <Inline space="space.100" shouldWrap>
              {r.notCounted!.map((id) => (
                <User key={id} accountId={id} />
              ))}
            </Inline>
          </Stack>
        )}
        <Stack space="space.075">
          {(['agent', 'hybrid', 'human'] as Option[]).map((o) => (
            <Inline key={o} space="space.100" alignBlock="center">
              <Box xcss={xcss({ width: '64px' })}>
                <Text>{OPTION_LABEL[o]}</Text>
              </Box>
              <Box xcss={shareBox}>
                <ProgressBar value={r.totalVotes ? r.distribution[o] / r.totalVotes : 0} ariaLabel={`${OPTION_LABEL[o]} votes`} />
              </Box>
              <Badge>{r.distribution[o]}</Badge>
            </Inline>
          ))}
        </Stack>
        {r.suggested.storyPoints !== null && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text size="small" weight="medium">
              {r.suggested.option === 'human' ? 'Human estimates' : `Human effort estimates (${OPTION_LABEL[r.suggested.option ?? 'agent']} votes)`}
            </Text>
            {(s.votes ?? [])
              .filter((v) => v.option === r.suggested.option && hasHumanEffort(v) && typeof v.storyPoints === 'number')
              .map((v) => (
                <Badge key={v.voterId}>{v.storyPoints as number}</Badge>
              ))}
            <Text size="small" color="color.text.subtle">{`→ suggested ${r.suggested.storyPoints} SP`}</Text>
          </Inline>
        )}
        {lanes.length > 0 && (s.votes ?? []).some((v) => v.lane) && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text size="small" weight="medium">
              Lanes
            </Text>
            {lanes
              .map((l) => ({ l, n: (s.votes ?? []).filter((v) => v.option !== 'human' && v.lane === l.key).length }))
              .filter((x) => x.n > 0)
              .map((x) => (
                <Lozenge key={x.l.key}>{`${x.l.name} ${x.n}`}</Lozenge>
              ))}
            {r.suggested.lane ? (
              <Text size="small" color="color.text.subtle">{`→ suggested ${lanes.find((l) => l.key === r.suggested.lane)?.name ?? r.suggested.lane}`}</Text>
            ) : (
              <Text size="small" color="color.text.subtle">
                → no lane suggested; pick one
              </Text>
            )}
          </Inline>
        )}
        {lanes.length > 0 && evidence && (
          <Text size="small" color="color.text.subtle">
            {evidence.text}
          </Text>
        )}
        {aiFit && (
          <SectionMessage appearance="discovery">
            <Text>{aiFit.text}</Text>
          </SectionMessage>
        )}
        <Stack space="space.075">
          {(s.votes ?? []).map((v) => (
            <Inline key={v.voterId} space="space.100" alignBlock="center" shouldWrap>
              <User accountId={v.voterId} />
              <Lozenge appearance="inprogress">{OPTION_LABEL[v.option]}</Lozenge>
              <Text size="small" color="color.text.subtle">
                {paramsText(v, lanes)}
              </Text>
            </Inline>
          ))}
        </Stack>
        {Notice}
        {canFacilitate && final ? (
          <Stack space="space.150">
            <Heading size="xsmall">Suggested decision</Heading>
            <OptionCards label="Who builds it?" value={final.option} onChange={(o) => setFinal({ ...final, option: o })} disabled={busy} />
            {!final.option && (
              <Text size="small" color="color.text.danger">
                It's a tie. Pick the option.
              </Text>
            )}
            <ParamsEditor p={final} onChange={setFinal} disabled={busy} lanes={lanes} readiness={guardReadiness} fit={view!.readiness} records={records} />
            <Stack space="space.050">
              <Label labelFor="tp-note">Note (optional)</Label>
              <Textfield id="tp-note" value={note} maxLength={280} onChange={(e) => setNote(String(e.target.value ?? ''))} />
            </Stack>
            <Inline space="space.100">
              <Button
                appearance="primary"
                isDisabled={busy || !final.option || blockerOf(final, lanes, guardReadiness) !== null}
                onClick={() => void call('finalize', { round: s.round, ...payloadOf(final), note })}
              >
                Finalize decision
              </Button>
              <Button onClick={() => void call('revote')} isDisabled={busy}>
                Revote
              </Button>
            </Inline>
          </Stack>
        ) : (
          <Text size="small" color="color.text.subtle">
            Waiting for the facilitator to finalize.
          </Text>
        )}
        {CancelSession}
      </Stack>
    );
  }

  // ---------- decided
  const d = s.decision;
  const laneState = s.laneState;
  const routable = !laneState || isRoutable(laneState.status);
  return (
    <Stack space="space.150">
      {header}
      {d ? (
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance="success" isBold>
              {decisionLabel(d, true, lanes.find((l) => l.key === d.lane)?.name)}
            </Lozenge>
            <Text size="small" color="color.text.subtle">{`${d.consensusPct}% consensus · ${d.voteCount} votes`}</Text>
          </Inline>
          <Text>{paramsText(d, lanes)}</Text>
          {d.option !== 'human' && <FitLine fit={laneFit(lanes.find((l) => l.key === d.lane), view!.readiness)} />}
          {d.note && <Text>{`Note: ${d.note}`}</Text>}
          <Inline space="space.050" alignBlock="center">
            <Text size="small" color="color.text.subtle">
              Decided by
            </Text>
            <User accountId={d.decidedBy} />
            <Text size="small" color="color.text.subtle">{`on ${localDay(d.decidedAt)}`}</Text>
          </Inline>
        </Stack>
      ) : (
        <Text>Decided.</Text>
      )}
      {d && d.option !== 'human' && !!view!.readiness?.blockers?.length && (
        <SectionMessage appearance="warning" title="Blocked by open work">
          <Text>{`Blocked by ${keyList(view!.readiness.blockers)} (open). Finish the blocking work before handing this off.`}</Text>
        </SectionMessage>
      )}
      {laneState && !routable && laneState.reason && (
        <SectionMessage appearance="warning" title="Not ready to hand off">
          <Text>{laneState.reason}</Text>
          {canFacilitate && (
            <Button onClick={() => void call('reopen')} isDisabled={busy}>
              Re-decide
            </Button>
          )}
        </SectionMessage>
      )}
      {d && d.option !== 'human' && routable && <AgentBrief />}
      {d && d.option !== 'human' && <AgentRun decidedAt={d.decidedAt} />}
      {Notice}
      {canFacilitate &&
        (confirmClear ? (
          // Clearing removes the decision for good: a confirm step that says what goes.
          <SectionMessage appearance="warning" title="Clear this decision?">
            <Text>
              The decision is removed from the work item, so it leaves JQL and the Delegation board. The session and its
              votes are deleted too. Recorded runs and reviews stay. This can't be undone.
            </Text>
            <Inline space="space.100">
              <Button
                appearance="danger"
                isDisabled={busy}
                onClick={() => {
                  setConfirmClear(false);
                  void call('cancel', { clearDecision: true });
                }}
              >
                Clear decision
              </Button>
              <Button appearance="subtle" isDisabled={busy} onClick={() => setConfirmClear(false)}>
                Keep the decision
              </Button>
            </Inline>
          </SectionMessage>
        ) : (
          <Inline space="space.100">
            <Button onClick={() => void call('reopen')} isDisabled={busy}>
              Reopen
            </Button>
            <Button appearance="subtle" onClick={() => setConfirmClear(true)} isDisabled={busy}>
              Cancel and clear decision
            </Button>
          </Inline>
        ))}
    </Stack>
  );
};
