// Task Poker UI: the open vote.
import React from 'react';
import { Button, Inline, Lozenge, Stack, Text } from '@forge/react';
import { type Params, payloadOf, blockerOf, type ViewProps } from './shared';
import { OptionCards, ParamsEditor } from './editors';
import { Participants } from './parts';

export const VotingView = ({ s, view, lanes, guardReadiness, canAct, canFacilitate, busy, call, header, notice, cancel, records, draft, setDraft, remaining }: ViewProps & {
  draft: Params;
  setDraft: (p: Params) => void;
  remaining: number | null;
}) => {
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
      {notice}
      {canAct ? (
        <Stack space="space.150">
          <OptionCards label="Your vote: who builds it?" value={draft.option} onChange={(o) => vote({ ...draft, option: o })} disabled={busy} />
          <ParamsEditor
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
          <Button appearance="subtle" onClick={() => void call('startTimer', { seconds: 10 })} isDisabled={busy}>
            10 s timer
          </Button>
          <Button appearance="subtle" onClick={() => void call('startTimer', { seconds: 60 })} isDisabled={busy}>
            1 min timer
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
