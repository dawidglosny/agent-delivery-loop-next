// Task Poker UI: the saved decision. Title and what it means, the overall effort, the decision in
// four tiles, readiness, the hand-off actions (Reopen and Cancel in a "•••" menu), then how the
// team voted and the agent run as collapsible sections, and who decided in the footer.
import React, { useState, type ReactNode } from 'react';
import { Box, Button, Heading, Inline, Lozenge, Popup, Pressable, SectionMessage, Stack, Text, User, xcss } from '@forge/react';
import { localDay } from '../../../shared/index-date';
import { isAutonomous } from '../../../aifit/engine/lanes';
import { isRoutable } from '../../../poker/domain/lanes';
import { laneFit } from '../../../poker/domain/fit';
import { overallOf, segmentsOf } from '../../../poker/domain/segments';
import { DEFAULT_POKER_SETTINGS as SETTINGS, type Decision } from '../../../poker/domain/types';
import { AgentBrief } from '../AgentBrief';
import { AgentRun, type RunSummary } from '../AgentRun';
import { formatTokens, keyList, OPTION_LABEL, TIER_SHORT, type ViewProps } from './shared';
import { Divider, FitLine } from './editors';
import { OverallEffort, SegmentRow } from './ResultsView';

const tile = xcss({ width: '50%', padding: 'space.150', borderRadius: 'border.radius.200', backgroundColor: 'color.background.neutral.subtle', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width' });
const footer = xcss({ padding: 'space.100', borderRadius: 'border.radius.100', backgroundColor: 'color.background.neutral' });
const menuBox = xcss({ padding: 'space.050' });
const fullWidth = xcss({ width: '100%', paddingBlock: 'space.075' });

/** What the decided option means, under the title. */
const meaning = (d: Decision) =>
  d.option === 'human'
    ? 'A person builds it. No agent involved.'
    : d.option === 'hybrid'
    ? 'Agent drafts, a person finishes and reviews the PR.'
    : d.reviewer === 'agent'
    ? 'An agent builds it; another agent reviews the PR.'
    : 'An agent builds it; a person reviews the PR.';

const Tile = ({ label, value }: { label: string; value: string }) => (
  <Box xcss={tile}>
    <Stack space="space.050">
      <Text size="small" color="color.text.subtle">
        {label}
      </Text>
      <Text weight="semibold">{value}</Text>
    </Stack>
  </Box>
);

const hidden = xcss({ display: 'none' });

/**
 * A section that opens and closes: its title on the left, a one-line summary on the right.
 * `keepMounted` keeps a closed section's content loaded (the agent run feeds the summary and the record form).
 */
const Section = ({ title, summary, children, keepMounted = false }: { title: string; summary: string; children: ReactNode; keepMounted?: boolean }) => {
  const [open, setOpen] = useState(false);
  return (
    <Stack space="space.100">
      <Pressable xcss={fullWidth} onClick={() => setOpen(!open)}>
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Text as="span" weight="medium">{`${open ? '▾' : '▸'} ${title}`}</Text>
          <Text as="span" size="small" color="color.text.subtle">
            {summary}
          </Text>
        </Inline>
      </Pressable>
      {keepMounted ? <Box xcss={open ? undefined : hidden}>{children}</Box> : open && children}
    </Stack>
  );
};

export const DecidedView = ({ s, view, lanes, canFacilitate, busy, call, notice }: ViewProps) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const [menu, setMenu] = useState(false);
  const [recording, setRecording] = useState(false);
  const [run, setRun] = useState<RunSummary | null>(null);
  const d = s.decision;
  const laneState = s.laneState;
  const routable = !laneState || isRoutable(laneState.status);
  if (!d) return <Text>Decided.</Text>;

  const lane = lanes.find((l) => l.key === d.lane);
  const agentWork = d.option !== 'human';
  const votes = s.votes ?? [];
  const r = s.result;
  const segments = r && votes.length ? segmentsOf(votes, r, SETTINGS, lanes.length > 0) : [];
  const overall = r && votes.length ? overallOf(votes, r, segments, SETTINGS) : null;
  const name = (id: string) => s.names?.[id] ?? null;
  const executor = r?.binding?.executorId;
  const bindingCount = executor && votes.some((v) => v.voterId === executor) ? 1 : 0;
  const decider = name(d.decidedBy);

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="start" spread="space-between">
        <Stack space="space.050">
          <Heading size="medium">{`${OPTION_LABEL[d.option]}${lane ? ` · ${lane.name} lane` : ''}`}</Heading>
          <Text color="color.text.subtle">{meaning(d)}</Text>
        </Stack>
        <Lozenge appearance="success" maxWidth={160}>✓ Decided</Lozenge>
      </Inline>
      <Divider />
      {overall && r && <OverallEffort o={overall} votes={votes} s={s} name={(id) => name(id) ?? 'A voter'} decided={d} />}
      {overall && <Divider />}
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="stretch">
          <Tile label="Who builds" value={OPTION_LABEL[d.option]} />
          {agentWork ? (
            <Tile label="Lane" value={lane ? `${lane.name} · ${isAutonomous(lane) ? 'autonomous' : 'supervised'}, ${lane.gateCount} gate${lane.gateCount === 1 ? '' : 's'}` : 'No lane'} />
          ) : (
            <Tile label="Estimate" value={typeof d.storyPoints === 'number' ? `${d.storyPoints} SP` : 'Not estimated'} />
          )}
        </Inline>
        {agentWork && (
          <Inline space="space.100" alignBlock="stretch">
            <Tile label="Agent budget" value={`≤ ${formatTokens(d.tokenBudget)} tokens · ${d.iterationLimit} iterations · ${d.modelTier ? TIER_SHORT[d.modelTier] : '—'}`} />
            <Tile
              label="Review"
              value={d.reviewer === 'agent' ? 'Agent reviews PR' : `Person reviews PR${typeof d.storyPoints === 'number' ? ` · ${d.storyPoints} SP` : ''}`}
            />
          </Inline>
        )}
      </Stack>
      {d.note && <Text>{`Note: ${d.note}`}</Text>}
      {view.readiness && (
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={view.readiness.band === 'agent' ? 'success' : view.readiness.band === 'hybrid' ? 'moved' : 'removed'}>{`AI-Fit ${view.readiness.score}/100`}</Lozenge>
          {view.readiness.gapCount > 0 && <Lozenge appearance="removed">{`${view.readiness.gapCount} gap${view.readiness.gapCount === 1 ? '' : 's'}`}</Lozenge>}
          {view.readiness.gapCount > 0 && agentWork && (
            <Text as="span" size="small" color="color.text.subtle">
              Fix before hand-off: the AI-Fit panel lists the gaps.
            </Text>
          )}
        </Inline>
      )}
      {agentWork && <FitLine fit={laneFit(lane, view.readiness)} />}
      {agentWork && !!view.readiness?.blockers?.length && (
        <SectionMessage appearance="warning" title="Blocked by open work">
          <Text>{`Blocked by ${keyList(view.readiness.blockers)} (open). Finish the blocking work before handing this off.`}</Text>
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
      <Divider />
      <Stack space="space.075">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {agentWork && routable && <AgentBrief bare />}
            {agentWork && run?.canRecord && <Button onClick={() => setRecording(true)}>Record run result</Button>}
          </Inline>
          {canFacilitate && (
            <Popup
              isOpen={menu}
              onClose={() => setMenu(false)}
              placement="bottom-end"
              label="More actions"
              content={() => (
                <Box xcss={menuBox}>
                  <Stack space="space.025">
                    <Button
                      appearance="subtle"
                      isDisabled={busy}
                      onClick={() => {
                        setMenu(false);
                        void call('reopen');
                      }}
                    >
                      Reopen voting
                    </Button>
                    <Button
                      appearance="subtle"
                      isDisabled={busy}
                      onClick={() => {
                        setMenu(false);
                        setConfirmClear(true);
                      }}
                    >
                      Cancel and clear decision
                    </Button>
                  </Stack>
                </Box>
              )}
              trigger={() => (
                <Button appearance="subtle" onClick={() => setMenu(!menu)}>
                  •••
                </Button>
              )}
            />
          )}
        </Inline>
        {agentWork && routable && (
          <Text size="small" color="color.text.subtle">
            Builds one brief: task, decision, context, risks and working agreement.
          </Text>
        )}
        {agentWork && run && !run.canRecord && run.recordNote && (
          <Text size="small" color="color.text.subtle">
            {run.recordNote}
          </Text>
        )}
      </Stack>
      {notice}
      {canFacilitate && confirmClear && (
        // Clearing removes the decision for good: a confirm step that says what goes.
        <SectionMessage appearance="warning" title="Clear this decision?">
          <Text>
            The decision is removed from the work item, so it leaves JQL and the Delegation board. The session and its
            votes are deleted too. Recorded runs and reviews stay. This can't be undone.
          </Text>
          <Inline space="space.100" shouldWrap>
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
      )}
      <Stack space="space.0">
        <Divider />
        {segments.length > 0 && (
          <Section title="How the team voted" summary={`${votes.length} vote${votes.length === 1 ? '' : 's'}${executor ? ` · ${bindingCount} binding` : ''}`}>
            <Stack space="space.050">
              {segments.map((x) => (
                <SegmentRow key={x.key} x={x} lanes={lanes} name={(id) => name(id) ?? 'A voter'} bindingId={executor} />
              ))}
            </Stack>
          </Section>
        )}
        {segments.length > 0 && agentWork && <Divider />}
        {agentWork && (
          <Section title="Agent run" summary={run?.text ?? 'Loading…'} keepMounted>
            <AgentRun decidedAt={d.decidedAt} recordOpen={recording} onRecordClose={() => setRecording(false)} onSummary={setRun} />
          </Section>
        )}
      </Stack>
      <Box xcss={footer}>
        <Inline space="space.050" alignBlock="center" shouldWrap>
          <Text as="span" size="small" color="color.text.subtle">
            Decided by
          </Text>
          {decider ? (
            <Text as="span" size="small" color="color.text.subtle">
              {decider}
            </Text>
          ) : (
            <User accountId={d.decidedBy} />
          )}
          <Text as="span" size="small" color="color.text.subtle">{`${d.decidedBy === executor ? '(assignee) ' : ''}on ${localDay(d.decidedAt)}${canFacilitate ? ' · Reopen and cancel are in •••' : ''}`}</Text>
        </Inline>
      </Box>
    </Stack>
  );
};
