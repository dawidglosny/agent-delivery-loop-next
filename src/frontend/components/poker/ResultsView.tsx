// Task Poker UI: the revealed votes. Tabs at the top: "All" is the summary (overall effort,
// each segment's agreement, the facilitator's actions); a tab per voter shows that vote.
import React, { useState } from 'react';
import { Box, Button, Heading, Inline, Label, Lozenge, SectionMessage, Stack, Strong, Tab, TabList, TabPanel, Tabs, Text, Textfield, User, xcss } from '@forge/react';
import type { LaneEvidenceView } from '../../../poker/resolvers';
import { effortOf, middleHalf, overallOf, segmentsOf, sizeOf, splitSegments, type Overall, type Segment } from '../../../poker/domain/segments';
import { DEFAULT_POKER_SETTINGS as SETTINGS, type Decision, type Option, type Vote } from '../../../poker/domain/types';
import { suggestionFromReadiness } from '../../../shared/suggestion';
import { type Params, payloadOf, OPTION_LABEL, blockerOf, formatTokens, paramsFromSuggestion, paramsText, SEGMENT_LABEL, segmentRule, TIER_SHORT, valueLabel, type ViewProps } from './shared';
import { OptionCards, ParamsEditor } from './editors';
import { DotColumns, DotLegend, EffortScale, ShareBar } from './charts';

const panelBox = xcss({ paddingBlockStart: 'space.200' });
const splitRow = xcss({ padding: 'space.150', backgroundColor: 'color.background.accent.yellow.subtlest' });
const plainRow = xcss({ padding: 'space.150' });
const headRow = xcss({ paddingInline: 'space.150', paddingBlock: 'space.100', backgroundColor: 'color.background.neutral.subtle.hovered' });
const rule = xcss({ height: '1px', backgroundColor: 'color.border' });
// The segment table: name, how the votes spread, proposal. The columns wrap under each other in a
// narrow panel.
const nameCol = xcss({ width: '30%', minWidth: '110px' });
const spreadCol = xcss({ width: '40%', minWidth: '160px', flexGrow: 1 });
const proposalCol = xcss({ width: '20%', minWidth: '88px' });

export type Names = (id: string) => string;

const AGREEMENT: Record<Segment['agreement'], { word: string; appearance: 'success' | 'moved' | 'removed' }> = {
  strong: { word: 'Strong', appearance: 'success' },
  majority: { word: 'Majority', appearance: 'moved' },
  split: { word: 'Split', appearance: 'removed' },
};

const agreementText = (x: Segment) => {
  const word = AGREEMENT[x.agreement].word;
  if (x.agreement === 'split' && x.kind === 'ordinal' && x.range && x.range.min !== x.range.max) return `${word} · ${x.range.min} to ${x.range.max}`;
  return x.kind === 'categorical' && x.proposal !== null ? `${word} · ${x.pct}%` : word;
};

const OVERALL: Record<Overall['agreement'], { word: string; appearance: 'success' | 'moved' | 'removed' }> = {
  high: { word: 'High', appearance: 'success' },
  medium: { word: 'Medium', appearance: 'moved' },
  low: { word: 'Low', appearance: 'removed' },
};

/** What the person does in the proposal, after the human story points. */
const humanWork = (o: Option | null) => (o === 'human' ? 'build it' : o === 'hybrid' ? 'finish the draft and review the PR' : "review the agent's PR");

/** The counts under a segment's bar: the proposal in bold, n/a last. */
const Counts = ({ x, lanes }: { x: Segment; lanes: ViewProps['lanes'] }) => (
  <Inline space="space.050" shouldWrap>
    {[
      ...x.buckets.filter((b) => b.count > 0).map((b) => ({ key: String(b.value), text: `${valueLabel(x.key, b.value, lanes)} ${b.count}`, bold: b.value === x.proposal })),
      ...(x.na.length ? [{ key: 'na', text: `n/a ${x.na.length}`, bold: false }] : []),
    ].map((c, i) => (
      <Text key={c.key} as="span" size="small" weight={c.bold ? 'bold' : 'regular'} color={c.bold ? 'color.text' : 'color.text.subtle'}>
        {`${i > 0 ? '· ' : ''}${c.text}`}
      </Text>
    ))}
  </Inline>
);

