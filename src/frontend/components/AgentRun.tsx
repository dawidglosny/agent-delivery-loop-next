// Agent run results: what the agent reported back, recorded by a person. Self-reported, not verified.
// The run card and the record and review forms live in ./run.
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Heading, Inline, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import type { AgentRunView } from '../../run/resolvers';
import type { Verdict } from '../../review/domain';
import type { RunView } from '../../run/domain';
import type { Envelope } from './run/shared';
import { RunCard, ReviewLine } from './run/RunCard';
import { ReviewModal } from './run/ReviewModal';
import { RecordModal } from './run/RecordModal';

/** What the decided view's header row needs from the runs: the summary line and whether to offer recording. */
export type RunSummary = { text: string; canRecord: boolean; recordNote: string | null };

export const AgentRun = ({
  decidedAt,
  recordOpen,
  onRecordClose,
  onSummary,
}: {
  decidedAt: string;
  /** The record form, opened by the decided view's "Record run result" button. */
  recordOpen?: boolean;
  onRecordClose?: () => void;
  onSummary?: (s: RunSummary) => void;
}) => {
  const [res, setRes] = useState<AgentRunView | null>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = recordOpen !== undefined;
  const open = controlled ? recordOpen : ownOpen;
  const setOpen = (v: boolean) => (controlled ? !v && onRecordClose?.() : setOwnOpen(v));
  const [showEarlier, setShowEarlier] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);

  const load = useCallback(async () => {
    try {
      const r = (await invoke('run.list')) as Envelope<AgentRunView>;
      setRes(r.ok ? r.data : { available: false, text: r.error.message });
    } catch {
      setRes({ available: false, text: 'Run history unavailable. Recording is off so stored runs are not overwritten.' });
    }
  }, []);

  useEffect(() => {
    setRes(null);
    void load();
  }, [load, decidedAt]);

  useEffect(() => {
    if (!res || !onSummary) return;
    if (!res.available) return onSummary({ text: 'Run history unavailable', canRecord: false, recordNote: res.text });
    const n = res.runs.current.length;
    onSummary({ text: n === 0 ? 'No run reported yet' : `${n} run${n === 1 ? '' : 's'} reported`, canRecord: res.canRecord, recordNote: res.recordNote ?? null });
  }, [res]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!res) return <Spinner label="Loading agent runs" size="small" />;

  if (!res.available) {
    return (
      <Stack space="space.100">
        {!controlled && <Heading size="xsmall">Agent run</Heading>}
        <SectionMessage appearance="warning">
          <Text>{res.text}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  const [latest, ...earlier] = res.runs.current;
  const rv = res.review;
  const stateOf = (r: RunView) => rv.states[r.id];
  const latestReview = latest && rv.latestRunId === latest.id ? (
    <Stack space="space.075">
      {stateOf(latest) && (
        // When this person can't review, the blocker line explains it; the generic "awaiting" text would repeat it.
        <ReviewLine s={stateOf(latest)!} hideText={!rv.canReview && !!rv.reviewNote && stateOf(latest)!.kind === 'awaiting'} />
      )}
      {rv.canReview ? (
        <Inline space="space.100" shouldWrap>
          <Button appearance="primary" onClick={() => setVerdict('approved')}>
            Approve
          </Button>
          <Button onClick={() => setVerdict('changes-requested')}>Request changes</Button>
        </Inline>
      ) : (
        rv.reviewNote &&
        rv.reviewNote !== stateOf(latest)?.text && (
          <Text size="small" color="color.text.subtle">
            {rv.reviewNote}
          </Text>
        )
      )}
      {rv.aiReviewNote && (
        <Text size="small" color="color.text.subtle">
          {rv.aiReviewNote}
        </Text>
      )}
    </Stack>
  ) : null;
  return (
    <Stack space="space.100">
      {!controlled && <Heading size="xsmall">Agent run</Heading>}
      <Text size="small" color="color.text.subtle">
        {res.selfReport}
      </Text>
      {latest ? <RunCard r={latest}>{latestReview}</RunCard> : <Text>{res.noRuns}</Text>}
      {earlier.length > 0 && (
        <Stack space="space.100">
          <Inline shouldWrap>
            <Button appearance="subtle" onClick={() => setShowEarlier(!showEarlier)}>
              {showEarlier ? 'Hide earlier runs' : `Earlier runs (${earlier.length})`}
            </Button>
          </Inline>
          {showEarlier &&
            earlier.map((r) => (
              <RunCard key={r.id} r={r}>
                {stateOf(r) && stateOf(r)!.kind !== 'none' && stateOf(r)!.kind !== 'nothing-to-review' && <ReviewLine s={stateOf(r)!} />}
              </RunCard>
            ))}
        </Stack>
      )}
      {res.runs.earlierText && (
        <Text size="small" color="color.text.subtle">
          {res.runs.earlierText}
        </Text>
      )}
      {controlled ? null : res.canRecord ? (
        <Inline shouldWrap>
          <Button onClick={() => setOpen(true)}>Record run result</Button>
        </Inline>
      ) : (
        res.recordNote && (
          <Text size="small" color="color.text.subtle">
            {res.recordNote}
          </Text>
        )
      )}
      {verdict && latest && (
        <ReviewModal
          verdict={verdict}
          run={latest}
          noteLimit={rv.noteLimit}
          onClose={() => setVerdict(null)}
          onSaved={(v) => {
            setRes(v);
            setVerdict(null);
          }}
        />
      )}
      {open && (
        <RecordModal
          view={res}
          onClose={() => setOpen(false)}
          onSaved={(v) => {
            setRes(v);
            setOpen(false);
          }}
        />
      )}
    </Stack>
  );
};
