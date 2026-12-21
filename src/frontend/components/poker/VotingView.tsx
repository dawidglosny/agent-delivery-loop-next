// Task Poker UI: the open vote.
import React from 'react';
import { Button, Inline, SectionMessage, Stack, Text } from '@forge/react';
import { lockedSegments } from '../../../poker/domain/segments';
import { type Params, payloadOf, blockerOf, SEGMENT_LABEL, valueLabel, type ViewProps } from './shared';
import { OptionCards, ParamsEditor } from './editors';
import { Participants } from './parts';

export const VotingView = ({ s, view, lanes, guardReadiness, canAct, canFacilitate, busy, call, header, notice, cancel, records, draft, setDraft }: ViewProps & {
  draft: Params;
  setDraft: (p: Params) => void;
}) => {
  const vote = (p: Params) => {
    setDraft(p);
    // A vote that cannot pass (no lane, or the risk rule) is not sent; the editor says why. The server checks again.
    if (p.option && !blockerOf(p, lanes, guardReadiness, true)) void call('castVote', { round: s.round, ...payloadOf(p) });
  };
  const locked = lockedSegments(s.focus);
  const focus = s.focus;
  return (
    <Stack space="space.200">
      {header}
      {focus && (
        <SectionMessage appearance="information" title={`Revote: ${focus.open.map((k) => SEGMENT_LABEL[k]).join(', ')}`}>
          <Text>
            {`The rest is settled: ${Object.entries(focus.settled)
              .filter(([k]) => locked.has(k as keyof typeof SEGMENT_LABEL))
              .map(([k, v]) => `${SEGMENT_LABEL[k as keyof typeof SEGMENT_LABEL]} ${valueLabel(k as keyof typeof SEGMENT_LABEL, v, lanes)}`)
              .join(' · ')}. Vote again only on the open segments.`}
          </Text>
        </SectionMessage>
      )}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text as="span" weight="medium">{`${s.votedCount} of ${s.participantCount} voted`}</Text>
        <Text as="span" size="small" color="color.text.subtle">
          · votes stay hidden until reveal
        </Text>
      </Inline>
      <Participants s={s} />
      {notice}
      {canAct ? (
        <Stack space="space.150">
          <OptionCards label="Your vote: who builds it?" value={draft.option} onChange={(o) => vote({ ...draft, option: o })} disabled={busy || locked.has('option')} />
          <ParamsEditor
            laneOptional
            locked={locked}
            p={draft}
            onChange={vote}
            disabled={busy}
            lanes={lanes}
            readiness={guardReadiness}
            fit={view.readiness}
            records={records}
            blockedNote={view.me.myVote ? 'Not sent: your earlier vote stays.' : undefined}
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
        </Inline>
      ) : (
        <Text size="small" color="color.text.subtle">
          Only the facilitator can reveal votes
        </Text>
      )}
      <Text size="small" color="color.text.subtle">
        After finalize, the decision is saved on the work item: the agent setup, and the story point estimate of any human work: building it, or reviewing the agent's PR.
      </Text>
      {cancel}
    </Stack>
  );
};