export const SegmentRow = ({ x, lanes, name, bindingId }: { x: Segment; lanes: ViewProps['lanes']; name: Names; bindingId?: string }) => {
  const total = x.buckets.reduce((n, b) => n + b.count, 0) + x.na.length;
  const share = (n: number) => (total ? (n / total) * 100 : 0);
  const split = x.relevant && x.agreement === 'split';
  const nums = x.key === 'storyPoints' ? x.buckets.flatMap((b) => b.voterIds.map(() => Number(b.value))) : [];
  return (
    <Box xcss={split ? splitRow : plainRow}>
      <Inline space="space.150" alignBlock="start" shouldWrap>
        <Box xcss={nameCol}>
          <Stack space="space.025">
            <Text weight="semibold">{SEGMENT_LABEL[x.key]}</Text>
            <Text size="small" color="color.text.subtle">
              {segmentRule(x)}
            </Text>
          </Stack>
        </Box>
        <Box xcss={spreadCol}>
          <Stack space="space.075">
            {x.key === 'storyPoints' ? (
              <DotColumns buckets={x.buckets} proposal={x.proposal} bindingId={bindingId} middle={middleHalf(nums)} />
            ) : (
              <ShareBar
                parts={[
                  ...(x.kind === 'categorical' ? [...x.buckets].sort((a, b) => Number(b.value === x.proposal) - Number(a.value === x.proposal)) : x.buckets).map((b) => ({
                    key: String(b.value),
                    pct: share(b.count),
                    tone: b.value === x.proposal ? ('proposal' as const) : ('other' as const),
                  })),
                  { key: 'na', pct: share(x.na.length), tone: 'na' as const },
                ]}
              />
            )}
            {x.key !== 'storyPoints' && <Counts x={x} lanes={lanes} />}
            {split && x.hearFirst.length > 0 && (
              <Text size="small" color="color.text.danger">
                {`Hear first: ${x.hearFirst.map((h) => `${name(h.voterId)} (${valueLabel(x.key, h.value, lanes)})`).join(', ')}`}
              </Text>
            )}
            {!x.relevant && (
              <Text size="small" color="color.text.subtlest">
                {x.reason === 'Nobody voted on this.' ? x.reason : 'Not needed for the proposed option.'}
              </Text>
            )}
          </Stack>
        </Box>
        <Box xcss={proposalCol}>
          <Stack space="space.050" alignInline="end">
            <Heading size="small">{valueLabel(x.key, x.proposal, lanes)}</Heading>
            {x.relevant ? (
              <Lozenge appearance={AGREEMENT[x.agreement].appearance} maxWidth={160}>
                {agreementText(x)}
              </Lozenge>
            ) : (
              <Lozenge>Not needed</Lozenge>
            )}
          </Stack>
        </Box>
      </Inline>
    </Box>
  );
};

/** The header of the segment table. */
const SegmentHead = ({ count }: { count: number }) => (
  <Box xcss={headRow}>
    <Inline space="space.150" alignBlock="center" shouldWrap>
      <Box xcss={nameCol}>
        <Text as="span" size="small" color="color.text.subtle">Segment</Text>
      </Box>
      <Box xcss={spreadCol}>
        <Text as="span" size="small" color="color.text.subtle">{`How the ${count} vote${count === 1 ? '' : 's'} spread`}</Text>
      </Box>
      <Box xcss={proposalCol}>
        <Stack alignInline="end">
          <Text as="span" size="small" color="color.text.subtle">Proposal</Text>
        </Stack>
      </Box>
    </Inline>
  </Box>
);

/**
 * The overall effort of the proposal, or of the decision once decided (`decided`): its size and
 * points, each vote on the XS–XL scale, and what the effort is made of.
 */
