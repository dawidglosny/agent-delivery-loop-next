// Agent run results: what the agent reported back, recorded by a person. Self-reported, not verified.
import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Heading,
  Inline,
  Label,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  User,
} from '@forge/react';
import { localDay } from '../../shared/index-date';
import { invoke } from '@forge/bridge';
import type { AgentRunView } from '../../run/resolvers';
import type { ReviewState, Verdict } from '../../review/domain';
import { GATE_LABEL, RUN_STATUSES, STATUS_LABEL, type GateResult, type RunDraft, type RunSource, type RunStatus, type RunView } from '../../run/domain';

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; field?: string } };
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

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const RunCard = ({ r, children }: { r: RunView; children?: React.ReactNode }) => (
  <Stack space="space.075">
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Lozenge appearance={r.appearance} isBold>
        {r.statusLabel}
      </Lozenge>
      <Text size="small" color="color.text.subtle">{`Recorded on ${localDay(r.recordedAt)}`}</Text>
    </Inline>
    <Inline space="space.050" alignBlock="center">
      <Text size="small" color="color.text.subtle">
        by
      </Text>
      <User accountId={r.recordedBy} />
    </Inline>
    {r.sourceText && (
      <Text size="small" color="color.text.subtle">
        {r.sourceText}
      </Text>
    )}
    {r.outsideText && (
      <Text size="small" color="color.text.warning">
        {r.outsideText}
      </Text>
    )}
    <Text>{r.summary}</Text>
    {r.gates.length > 0 && (
      <Stack space="space.025">
        <Text weight="medium">Gates</Text>
        {r.gates.map((g) => (
          <Text key={g.name} size="small" color={g.failed ? 'color.text.danger' : undefined}>{`${g.name}: ${g.text}`}</Text>
        ))}
      </Stack>
    )}
    <Stack space="space.025">
      <Text weight="medium">Files touched</Text>
      {r.filesText ? (
        <Text size="small" color="color.text.subtle">
          {r.filesText}
        </Text>
      ) : (
        <>
          {r.files.map((f) => (
            <Text key={f} size="small">
              {f}
            </Text>
          ))}
          {r.moreFiles > 0 && (
            <Text size="small" color="color.text.subtle">{`+${r.moreFiles} more`}</Text>
          )}
        </>
      )}
    </Stack>
    <Inline space="space.050" alignBlock="center">
      <Text weight="medium">Pull request:</Text>
      {r.pullRequest ? (
        <Link href={r.pullRequest} openNewTab>
          {r.pullRequest}
        </Link>
      ) : (
        <Text size="small" color="color.text.subtle">
          Not reported
        </Text>
      )}
    </Inline>
    {r.openQuestions && <Text>{`Open questions: ${r.openQuestions}`}</Text>}
    {children}
  </Stack>
);

/** The review line of a run: state, who and when, the note, and superseded verdicts. */
const ReviewLine = ({ s, hideText = false }: { s: ReviewState; hideText?: boolean }) => (
  <Stack space="space.050">
    <Inline space="space.100" alignBlock="center" shouldWrap>
      <Text weight="medium">Review:</Text>
      <Lozenge appearance={s.appearance}>{s.label}</Lozenge>
      {!hideText && (
        <Text size="small" color="color.text.subtle">
          {s.text}
        </Text>
      )}
    </Inline>
    {s.reviewedBy && (
      <Inline space="space.050" alignBlock="center">
        <Text size="small" color="color.text.subtle">
          by
        </Text>
        <User accountId={s.reviewedBy} />
      </Inline>
    )}
    {s.note && <Text>{`Reviewer's note: ${s.note}`}</Text>}
    {s.earlier > 0 && (
      <Text size="small" color="color.text.subtle">{`${s.earlier} earlier ${s.earlier === 1 ? 'verdict' : 'verdicts'} on this run`}</Text>
    )}
  </Stack>
);

const VERDICT_TITLE: Record<Verdict, string> = { approved: 'Approve this run', 'changes-requested': 'Request changes' };

const ReviewModal = ({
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
            <Text>Run:</Text>
            <Lozenge appearance={run.appearance}>{run.statusLabel}</Lozenge>
            <Text size="small" color="color.text.subtle">{`recorded on ${localDay(run.recordedAt)}`}</Text>
          </Inline>
          {run.pullRequest ? (
            <Inline space="space.050" alignBlock="center">
              <Text>Pull request:</Text>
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

const RecordModal = ({ view, onClose, onSaved }: { view: Extract<AgentRunView, { available: true }>; onClose: () => void; onSaved: (v: AgentRunView) => void }) => {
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
export const AgentRun = ({ decidedAt }: { decidedAt: string }) => {
  const [res, setRes] = useState<AgentRunView | null>(null);
  const [open, setOpen] = useState(false);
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

  if (!res) return <Spinner label="Loading agent runs" size="small" />;

  if (!res.available) {
    return (
      <Stack space="space.100">
        <Heading size="xsmall">Agent run</Heading>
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
        <Inline space="space.100">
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
      <Heading size="xsmall">Agent run</Heading>
      <Text size="small" color="color.text.subtle">
        {res.selfReport}
      </Text>
      {latest ? <RunCard r={latest}>{latestReview}</RunCard> : <Text>{res.noRuns}</Text>}
      {earlier.length > 0 && (
        <Stack space="space.100">
          <Inline>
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
      {res.canRecord ? (
        <Inline>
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
