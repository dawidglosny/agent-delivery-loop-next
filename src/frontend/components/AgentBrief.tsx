// Agent brief: the hand-off after a Task Poker decision for an agent or hybrid.
import React, { useState } from 'react';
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
import { invoke } from '@forge/bridge';
import type { BriefView } from '../../brief/resolvers';

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

export const AgentBrief = () => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<Envelope<BriefView> | null>(null);
  const [posting, setPosting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [marked, setMarked] = useState(false);

  /** After copying the brief into an agent: record the hand-off for the board. */
  const mark = async () => {
    setPosting(true);
    try {
      const r = (await invoke('brief.markDispatched')) as Envelope<{ dispatched: boolean }>;
      setNotice(r.ok ? { ok: true, text: 'Marked as dispatched. The board shows it under Dispatched.' } : { ok: false, text: r.error.message });
      if (r.ok) setMarked(true);
    } catch {
      setNotice({ ok: false, text: "Couldn't mark it as dispatched. Retry." });
    } finally {
      setPosting(false);
    }
  };

  const show = async () => {
    setOpen(true);
    setView(null);
    setNotice(null);
    setMarked(false);
    try {
      setView((await invoke('brief.get')) as Envelope<BriefView>);
    } catch {
      setView({ ok: false, error: { code: 'INTERNAL', message: "Couldn't build the agent brief. Retry." } });
    }
  };

  const post = async () => {
    setPosting(true);
    try {
      const r = (await invoke('brief.post')) as Envelope<{ posted: boolean; dispatched?: boolean }>;
      setNotice(
        r.ok
          ? { ok: true, text: r.data.dispatched ? 'Added to the work item as a comment, and marked as dispatched.' : 'Added to the work item as a comment.' }
          : { ok: false, text: r.error.message },
      );
      if (r.ok && r.data.dispatched) setMarked(true);
    } catch {
      setNotice({ ok: false, text: "Couldn't add the brief as a comment. Retry." });
    } finally {
      setPosting(false);
    }
  };

  return (
    <>
      <Stack space="space.050">
        <Inline space="space.100" alignBlock="center">
          <Button appearance="primary" iconBefore="send" onClick={() => void show()}>
            Hand off to agent
          </Button>
        </Inline>
        <Text size="small" color="color.text.subtle">
          Builds the agent brief: the task, decision, context, risks and working agreement in one prompt.
        </Text>
      </Stack>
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
              <Button appearance="primary" onClick={() => void post()} isDisabled={posting || notice?.text.startsWith('Added') === true}>
                {notice?.text.startsWith('Added') ? 'Added' : 'Add to work item'}
              </Button>
            )}
          </ModalFooter>
        </Modal>
      )}
    </>
  );
};