export const OverallEffort = ({ o, votes, s, name, decided }: { o: Overall; votes: Vote[]; s: ViewProps['s']; name: Names; decided?: Decision }) => {
  const r = s.result!;
  const sug = decided ?? r.suggested;
  const parts = decided ? effortOf(decided, SETTINGS) : o.proposal;
  const prop = parts ? { ...parts, size: sizeOf(parts.points) } : null;
  const consensus: Segment['agreement'] | null = decided ? (decided.consensusPct >= SETTINGS.consensusStrong ? 'strong' : decided.consensusPct >= SETTINGS.consensusMajority ? 'majority' : 'split') : null;
  const known = o.votes.map((v) => v.points);
  const lo = known.length ? Math.min(...known) : null;
  const hi = known.length ? Math.max(...known) : null;
  const sizeOfPts = (p: number) => o.votes.find((v) => v.points === p)?.size ?? '';
  const bindingId = r.binding?.executorId;
  const unknown = votes.length - o.votes.length;
  return (
    <Stack space="space.150">
      <Inline space="space.200" alignBlock="start" spread="space-between" shouldWrap>
        <Stack space="space.050">
          <Text size="small" weight="medium" color="color.text.subtle">
            {decided ? 'Overall effort' : 'Overall effort · proposal'}
          </Text>
          <Inline space="space.150" alignBlock="center">
            <Heading size="xxlarge">{prop ? prop.size : '?'}</Heading>
            <Stack space="space.0">
              <Text>{prop ? `${prop.points} effort points` : 'Effort unknown'}</Text>
              <Text size="small" color="color.text.subtle">
                {lo !== null && hi !== null
                  ? `${o.votes.length} vote${o.votes.length === 1 ? '' : 's'} from ${lo} pts (${sizeOfPts(lo)}) to ${hi} pts (${sizeOfPts(hi)})${unknown > 0 ? ` · ${unknown} without an estimate` : ''}`
                  : 'No vote has an effort estimate.'}
              </Text>
            </Stack>
          </Inline>
        </Stack>
        <Stack space="space.050" alignInline="end">
          <Text size="small" weight="medium" color="color.text.subtle">
            Agreement
          </Text>
          {consensus && decided ? (
            <>
              <Lozenge appearance={AGREEMENT[consensus].appearance}>{`${AGREEMENT[consensus].word} · ${decided.consensusPct}%`}</Lozenge>
              <Text size="small" color="color.text.subtle">
                {o.splitCount === 0 ? 'Every segment was agreed' : `${o.splitCount} segment${o.splitCount === 1 ? '' : 's'} settled in discussion`}
              </Text>
            </>
          ) : (
            <Lozenge appearance={OVERALL[o.agreement].appearance}>
              {o.splitCount === 0 ? `${OVERALL[o.agreement].word} · all settled` : `${OVERALL[o.agreement].word} · ${o.splitCount} of ${o.segmentCount} split`}
            </Lozenge>
          )}
        </Stack>
      </Inline>
      <EffortScale votes={o.votes} proposal={prop} middle={o.middle} bindingId={bindingId} />
      <DotLegend middle={o.middle ? `${o.middle.from}–${o.middle.to} pts` : null} />
      {prop && (
        <Stack space="space.075">
          <Inline spread="space-between">
            <Text as="span" size="small" weight="medium" color="color.text.subtle">
              What makes up the effort
            </Text>
            <Text as="span" size="small" color="color.text.subtle">{`${prop.points} pts`}</Text>
          </Inline>
          <ShareBar
            parts={[
              { key: 'h', pct: prop.points ? ((prop.human ?? 0) / prop.points) * 100 : 0, tone: 'human' },
              { key: 'a', pct: prop.points ? ((prop.agent ?? 0) / prop.points) * 100 : 0, tone: 'agent' },
            ]}
          />
          <Inline space="space.200" spread="space-between" shouldWrap>
            {prop.human !== null && (
              <Text as="span" size="small" color="color.text.brand">{`Human ${prop.human} SP · ${humanWork(sug.option)}`}</Text>
            )}
            {prop.agent !== null && (
              <Text as="span" size="small" color="color.text.discovery">
                {`Agent ≈ ${prop.agent} pts · ≤ ${formatTokens(sug.tokenBudget)} tokens · ${sug.iterationLimit} iter. · ${sug.modelTier ? TIER_SHORT[sug.modelTier] : '—'}`}
              </Text>
            )}
          </Inline>
          <Text size="small" color="color.text.subtlest">
            Agent points follow the token budget: each step up the budget list is the next Fibonacci number (≤ 50k is 1 pt, ≤ 200k is 3, ≤ 1M is 8).
          </Text>
        </Stack>
      )}
      {r.binding && !decided && (
        <Text size="small" color={r.binding.cappedFrom ? 'color.text.warning' : 'color.text.subtle'}>
          {r.binding.cappedFrom
            ? `${name(r.binding.executorId)} is the assignee, so their vote is binding: ${OPTION_LABEL[r.binding.executorOption!]} instead of ${OPTION_LABEL[r.binding.cappedFrom]}.`
            : r.binding.executorOption
            ? `${name(r.binding.executorId)} is the assignee: their vote is binding and can only lower autonomy.`
            : 'The assignee did not vote, so no vote is binding.'}
        </Text>
      )}
    </Stack>
  );
};

