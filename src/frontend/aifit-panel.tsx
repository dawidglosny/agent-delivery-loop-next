import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  EmptyState,
  Heading,
  Icon,
  Inline,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { events, invoke, view } from '@forge/bridge';
import {
  BAND_APPEARANCE,
  BAND_LABEL,
  CRITERION_NAME,
  criterionReason,
  criterionStatus,
  riskNote,
  rubricLabel,
  gapCopy,
  projectionText,
  relativeTime,
} from '../aifit/copy';
import type { Band, CriterionResult, GapAction } from '../aifit/engine/types';
import { AddCriteriaModal, LinkDesignModal } from './components/AifitModals';
import type { Envelope, PanelView } from '../aifit/resolvers';
import { AIFIT_SCORED_EVENT, announceScoredAt, scoredPayload } from './scoredEvent';

type Scored = Extract<PanelView, { state: 'scored' }>;

const STATUS_ICON = {
  pass: { glyph: 'check-circle', color: 'color.icon.success', label: 'Passed' },
  partial: { glyph: 'warning', color: 'color.icon.warning', label: 'Partly met' },
  fail: { glyph: 'cross-circle', color: 'color.icon.danger', label: 'Not met' },
} as const;

const barBox = xcss({ width: '96px' });
const gapsBox = xcss({ borderTopWidth: 'border.width', borderTopStyle: 'solid', borderTopColor: 'color.border' });

const CriterionRow = ({ c }: { c: CriterionResult }) => {
  const status = criterionStatus(c);
  const icon = c.id === 'C5' && (c.domains?.length ?? 0) > 0 ? STATUS_ICON.partial : STATUS_ICON[status];
  return (
    <Inline spread="space-between" alignBlock="center" space="space.100">
      <Inline space="space.100" alignBlock="center">
        <Icon glyph={icon.glyph} color={icon.color} label={icon.label} size="small" />
        <Stack>
          <Text weight="medium">{CRITERION_NAME[c.id]}</Text>
          <Text size="small" color="color.text.subtle">
            {criterionReason(c)}
          </Text>
        </Stack>
      </Inline>
      <Inline space="space.100" alignBlock="center">
        <Box xcss={barBox}>
          <ProgressBar
            value={c.max === 0 ? 1 : c.points / c.max}
            appearance={status === 'pass' ? 'success' : 'default'}
            ariaLabel={`${CRITERION_NAME[c.id]}: ${c.points} of ${c.max}`}
          />
        </Box>
        <Text as="span" weight="medium">
          {c.points}/{c.max}
        </Text>
      </Inline>
    </Inline>
  );
};

const Thresholds = ({ band, t }: { band: Band; t: Scored['thresholds'] }) => (
  <Stack space="space.050">
    <Text size="small" weight="medium">
      Delegation thresholds
    </Text>
    <Inline space="space.050" shouldWrap>
      <Lozenge appearance="removed" isBold={band === 'human'}>{`Not ready < ${t.hybrid}`}</Lozenge>
      <Lozenge appearance="moved" isBold={band === 'hybrid'}>{`Ready with gaps ${t.hybrid}–${t.agent - 1}`}</Lozenge>
      <Lozenge appearance="success" isBold={band === 'agent'}>{`Agent-ready ≥ ${t.agent}`}</Lozenge>
    </Inline>
  </Stack>
);

type ActionKind = Exclude<GapAction, null>;
const ACTION_LABEL: Record<ActionKind, string> = { addCriteria: 'Add criteria', linkDesign: 'Link design' };

