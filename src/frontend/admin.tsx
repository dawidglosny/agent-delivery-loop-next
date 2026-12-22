import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CheckboxGroup,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { AdminView, SettingsDraft } from '../admin/resolvers';
import type { CriterionId } from '../aifit/engine/types';
import { CRITERION_NAME, rubricLabel } from '../aifit/copy';
import { RUBRIC_CODE_VERSION } from '../aifit/engine/settings';
import { LanesEditor } from './components/LanesEditor';
import { LoopSteps } from './components/AppIntro';

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; field?: string } };

const IDS: CriterionId[] = ['C1', 'C2', 'C3', 'C4', 'C5'];
const ISSUE_TYPES = ['Story', 'Task', 'Bug', 'Sub-task', 'Subtask', 'Epic'];
const NONE = { label: 'Not used', value: '' };
const narrow = xcss({ width: '96px' });
const section = xcss({
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'border.radius.200',
  padding: 'space.200',
});

const toDraft = (v: AdminView): SettingsDraft => ({
  thresholds: { ...v.settings.thresholds },
  weights: { ...v.settings.weights },
  enabledIssueTypes: [...v.settings.enabledIssueTypes],
  storyPointsFieldId: v.settings.storyPointsFieldId,
  maxStoryPoints: v.settings.maxStoryPoints,
  acFieldId: v.settings.acFieldId,
  designDomains: [...v.settings.designDomains],
  lanes: v.settings.lanes.map((l) => ({ ...l, gates: [...l.gates], scope: [...l.scope] })),
});

const NumberField = ({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (n: number) => void }) => (
  <Stack space="space.050">
    <Label labelFor={id}>{label}</Label>
    <Box xcss={narrow}>
      <Textfield
        id={id}
        type="number"
        value={String(value)}
        onChange={(e) => onChange(Number(e.target.value ?? 0))}
      />
    </Box>
  </Stack>
);

