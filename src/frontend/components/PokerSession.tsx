// The Task Poker session UI. Used by the issue panel now and the project page later (TP-FR-53).
// This file picks the view; the views, the vote form and the session hook live in ./poker.
import React, { useEffect, useState } from 'react';
import { Button, Heading, Inline, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { toGuardReadiness } from '../../poker/domain/lanes';
import { DEFAULT_AGENT_VOTE } from '../../poker/domain/types';
import type { LaneEvidenceView, PokerEnvelope } from '../../poker/resolvers';
import { paramsFrom, type Params, type ViewProps } from './poker/shared';
import { ReadinessLine } from './poker/parts';
import { usePokerSession } from './poker/usePokerSession';
import { VotingView } from './poker/VotingView';
import { ResultsView } from './poker/ResultsView';
import { DecidedView } from './poker/DecidedView';

export const PokerSession = () => {
  const { res, view, s, busy, notice, call, remaining } = usePokerSession();
  const [draft, setDraft] = useState<Params>(paramsFrom(null));
  const [final, setFinal] = useState<Params | null>(null);
  const [note, setNote] = useState('');
  const [evidence, setEvidence] = useState<LaneEvidenceView | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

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

  if (!res) return <Spinner label="Loading Task Poker" />;
  if (!res.ok) {
    return (
      <SectionMessage appearance="error" title="Task Poker couldn't load">
        <Text>{res.error.message}</Text>
        <Button onClick={() => void call('getSession')}>Retry</Button>
      </SectionMessage>
    );
  }

  const v = view!;
  const canAct = v.me.role !== 'viewer';
  const canFacilitate = v.me.role === 'facilitator' || v.me.role === 'admin';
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
        <ReadinessLine r={v.readiness} note={v.readinessNote} />
        {Notice}
        {canAct ? (
          <Inline shouldWrap>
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
        <Inline space="space.100" shouldWrap>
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
      <Inline shouldWrap>
        <Button appearance="subtle" isDisabled={busy} onClick={() => setConfirmCancel(true)}>
          Cancel session
        </Button>
      </Inline>
    )
  ) : null;

  const props: ViewProps = {
    s,
    view: v,
    lanes: v.lanes ?? [],
    guardReadiness: toGuardReadiness(v.readiness),
    canAct,
    canFacilitate,
    busy,
    call,
    header: (
      <Stack space="space.100">
        <Heading size="small">{s.state === 'DECIDED' ? 'Decided: hand off, run and review' : 'Delegate this work to a human, an agent or both?'}</Heading>
        <ReadinessLine r={v.readiness} note={v.readinessNote} />
      </Stack>
    ),
    notice: Notice,
    cancel: CancelSession,
    records,
  };

  if (s.state === 'VOTING') return <VotingView {...props} draft={draft} setDraft={setDraft} remaining={remaining} />;
  if (s.state === 'REVEALED' && s.result) {
    return <ResultsView {...props} final={final} setFinal={setFinal} note={note} setNote={setNote} evidence={evidence} />;
  }
  return <DecidedView {...props} />;
};