const ScoredView = ({
  view,
  onRescore,
  onAction,
  busy,
  notice,
}: {
  view: Scored;
  onRescore: () => void;
  onAction: (a: ActionKind) => void;
  busy: boolean;
  notice: string | null;
}) => {
  const r = view.result;
  const c5 = r.criteria.find((c) => c.id === 'C5');
  const projection = projectionText(r);
  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="start">
        <Stack space="space.050">
          <Heading size="small">Work item readiness for AI agents</Heading>
          <Text size="small" color="color.text.subtle">
            {`Scored ${relativeTime(r.scoredAt)} · Rubric ${rubricLabel(r.rubricVersion)} · 5 criteria`}
          </Text>
        </Stack>
        <Button appearance="subtle" iconBefore="refresh" onClick={onRescore} isDisabled={busy}>
          Re-score
        </Button>
      </Inline>

      <Stack space="space.100">
        <Inline space="space.100" alignBlock="baseline">
          <Heading size="xlarge">{String(r.score)}</Heading>
          <Text as="span" color="color.text.subtle">/ 100</Text>
          <Lozenge appearance={BAND_APPEARANCE[r.band]} isBold>
            {BAND_LABEL[r.band]}
          </Lozenge>
          {r.bandCapped && <Lozenge appearance="removed">Capped by risk</Lozenge>}
        </Inline>
        {riskNote(c5?.domains ?? [], r.bandCapped) && (
          <Text size="small" color="color.text.subtle">{riskNote(c5?.domains ?? [], r.bandCapped)}</Text>
        )}
        <ProgressBar value={r.score / 100} ariaLabel={`Readiness score ${r.score} of 100`} />
      </Stack>

      <Thresholds band={r.band} t={view.thresholds} />

      {notice && (
        <SectionMessage appearance="information">
          <Text>{notice}</Text>
        </SectionMessage>
      )}

      <Stack space="space.150">
        <Inline spread="space-between">
          <Heading size="xsmall">Readiness criteria</Heading>
          <Text as="span" size="small" color="color.text.subtle">
            Score / weight
          </Text>
        </Inline>
        {r.criteria.map((c) => (
          <CriterionRow key={c.id} c={c} />
        ))}
      </Stack>

      {r.gaps.length > 0 ? (
        <Box xcss={gapsBox} paddingBlockStart="space.150">
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Heading size="xsmall">Fix before delegating</Heading>
              <Badge appearance="important">{r.gaps.length}</Badge>
            </Inline>
            {r.gaps.map((g) => {
              const copy = gapCopy(g);
              return (
                <SectionMessage key={g.id} appearance="warning" title={copy.title}>
                  <Stack space="space.100">
                    <Text>{copy.description}</Text>
                    {view.canEdit && g.action && (
                      <Inline>
                        <Button onClick={() => onAction(g.action as ActionKind)} isDisabled={busy}>
                          {ACTION_LABEL[g.action]}
                        </Button>
                      </Inline>
                    )}
                  </Stack>
                </SectionMessage>
              );
            })}
            {projection && (
              <Inline space="space.050" alignBlock="center">
                <Icon glyph="check-circle" color="color.icon.success" label="" size="small" />
                <Text as="span" color="color.text.success" weight="medium">
                  {projection}
                </Text>
              </Inline>
            )}
          </Stack>
        </Box>
      ) : (
        <SectionMessage appearance="success">
          <Text>No gaps found. Ready to delegate.</Text>
        </SectionMessage>
      )}

      {r.truncated && (
        <Text size="small" color="color.text.subtle">
          Description longer than 50,000 characters. Only the first part was analysed.
        </Text>
      )}
      {view.propertyWriteFailed && (
        <Text size="small" color="color.text.subtle">
          Couldn't save the score for search. It will retry automatically.
        </Text>
      )}
    </Stack>
  );
};