/** One voter's tab: their vote segment by segment, next to the proposal. */
const PersonPanel = ({ v, segments, lanes, s }: { v: Vote; segments: Segment[]; lanes: ViewProps['lanes']; s: ViewProps['s'] }) => {
  const binding = s.result?.binding?.executorId === v.voterId;
  const outlierIn = segments.filter((x) => x.hearFirst.some((h) => h.voterId === v.voterId));
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <User accountId={v.voterId} />
        <Lozenge appearance="inprogress">{OPTION_LABEL[v.option]}</Lozenge>
        {binding ? <Lozenge appearance="new">Binding · assignee</Lozenge> : <Lozenge>Advisory</Lozenge>}
        {outlierIn.length > 0 && <Lozenge appearance="removed">{`Hear first: ${outlierIn.map((x) => SEGMENT_LABEL[x.key]).join(', ')}`}</Lozenge>}
      </Inline>
      <Text size="small" color="color.text.subtle">
        {paramsText(v, lanes)}
      </Text>
      <Stack space="space.0">
        {segments.map((x) => {
          const mine = x.na.includes(v.voterId) ? null : (x.buckets.find((b) => b.voterIds.includes(v.voterId))?.value ?? null);
          const same = mine !== null && mine === x.proposal;
          return (
            <Box key={x.key} xcss={plainRow}>
              <Inline space="space.100" alignBlock="start" spread="space-between">
                <Stack space="space.0">
                  <Text weight="medium">{SEGMENT_LABEL[x.key]}</Text>
                  <Text size="small" color="color.text.subtle">{`Proposal ${valueLabel(x.key, x.proposal, lanes)}`}</Text>
                </Stack>
                <Stack space="space.050" alignInline="end">
                  <Text weight="bold">{mine === null ? 'n/a' : valueLabel(x.key, mine, lanes)}</Text>
                  {mine !== null &&
                    (same ? (
                      <Lozenge appearance="success">Matches</Lozenge>
                    ) : outlierIn.includes(x) ? (
                      <Lozenge appearance="removed">Outlier</Lozenge>
                    ) : (
                      <Lozenge>Differs</Lozenge>
                    ))}
                </Stack>
              </Inline>
            </Box>
          );
        })}
      </Stack>
    </Stack>
  );
};

