// Agent run UI: the form that records what the agent reported back.
import React, { useState } from 'react';
import { Button, Inline, Label, Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, SectionMessage, Select, Stack, Text, TextArea, Textfield } from '@forge/react';
import { invoke } from '@forge/bridge';
import type { AgentRunView } from '../../../run/resolvers';
import { GATE_LABEL, RUN_STATUSES, STATUS_LABEL, type GateResult, type RunDraft, type RunSource, type RunStatus } from '../../../run/domain';
import { type Envelope, newId } from './shared';

type Parsed = { draft: RunDraft; droppedGates: string[]; found: boolean; notes: string[]; source: RunSource | null };

const STATUS_OPTIONS = RUN_STATUSES.map((s) => ({ label: STATUS_LABEL[s], value: s }));
const GATE_OPTIONS = (['pass', 'fail', 'not-run', 'not-reported'] as GateResult[]).map((g) => ({ label: GATE_LABEL[g], value: g }));

const emptyDraft = (gates: string[]): RunDraft => ({
  status: '',
  summary: '',
  files: '',
  pullRequest: '',
  gates: gates.map((name) => ({ name, result: 'not-reported', evidence: '' })),
  openQuestions: '',
});

export const RecordModal = ({ view, onClose, onSaved }: { view: Extract<AgentRunView, { available: true }>; onClose: () => void; onSaved: (v: AgentRunView) => void }) => {
  const [draft, setDraft] = useState<RunDraft>(emptyDraft(view.laneGates));
  const [paste, setPaste] = useState('');
  const [dropped, setDropped] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [source, setSource] = useState<RunSource | null>(null);
  const [busy, setBusy] = useState(false);
  const [id] = useState(newId);
  const L = view.limits;

  const fill = async () => {
    setBusy(true);
    setError(null);
    try {
      setInfo(null);
      setNotes([]);
      setDropped([]);
      setPasteError(null);
      const r = (await invoke('run.parse', { text: paste })) as Envelope<Parsed>;
      if (!r.ok) setPasteError(`${r.error.message} The form below is unchanged.`);
      else if (!r.data.found) setInfo('No report fields found. Paste the "Report back" section or result.json, or fill in the form.');
      else {
        setDraft(r.data.draft);
        setDropped(r.data.droppedGates);
        setNotes(r.data.notes);
        setSource(r.data.source);
        setInfo('Filled from the report. Check every field before saving.');
      }
    } catch {
      setPasteError("Couldn't read the report. Fill in the form instead.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const run = { ...draft, gates: draft.gates.map((g) => ({ name: g.name, result: g.result, evidence: g.evidence })) };
      const r = (await invoke('run.record', { id, run: source ? { ...run, source } : run })) as Envelope<AgentRunView>;
      if (r.ok) onSaved(r.data);
      else setError(r.error.message);
    } catch {
      setError("Couldn't save the run. The earlier runs are unchanged. Retry.");
    } finally {
      setBusy(false);
    }
  };

  const setGate = (i: number, patch: Partial<RunDraft['gates'][number]>) =>
    setDraft({ ...draft, gates: draft.gates.map((g, k) => (k === i ? { ...g, ...patch } : g)) });

  return (
    <Modal onClose={onClose} width="large" label="Record run result">
      <ModalHeader>
        <ModalTitle>Record run result</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.200">
          <Text>{view.selfReport}</Text>
          <Stack space="space.050">
            <Label labelFor="run-paste">Paste report (optional)</Label>
            <TextArea id="run-paste" value={paste} onChange={(e) => setPaste(String(e.target.value ?? ''))} placeholder="The agent's Report back section, or a delegate-relay result.json" />
            <Inline>
              <Button onClick={() => void fill()} isDisabled={busy || !paste.trim()}>
                Fill from report
              </Button>
            </Inline>
          </Stack>
          {pasteError && (
            <SectionMessage appearance="error">
              <Text>{pasteError}</Text>
            </SectionMessage>
          )}
          {info && (
            <SectionMessage appearance="information">
              <Stack space="space.050">
                <Text>{info}</Text>
                {notes.map((n) => (
                  <Text key={n}>{n}</Text>
                ))}
              </Stack>
            </SectionMessage>
          )}
          {dropped.length > 0 && (
            <SectionMessage appearance="warning">
              <Text>{`${dropped.length} ${dropped.length === 1 ? 'gate' : 'gates'} not in this lane ${dropped.length === 1 ? 'was' : 'were'} dropped: ${dropped.join(', ')}.`}</Text>
            </SectionMessage>
          )}
          <Stack space="space.050">
            <Label labelFor="run-status">Status</Label>
            <Select
              inputId="run-status"
              options={STATUS_OPTIONS}
              value={STATUS_OPTIONS.find((o) => o.value === draft.status)}
              onChange={(o: { value: RunStatus }) => setDraft({ ...draft, status: o.value })}
              isDisabled={busy}
            />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="run-summary">{`Summary (up to ${L.summary} characters)`}</Label>
            <TextArea id="run-summary" value={draft.summary} maxLength={L.summary} onChange={(e) => setDraft({ ...draft, summary: String(e.target.value ?? '') })} />
          </Stack>
          {draft.gates.length > 0 ? (
            <Stack space="space.100">
              <Text weight="medium">{`Gates of the ${view.laneName ?? 'decided'} lane`}</Text>
              {draft.gates.map((g, i) => (
                <Inline key={g.name} space="space.100" alignBlock="end" shouldWrap>
                  <Stack space="space.025">
                    <Label labelFor={`run-gate-${i}`}>{g.name}</Label>
                    <Select
                      inputId={`run-gate-${i}`}
                      options={GATE_OPTIONS}
                      value={GATE_OPTIONS.find((o) => o.value === g.result)}
                      onChange={(o: { value: GateResult }) => setGate(i, { result: o.value })}
                      isDisabled={busy}
                    />
                  </Stack>
                  <Stack space="space.025">
                    {/* UI Kit drops aria-label on Textfield: a real label names the field. */}
                    <Label labelFor={`run-evidence-${i}`}>{`${g.name} evidence`}</Label>
                    <Textfield
                      id={`run-evidence-${i}`}
                      placeholder="Command and result"
                      value={g.evidence}
                      maxLength={L.evidence}
                      onChange={(e) => setGate(i, { evidence: String(e.target.value ?? '') })}
                    />
                  </Stack>
                </Inline>
              ))}
            </Stack>
          ) : (
            <Text size="small" color="color.text.subtle">
              No lane on this decision, so there are no gates to report.
            </Text>
          )}
          <Stack space="space.050">
            <Label labelFor="run-files">{`Files touched (one per line, up to ${L.files})`}</Label>
            <TextArea id="run-files" value={draft.files} onChange={(e) => setDraft({ ...draft, files: String(e.target.value ?? '') })} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="run-pr">Pull request (https:// link, optional)</Label>
            <Textfield id="run-pr" value={draft.pullRequest} maxLength={300} onChange={(e) => setDraft({ ...draft, pullRequest: String(e.target.value ?? '') })} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="run-questions">{`Open questions (optional, up to ${L.openQuestions} characters)`}</Label>
            <TextArea
              id="run-questions"
              value={draft.openQuestions}
              maxLength={L.openQuestions}
              onChange={(e) => setDraft({ ...draft, openQuestions: String(e.target.value ?? '') })}
            />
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
        <Button appearance="primary" onClick={() => void save()} isDisabled={busy || !draft.status || !draft.summary.trim()}>
          Save run
        </Button>
      </ModalFooter>
    </Modal>
  );
};

/** The Agent run section under an agent or hybrid decision. `decidedAt` reloads it after a re-decide. */