const App = () => {
  const [res, setRes] = useState<Envelope<PanelView> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [modal, setModal] = useState<ActionKind | null>(null);
  const issueId = useRef<Promise<string | null> | null>(null);
  const announced = useRef<string | null>(null);

  /** Tells Task Poker on this work item that a new score was stored (KAN-14); a failure changes nothing here. */
  const announce = useCallback((r: Envelope<PanelView>) => {
    const at = announceScoredAt(announced.current, r);
    if (!at) return;
    announced.current = at;
    issueId.current ??= view
      .getContext()
      .then((c) => {
        const id = (c.extension as { issue?: { id?: string | number } } | undefined)?.issue?.id;
        return id === undefined || id === null ? null : String(id);
      })
      .catch(() => null);
    void issueId.current
      .then((id) => (id ? events.emit(AIFIT_SCORED_EVENT, scoredPayload(id)) : undefined))
      .catch(() => undefined);
  }, []);

  /** Numbers every request: only the newest one's answer is shown, and only it ends the busy state. */
  const latest = useRef(0);
  /** A description edit in flight: a double click must not send a second one (QA M1). */
  const writing = useRef(false);
  const load = useCallback(async (fn: 'aifit.getScore' | 'aifit.rescore') => {
    const mine = ++latest.current;
    setBusy(true);
    setNotice(null);
    try {
      const r = (await invoke(fn)) as Envelope<PanelView>;
      if (mine !== latest.current) return; // a newer request (re-score, edit, fix) answers instead
      if (!r.ok && r.error.code === 'RATE_LIMITED') setNotice(r.error.message);
      else {
        setRes(r);
        announce(r);
      }
    } catch {
      if (mine === latest.current) setRes({ ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Retry.' } });
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }, [announce]);

  useEffect(() => {
    void load('aifit.getScore');
  }, [load]);

  // Re-score when the work item is edited in the issue view (description, links, fields).
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    events
      .on('JIRA_ISSUE_CHANGED', () => {
        clearTimeout(timer);
        timer = setTimeout(() => void load('aifit.getScore'), 1500);
      })
      .then((sub) => {
        unsubscribe = () => sub.unsubscribe();
      })
      .catch(() => undefined);
    return () => {
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, [load]);

  if (!res) return <Spinner label="Scoring this work item" />;

  if (!res.ok) {
    return (
      <SectionMessage appearance="error" title="AI-Fit couldn't score this work item">
        <Text>{res.error.message}</Text>
        <Button onClick={() => void load('aifit.getScore')} isDisabled={busy}>
          Retry
        </Button>
      </SectionMessage>
    );
  }

  if (res.data.state === 'notApplicable') {
    return (
      <Text>{`AI-Fit doesn't score ${res.data.issueTypeName || 'these'} work items. Change this in Agent Delivery Loop settings.`}</Text>
    );
  }

  /** Runs an action resolver; returns an error message for the modal, or null on success. */
  const submit = (fn: 'aifit.appendCriteria' | 'aifit.linkDesign') => async (input: Record<string, string>) => {
    if (writing.current) return null;
    writing.current = true;
    const mine = ++latest.current;
    try {
      const r = (await invoke(fn, input)) as Envelope<PanelView>;
      if (!r.ok) return r.error.message;
      // A score read that started earlier must not replace this one.
      if (mine === latest.current) {
        setRes(r);
        announce(r);
        setBusy(false); // a load it replaced leaves the busy state to the newest request
      }
      setModal(null);
      // Another edit landed around the append: say so, and leave the reload to the person.
      const overlap = r.data.state === 'scored' ? r.data.notice : undefined;
      if (overlap) {
        setNotice(overlap);
        return null;
      }
      // Reload the issue view so the description editor is not stale; editing a
      // stale copy would overwrite the appended criteria.
      if (fn === 'aifit.appendCriteria') void view.refresh().catch(() => undefined);
      return null;
    } catch {
      return 'Something went wrong. Retry.';
    } finally {
      writing.current = false;
    }
  };

  if (res.data.isEmpty) {
    const canEdit = res.data.canEdit;
    return (
      <>
        <EmptyState
          header="Nothing to score yet"
          description="AI-Fit checks whether an AI agent could pick this work item up: acceptance criteria, scope, context, dependencies and risk. Describe the goal and add acceptance criteria, and the score appears here automatically."
          width="narrow"
          headingLevel={3}
          primaryAction={
            canEdit ? (
              <Button appearance="primary" onClick={() => setModal('addCriteria')}>
                Add acceptance criteria
              </Button>
            ) : undefined
          }
        />
        {modal === 'addCriteria' && <AddCriteriaModal onClose={() => setModal(null)} onSubmit={submit('aifit.appendCriteria')} />}
      </>
    );
  }

  return (
    <>
      <ScoredView
        view={res.data}
        onRescore={() => void load('aifit.rescore')}
        onAction={setModal}
        busy={busy}
        notice={notice}
      />
      {modal === 'addCriteria' && <AddCriteriaModal onClose={() => setModal(null)} onSubmit={submit('aifit.appendCriteria')} />}
      {modal === 'linkDesign' && (
        <LinkDesignModal onClose={() => setModal(null)} onSubmit={submit('aifit.linkDesign')} domain="figma.com" />
      )}
    </>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
