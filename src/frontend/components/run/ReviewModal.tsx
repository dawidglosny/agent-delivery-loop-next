// Agent run UI: the review sign-off form for a run.
import React, { useState } from 'react';
import { Button, Inline, Label, Link, Lozenge, Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, SectionMessage, Stack, Text, TextArea } from '@forge/react';
import { localDay } from '../../../shared/index-date';
import { invoke } from '@forge/bridge';
import type { AgentRunView } from '../../../run/resolvers';
import type { Verdict } from '../../../review/domain';
import type { RunView } from '../../../run/domain';
import type { Envelope } from './shared';

const VERDICT_TITLE: Record<Verdict, string> = { approved: 'Approve this run', 'changes-requested': 'Request changes' };

export const ReviewModal = ({
  verdict,
  run,
  noteLimit,
  onClose,
  onSaved,
}: {
  verdict: Verdict;
  run: RunView;
  noteLimit: number;
  onClose: () => void;
  onSaved: (v: AgentRunView) => void;
}) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsNote = verdict === 'changes-requested';
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = (await invoke('review.record', { runId: run.id, verdict, note })) as Envelope<AgentRunView>;
      if (r.ok) onSaved(r.data);
      else setError(r.error.message);
    } catch {
      setError("Couldn't save the verdict. Earlier verdicts are unchanged. Retry.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal onClose={onClose} label={VERDICT_TITLE[verdict]}>
      <ModalHeader>
        <ModalTitle>{VERDICT_TITLE[verdict]}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text as="span">Run:</Text>
            <Lozenge appearance={run.appearance}>{run.statusLabel}</Lozenge>
            <Text as="span" size="small" color="color.text.subtle">{`recorded on ${localDay(run.recordedAt)}`}</Text>
          </Inline>
          {run.pullRequest ? (
            <Inline space="space.050" alignBlock="center">
              <Text as="span">Pull request:</Text>
              <Link href={run.pullRequest} openNewTab>
                {run.pullRequest}
              </Link>
            </Inline>
          ) : (
            <Text size="small" color="color.text.subtle">
              No pull request reported.
            </Text>
          )}
          {run.outsideText && (
            <Text size="small" color="color.text.warning">
              {run.outsideText}
            </Text>
          )}
          <Text size="small" color="color.text.subtle">
            Your verdict is recorded on the work item. It does not change its status, merge or open anything.
          </Text>
          <Stack space="space.050">
            <Label labelFor="review-note">{needsNote ? `What needs to change (up to ${noteLimit} characters)` : `Note (optional, up to ${noteLimit} characters)`}</Label>
            <TextArea id="review-note" value={note} maxLength={noteLimit} onChange={(e) => setNote(String(e.target.value ?? ''))} />
          </Stack>
          {error && (
            <SectionMessage appearance="error">
              <Text>{error}</Text>
            </SectionMessage>
          )}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        <Button
          appearance={needsNote ? 'warning' : 'primary'}
          onClick={() => void save()}
          isDisabled={busy || (needsNote && !note.trim())}
        >
          {needsNote ? 'Request changes' : 'Approve'}
        </Button>
      </ModalFooter>
    </Modal>
  );
};