const App = () => {
  const [view, setView] = useState<AdminView | null>(null);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoProject, setDemoProject] = useState<string | null>(null);
  const [demo, setDemo] = useState<{ ok: boolean; text: string } | null>(null);
  const [adopt, setAdopt] = useState<{ ok: boolean; text: string } | null>(null);
  // The domains field keeps what the admin typed; it is split into domains for the draft. Null: show the saved list.
  const [domainsText, setDomainsText] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const r = (await invoke('admin.get')) as Envelope<AdminView>;
        if (r.ok) {
          setView(r.data);
          setDraft(toDraft(r.data));
          setDemoProject(r.data.projects[0]?.key ?? null);
        } else setError(r.error);
      } catch {
        setError({ message: "Couldn't load the settings. Reload the page to retry." });
      }
    })();
  }, []);

  if (!view || !draft) {
    return error ? (
      <SectionMessage appearance="error" title="Settings couldn't load">
        <Text>{error.message}</Text>
      </SectionMessage>
    ) : (
      <Spinner label="Loading settings" />
    );
  }

  const set = (patch: Partial<SettingsDraft>) => {
    setDraft({ ...draft, ...patch });
    setSaved(null);
  };
  const weightSum = IDS.reduce((a, id) => a + (draft.weights[id] || 0), 0);
  // Checked as the admin types (the server checks again on save): same rule as validateSettings.
  const { agent: tA, hybrid: tH } = draft.thresholds;
  const thresholdsOk = Number.isInteger(tA) && Number.isInteger(tH) && tH >= 1 && tH < tA && tA <= 100;
  // The same "vX.Y" the AI-Fit panel shows: the admin's version and the scoring code's version.
  const rubric = (v: number) => rubricLabel(v * 1000 + RUBRIC_CODE_VERSION);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = (await invoke('admin.save', { draft })) as Envelope<AdminView & { bumped: boolean }>;
      if (!r.ok) return setError(r.error);
      setView(r.data);
      setDraft(toDraft(r.data));
      setDomainsText(null);
      setSaved(
        r.data.bumped
          ? `Saved. Scoring changed, so rubric ${rubric(r.data.settings.rubricVersion)} applies; work items are re-scored when they are next opened or edited.`
          : 'Saved.',
      );
    } catch {
      setError({ message: "Couldn't save the settings. Nothing was changed. Retry." });
    } finally {
      setBusy(false);
    }
  };

  const createDemo = async () => {
    if (!demoProject) return;
    setBusy(true);
    setDemo(null);
    try {
      const r = (await invoke('admin.createDemo', { projectKey: demoProject })) as Envelope<{ keys: string[] }>;
      setDemo(
        r.ok
          ? { ok: true, text: `Created ${r.data.keys.join(', ')}. They are scored in the background within a few seconds.` }
          : { ok: false, text: r.error.message },
      );
    } catch {
      // The request may have reached Jira, so say where to look before retrying.
      setDemo({ ok: false, text: "Couldn't confirm the demo work items. Check the project for items labelled demo-adl before retrying." });
    } finally {
      setBusy(false);
    }
  };

  const adoptLedger = async () => {
    setBusy(true);
    setAdopt(null);
    try {
      const r = (await invoke('admin.adoptLedger')) as Envelope<{ adopted: number; alreadyStored: number; unreadable: number; truncated: boolean }>;
      setAdopt(
        r.ok
          ? {
              ok: true,
              text:
                `Adopted ${r.data.adopted} stored ${r.data.adopted === 1 ? 'value' : 'values'}; ${r.data.alreadyStored} already verified; ${r.data.unreadable} unreadable and left out.` +
                (r.data.truncated ? ' More work items have runs: run it again.' : ''),
            }
          : { ok: false, text: r.error.message },
      );
    } catch {
      setAdopt({ ok: false, text: "Couldn't confirm the adoption. Running it again is safe: verified data is never replaced." });
    } finally {
      setBusy(false);
    }
  };

  const fieldErr = (f: string) => (error?.field?.startsWith(f) ? <ErrorMessage>{error.message}</ErrorMessage> : null);
  const numberOptions = [NONE, ...view.numberFields.map((f) => ({ label: `${f.name} (${f.id})`, value: f.id }))];
  const textOptions = [NONE, ...view.textFields.map((f) => ({ label: `${f.name} (${f.id})`, value: f.id }))];
  const projectOptions = view.projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }));

  return (
    <Stack space="space.300">
      <Box xcss={section}>
        <Stack space="space.200">
          <Heading size="small">About Agent Delivery Loop</Heading>
          <Text>
            Helps software teams decide which Jira work items to hand to an AI coding agent, under which rules, and who signs off on
            the result. It never runs code, holds repository credentials or merges anything. Everything it stores stays in work item
            properties and Forge storage.
          </Text>
          <LoopSteps />
          <Text color="color.text.subtle">
            Teams work from Delegation board (Next) in each project's sidebar. Rovo users can ask the Delegation advisor (Next) agent
            what to delegate. To see the whole loop on sample data, create demo work items below.
          </Text>
        </Stack>
      </Box>

      <Box xcss={section}>
        <Stack space="space.200">
          <Heading size="small">Demo work items</Heading>
          <Text>
            Creates ten labelled work items (label demo-adl) that cover every band: agent-ready, ready with gaps, capped by risk,
            not ready and blocked, plus clear fits for the Tests and Docs lanes. Use them to try AI-Fit, Task Poker, the agent brief and the Delegation advisor agent. Project admins can also create them from the board.
          </Text>
          <Inline space="space.100" alignBlock="end">
            <Stack space="space.050">
              <Label labelFor="demo-project">Project</Label>
              <Select
                inputId="demo-project"
                options={projectOptions}
                value={projectOptions.find((o) => o.value === demoProject)}
                onChange={(o: { value: string }) => setDemoProject(o.value)}
              />
            </Stack>
            <Button onClick={() => void createDemo()} isDisabled={busy || !demoProject}>
              Create demo work items
            </Button>
          </Inline>
          {demo && (
            <SectionMessage appearance={demo.ok ? 'success' : 'error'}>
              <Text>{demo.text}</Text>
            </SectionMessage>
          )}
        </Stack>
      </Box>

      <Stack space="space.050">
        <Heading size="medium">Scoring and lanes</Heading>
        <Text color="color.text.subtle">
          {`How AI-Fit scores work item readiness for AI agents. Rubric ${rubric(view.settings.rubricVersion)}. Changing scoring fields starts a new version.`}
        </Text>
      </Stack>

      <Box xcss={section}>
        <Stack space="space.200">
          <Heading size="small">Delegation thresholds</Heading>
          <Inline space="space.300">
            <NumberField
              id="t-agent"
              label="Agent-ready from"
              value={draft.thresholds.agent}
              onChange={(n) => set({ thresholds: { ...draft.thresholds, agent: n } })}
            />
            <NumberField
              id="t-hybrid"
              label="Ready with gaps from"
              value={draft.thresholds.hybrid}
              onChange={(n) => set({ thresholds: { ...draft.thresholds, hybrid: n } })}
            />
          </Inline>
          {thresholdsOk ? fieldErr('thresholds') : <ErrorMessage>Use whole numbers with 1 ≤ Ready with gaps &lt; Agent-ready ≤ 100.</ErrorMessage>}
        </Stack>
      </Box>

      <Box xcss={section}>
        <Stack space="space.200">
          <Inline spread="space-between">
            <Heading size="small">Criteria weights</Heading>
            <Text as="span" color={weightSum === 100 ? 'color.text.success' : 'color.text.danger'}>{`Total ${weightSum} / 100`}</Text>
          </Inline>
          <Inline space="space.300" shouldWrap>
            {IDS.map((id) => (
              <NumberField
                key={id}
                id={`w-${id}`}
                label={CRITERION_NAME[id]}
                value={draft.weights[id]}
                onChange={(n) => set({ weights: { ...draft.weights, [id]: n } })}
              />
            ))}
          </Inline>
          {fieldErr('weights')}
        </Stack>
      </Box>

      <Box xcss={section}>
        <Stack space="space.200">
          <Heading size="small">Work items and fields</Heading>
          <Stack space="space.050">
            {/* CheckboxGroup takes no id, so a Label would point at nothing; each checkbox has its own label. */}
            <Text weight="medium">Scored work item types</Text>
            <CheckboxGroup
              name="types"
              options={ISSUE_TYPES.map((t) => ({ label: t, value: t }))}
              value={draft.enabledIssueTypes}
              onChange={(v: string[]) => set({ enabledIssueTypes: v })}
            />
            {fieldErr('enabledIssueTypes')}
          </Stack>
          <Inline space="space.300" shouldWrap alignBlock="start">
            <Stack space="space.050">
              <Label labelFor="sp-field">Story points field</Label>
              <Select
                inputId="sp-field"
                options={numberOptions}
                value={numberOptions.find((o) => o.value === (draft.storyPointsFieldId ?? '')) ?? NONE}
                onChange={(o: { value: string }) => set({ storyPointsFieldId: o.value || undefined })}
              />
              <HelperMessage>Used by "Scope and size". Pick your team's estimate field.</HelperMessage>
            </Stack>
            <NumberField
              id="max-sp"
              label="Max story points"
              value={draft.maxStoryPoints}
              onChange={(n) => set({ maxStoryPoints: n })}
            />
            <Stack space="space.050">
              <Label labelFor="ac-field">Acceptance criteria field</Label>
              <Select
                inputId="ac-field"
                options={textOptions}
                value={textOptions.find((o) => o.value === (draft.acFieldId ?? '')) ?? NONE}
                onChange={(o: { value: string }) => set({ acFieldId: o.value || undefined })}
              />
              <HelperMessage>Optional. Criteria in the description always count.</HelperMessage>
            </Stack>
          </Inline>
          {fieldErr('maxStoryPoints')}
          <Stack space="space.050">
            <Label labelFor="domains">Design link domains</Label>
            <Textfield
              id="domains"
              value={domainsText ?? draft.designDomains.join(', ')}
              onChange={(e) => {
                const text = String(e.target.value ?? '');
                setDomainsText(text);
                set({ designDomains: text.split(',').map((d) => d.trim()).filter(Boolean) });
              }}
            />
            <HelperMessage>Comma-separated, for example figma.com, www.figma.com</HelperMessage>
            {fieldErr('designDomains')}
          </Stack>
        </Stack>
      </Box>

      <Box xcss={section}>
        <LanesEditor
          lanes={draft.lanes}
          savedKeys={view.settings.lanes.map((l) => l.key)}
          error={error?.field?.startsWith('lanes') ? error : null}
          onChange={(lanes) => set({ lanes })}
        />
      </Box>

      {error && !error.field && (
        <SectionMessage appearance="error">
          <Text>{error.message}</Text>
        </SectionMessage>
      )}
      {saved && (
        <SectionMessage appearance="success">
          <Text>{saved}</Text>
        </SectionMessage>
      )}
      <Inline space="space.100">
        <Button appearance="primary" onClick={() => void save()} isDisabled={busy || !thresholdsOk}>
          Save settings
        </Button>
        <Button appearance="subtle" onClick={() => set(toDraft(view))} isDisabled={busy}>
          Discard changes
        </Button>
      </Inline>

      <Box xcss={section}>
        <Stack space="space.200">
          <Heading size="small">Verified agent runs, reviews and hand-offs</Heading>
          <Text>
            The app keeps its own copy of agent runs, review verdicts and hand-off markers, because work item properties can be
            edited through the Jira REST API by anyone with edit permission. Runs and verdicts without a copy are shown as
            unverified and do not count for review sign-off or rework; a hand-off without a copy puts the card in Needs attention.
            Adopt trusts the runs, verdicts and hand-offs stored on work items now, once, where there is no copy yet. Do this only
            if nobody has edited them outside the app.
          </Text>
          <Inline space="space.100">
            <Button onClick={() => void adoptLedger()} isDisabled={busy}>
              Adopt existing runs, reviews and hand-offs
            </Button>
          </Inline>
          {adopt && (
            <SectionMessage appearance={adopt.ok ? 'success' : 'error'}>
              <Text>{adopt.text}</Text>
            </SectionMessage>
          )}
        </Stack>
      </Box>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
