// Agent brief: the hand-off after a Task Poker decision for an agent or hybrid.
import React, { useRef, useState } from 'react';
import {
  Button,
  CodeBlock,
  Inline,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { localDay } from '../../shared/index-date';
import { invoke } from '@forge/bridge';
import type { BriefView } from '../../brief/resolvers';
import { viaText } from '../../dispatch/domain';

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

/** `bare`: only the button, for a row of actions; the caller says what it does. */
export const AgentBrief = ({ bare = false }: { bare?: boolean }) => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<Envelope<BriefView> | null>(null);
  const [posting, setPosting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [marked, setMarked] = useState(false);
  /** The brief was added as a comment (here, or earlier for this decision): never post it twice. */
  const [posted, setPosted] = useState(false);
  /** Set before the first await: a double click never sends a second call (QA M1). */
  const inFlight = useRef(false);

  /** After copying the brief into an agent: record the hand-off for the board. */
  const mark = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPosting(true);
    try {
      const r = (await invoke('brief.markDispatched')) as Envelope<{ dispatched: boolean }>;
      setNotice(r.ok ? { ok: true, text: 'Marked as dispatched. The board shows it under Dispatched.' } : { ok: false, text: r.error.message });
      if (r.ok) setMarked(true);
    } catch {
      setNotice({ ok: false, text: "Couldn't mark it as dispatched. Retry." });
    } finally {
      inFlight.current = false;
      setPosting(false);
    }
  };

  const show = async () => {
    setOpen(true);
    setView(null);
    setNotice(null);
    try {
      const r = (await invoke('brief.get')) as Envelope<BriefView>;
      setView(r);
      // Start from the hand-off already recorded for this decision.
      const d = r.ok && r.data.available ? r.data.dispatch : null;
      setMarked(!!d);
      if (d?.via === 'brief-comment') setPosted(true);
    } catch {
      setView({ ok: false, error: { code: 'INTERNAL', message: "Couldn't build the agent brief. Retry." } });
    }
  };

  const post = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPosting(true);
    try {
      const r = (await invoke('brief.post')) as Envelope<{ posted: boolean; dispatched?: boolean }>;
      setNotice(
        r.ok
          ? { ok: true, text: r.data.dispatched ? 'Added to the work item as a comment, and marked as dispatched.' : 'Added to the work item as a comment.' }
          : { ok: false, text: r.error.message },
      );
      if (r.ok) setPosted(true);
      if (r.ok && r.data.dispatched) setMarked(true);
    } catch {
      // The comment may have been added before the error: say so instead of inviting a second post.
      setNotice({ ok: false, text: "Couldn't confirm the comment. Check the work item's comments before adding it again." });
    } finally {
      inFlight.current = false;
      setPosting(false);
    }
  };

  return (
    <>
      {bare ? (
        <Button appearance="primary" iconBefore="send" onClick={() => void show()}>
          Hand off to agent
        </Button>
      ) : (
        <Stack space="space.050">
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Button appearance="primary" iconBefore="send" onClick={() => void show()}>
              Hand off to agent
            </Button>
          </Inline>
          <Text size="small" color="color.text.subtle">
            Builds the agent brief: the task, decision, context, risks and working agreement in one prompt.
          </Text>
        </Stack>
      )}
      {open && (
        <Modal onClose={() => setOpen(false)} width="large" label="Agent brief">
          <ModalHeader>
            <ModalTitle>{view?.ok && view.data.available ? view.data.title : 'Agent brief'}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            {!view && <Spinner label="Building the agent brief" />}
            {view && !view.ok && (
              <SectionMessage appearance="error">
                <Text>{view.error.message}</Text>
              </SectionMessage>
            )}
            {view?.ok && !view.data.available && (
              <SectionMessage appearance="information">
                <Text>{view.data.message}</Text>
              </SectionMessage>
            )}
            {view?.ok && view.data.available && (
              <Stack space="space.150">
                <Text>
                  Copy this into your coding agent (Claude Code, Copilot, Cursor, Rovo Dev), or add it to the work item so
                  any agent with Jira access can read it. Agents connected to the app's MCP server can fetch it with
                  get-agent-brief.
                </Text>
                <CodeBlock text={view.data.text} language="markdown" shouldWrapLongLines />
                {!notice && view.data.dispatch && (
                  <Text size="small" color="color.text.subtle">{`Already handed off on ${localDay(view.data.dispatch.at)}: ${viaText(view.data.dispatch.via)}.`}</Text>
                )}
                {notice && (
                  <SectionMessage appearance={notice.ok ? 'success' : 'error'}>
                    <Text>{notice.text}</Text>
                  </SectionMessage>
                )}
              </Stack>
            )}
          </ModalBody>
          <ModalFooter>
            <Button appearance="subtle" onClick={() => setOpen(false)}>
              Close
            </Button>
            {view?.ok && view.data.available && (
              <Button onClick={() => void mark()} isDisabled={posting || marked}>
                {marked ? 'Dispatched' : 'Mark as dispatched'}
              </Button>
            )}
            {view?.ok && view.data.available && (
              <Button appearance="primary" onClick={() => void post()} isDisabled={posting || posted}>
                {posted ? 'Added' : 'Add to work item'}
              </Button>
            )}
          </ModalFooter>
        </Modal>
      )}
    </>
  );
};