export const ResultsView = ({ s, view, lanes, guardReadiness, canFacilitate, busy, call, header, notice, cancel, records, final, setFinal, note, setNote, evidence }: ViewProps & {
  final: Params | null;
  setFinal: (p: Params) => void;
  note: string;
  setNote: (n: string) => void;
  evidence: LaneEvidenceView | null;
}) => {
  const [adjust, setAdjust] = useState(false);
  const r = s.result!;
  const votes = s.votes ?? [];
  const segments = segmentsOf(votes, r, SETTINGS, lanes.length > 0);
  const split = splitSegments(segments);
  const overall = overallOf(votes, r, segments, SETTINGS);
  const settled = segments.filter((x) => x.relevant).length - split.length;
  const bindingId = r.binding?.executorId;
  const outliers = new Set(split.flatMap((x) => x.hearFirst.map((h) => h.voterId)));
  const name: Names = (id) => s.names?.[id] ?? `Voter ${votes.findIndex((v) => v.voterId === id) + 1}`;
  const aiFit = suggestionFromReadiness(view.readiness);
  const proposal = paramsFromSuggestion(r.suggested);
  const acceptBlock = !proposal.option
    ? 'Who builds is tied: adjust the proposal and pick one.'
    : proposal.option !== 'human' && lanes.length > 0 && !proposal.lane
    ? 'Nobody proposed a lane, and the decision needs one: pick it in Adjust and finalize.'
    : blockerOf(proposal, lanes, guardReadiness)?.text ?? null;
  // A revote of only the split segments needs something settled to keep.
  const canFocus = split.length > 0 && settled > 0;

  const All = (
    <Stack space="space.200">
      <OverallEffort o={overall} votes={votes} s={s} name={name} />
      {split.length > 0 && (
        <SectionMessage appearance="warning">
          <Text>
            <Strong>{`${split.length} segment${split.length === 1 ? ' is' : 's are'} split.`}</Strong>
            {` Hear the outliers, then revote only ${split.length === 1 ? 'that segment' : 'those segments'}.${settled > 0 ? ` The other ${settled} ${settled === 1 ? 'is' : 'are'} settled.` : ''}`}
          </Text>
        </SectionMessage>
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
      <Stack space="space.0">
        <SegmentHead count={votes.length} />
        {segments.map((x) => (
          <Stack key={x.key} space="space.0">
            <Box xcss={rule} />
            <SegmentRow x={x} lanes={lanes} name={name} bindingId={bindingId} />
          </Stack>
        ))}
        <Box xcss={rule} />
      </Stack>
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
      {notice}
      {canFacilitate ? (
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {canFocus && (
              <Button appearance="primary" isDisabled={busy} onClick={() => void call('revote', { segments: 'split' })}>
                {`Revote ${split.length} split segment${split.length === 1 ? '' : 's'}`}
              </Button>
            )}
            <Button
              appearance={canFocus ? 'default' : 'primary'}
              isDisabled={busy || acceptBlock !== null}
              onClick={() => void call('finalize', { round: s.round, ...payloadOf(proposal), note: '' })}
            >
              Accept proposal
            </Button>
            <Button appearance="subtle" isDisabled={busy} onClick={() => setAdjust(!adjust)}>
              {adjust ? 'Hide adjustments' : 'Adjust and finalize'}
            </Button>
            <Button appearance="subtle" isDisabled={busy} onClick={() => void call('revote')}>
              Revote everything
            </Button>
          </Inline>
          {acceptBlock && (
            <Text size="small" color="color.text.subtle">
              {acceptBlock}
            </Text>
          )}
          <Text size="small" color="color.text.subtle">
            Binding rule: the assignee's vote can only lower autonomy, never raise it.
          </Text>
        </Stack>
      ) : (
        <Text size="small" color="color.text.subtle">
          Waiting for the facilitator to finalize.
        </Text>
      )}
      {canFacilitate && adjust && final && (
        <Stack space="space.150">
          <Heading size="xsmall">Adjust the decision</Heading>
          <OptionCards label="Who builds it?" value={final.option} onChange={(o) => setFinal({ ...final, option: o })} disabled={busy} />
          {!final.option && (
            <Text size="small" color="color.text.danger">
              It's a tie. Pick the option.
            </Text>
          )}
          <ParamsEditor p={final} onChange={setFinal} disabled={busy} lanes={lanes} readiness={guardReadiness} fit={view.readiness} records={records} />
          <Stack space="space.050">
            <Label labelFor="tp-note">Note (optional)</Label>
            <Textfield id="tp-note" value={note} maxLength={280} onChange={(e) => setNote(String(e.target.value ?? ''))} />
          </Stack>
          <Inline space="space.100" shouldWrap>
            <Button
              appearance="primary"
              isDisabled={busy || !final.option || blockerOf(final, lanes, guardReadiness) !== null}
              onClick={() => void call('finalize', { round: s.round, ...payloadOf(final), note })}
            >
              Finalize decision
            </Button>
          </Inline>
        </Stack>
      )}
    </Stack>
  );

  // Explain only the marks the tabs actually carry.
  const tabKey = [
    bindingId && votes.some((v) => v.voterId === bindingId) ? '● binding vote' : '',
    outliers.size > 0 ? '◆ outlier in a split segment' : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Stack space="space.150">
      {header}
      <Tabs id="tp-results">
        <TabList>
          <Tab>{`All ${votes.length}`}</Tab>
          {votes.map((v) => (
            <Tab key={v.voterId}>{`${name(v.voterId)}${v.voterId === bindingId ? ' ●' : ''}${outliers.has(v.voterId) ? ' ◆' : ''}`}</Tab>
          ))}
        </TabList>
        <TabPanel>
          <Box xcss={panelBox}>
            <Stack space="space.150">
              {tabKey && (
                <Text size="small" color="color.text.subtle">
                  {tabKey}
                </Text>
              )}
              {All}
            </Stack>
          </Box>
        </TabPanel>
        {votes.map((v) => (
          <TabPanel key={v.voterId}>
            <Box xcss={panelBox}>
              <PersonPanel v={v} segments={segments} lanes={lanes} s={s} />
            </Box>
          </TabPanel>
        ))}
      </Tabs>
      {cancel}
    </Stack>
  );
};
