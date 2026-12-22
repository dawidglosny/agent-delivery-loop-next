// What the app does and how to try it: the loop's steps (shared by the board and the settings page)
// and the board's introduction with its demo work items.
import React, { useState } from 'react';
import { Box, Button, Heading, Inline, Link, SectionMessage, Stack, Text, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';
import type { IntroView } from '../../project/intro';
import { DEMO_COUNT_LIMIT } from '../../project/domain';

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

/** The loop in the order a work item goes through it, with where each step lives in Jira. */
export const LOOP_STEPS = [
  {
    name: 'Score',
    what: 'AI-Fit rates each work item 0–100 for an AI agent: acceptance criteria, scope, context, dependencies and risk. It names every gap and how many points fixing it adds.',
    where: 'Work item → AI-Fit panel',
  },
  {
    name: 'Decide',
    what: 'The team votes blind in Task Poker: human, agent or hybrid, the lane, model tier, budget and who reviews. Risky or unscored work cannot go to an agent without a human reviewer.',
    where: 'Work item → Task Poker panel',
  },
  {
    name: 'Hand off',
    what: 'The decision becomes a self-contained agent brief: task, acceptance criteria, context, risks, gates and a Report back template. Copy it, or let the agent fetch it through Rovo or MCP.',
    where: 'Task Poker → Hand off to agent',
  },
  {
    name: 'Track',
    what: 'The agent reports its run, another person approves or requests changes, and delivery is followed from Jira statuses: first-time-right and rework by option, band and lane.',
    where: 'This board → Agent work',
  },
] as const;

const stepText = xcss({ minWidth: '0', flexGrow: '1' });
const frame = xcss({
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'border.radius.200',
  padding: 'space.200',
});
/** A group inside the introduction: a sunken panel, so the steps and the demo read as two blocks. */
const group = xcss({ backgroundColor: 'elevation.surface.sunken', borderRadius: 'border.radius.200', padding: 'space.200' });
/**
 * One step: a raised box that grows to share the row. The starting width fits two per row on the board
 * and one per row on a phone (UI Kit has no media queries).
 */
const stepBox = xcss({
  backgroundColor: 'elevation.surface.raised',
  boxShadow: 'elevation.shadow.raised',
  borderRadius: 'border.radius',
  padding: 'space.150',
  flexGrow: '1',
  width: '260px',
});

/** The loop as four step boxes, in order: what each step does and where it lives in Jira. */
export const LoopSteps = () => (
  <Inline space="space.150" shouldWrap alignBlock="stretch">
    {LOOP_STEPS.map((s, i) => (
      <Box key={s.name} xcss={stepBox}>
        <Stack space="space.100">
          <Text as="span" weight="bold">{`${i + 1}. ${s.name}`}</Text>
          <Text as="span">{s.what}</Text>
          <Text as="span" size="small" color="color.text.subtle">
            {s.where}
          </Text>
        </Stack>
      </Box>
    ))}
  </Inline>
);

/** A titled group of the introduction; with `toggle`, its content opens and closes under the title. */
const Group = ({
  title,
  toggle,
  children,
}: {
  title: string;
  toggle?: { open: boolean; onToggle: () => void; summary: string };
  children: React.ReactNode;
}) => (
  <Box xcss={group}>
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center" space="space.100">
        <Heading size="xsmall">{title}</Heading>
        {toggle && (
          <Button appearance="subtle" spacing="compact" onClick={toggle.onToggle}>
            {toggle.open ? 'Hide steps' : 'Show steps'}
          </Button>
        )}
      </Inline>
      {toggle && !toggle.open ? (
        <Text as="span" color="color.text.subtle">
          {toggle.summary}
        </Text>
      ) : (
        children
      )}
    </Stack>
  </Box>
);

const STEPS_SUMMARY = LOOP_STEPS.map((s) => s.name).join(' → ');

const searchHref = (jql: string) => `/issues/?jql=${encodeURIComponent(jql)}`;

/** The board's introduction: what the app does, the loop, and demo work items to try it on. */
export const BoardIntro = ({
  intro,
  stepsOpenAtStart,
  projectKey,
  onHide,
  onDemoCreated,
}: {
  intro: IntroView;
  /** Steps expanded when the board opens: first visit or an empty board. */
  stepsOpenAtStart: boolean;
  projectKey: string;
  /** Null: the board is empty, so the introduction stays (it is the only thing that says what to do). */
  onHide: (() => void) | null;
  onDemoCreated: () => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState(stepsOpenAtStart);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const create = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = (await invoke('project.createDemo')) as Envelope<{ keys: string[] }>;
      setResult(
        r.ok
          ? { ok: true, text: `Created ${r.data.keys.join(', ')}. They are scored in the background; the board refreshes in a few seconds.` }
          : { ok: false, text: r.error.message },
      );
      if (r.ok) onDemoCreated();
    } catch {
      setResult({ ok: false, text: "Couldn't confirm the demo work items. Refresh the board before retrying: some may have been created." });
    } finally {
      setBusy(false);
    }
  };

  const hasDemo = intro.demoCount > 0;
  const count = intro.demoCount >= DEMO_COUNT_LIMIT ? `${DEMO_COUNT_LIMIT} or more` : String(intro.demoCount);

  return (
    <Box xcss={frame}>
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="start" space="space.100">
          <Stack space="space.050">
            <Heading size="small">What this board is for</Heading>
            <Text>
              Agent Delivery Loop helps your team decide which work items to hand to an AI coding agent, under which rules, and who
              signs off on the result. It never runs code or merges anything: Jira stays the place where the team decides.
            </Text>
          </Stack>
          {onHide && (
            <Button appearance="subtle" onClick={onHide}>
              Hide
            </Button>
          )}
        </Inline>

        <Group title="How it works" toggle={{ open: steps, onToggle: () => setSteps(!steps), summary: STEPS_SUMMARY }}>
          <LoopSteps />
        </Group>

        <Group title="Try it on demo work items">
          <Inline spread="space-between" alignBlock="center" space="space.200" shouldWrap>
            <Box xcss={stepText}>
              <Stack space="space.050">
                {hasDemo ? (
                  <Text>
                    {`${projectKey} has ${count} demo ${intro.demoCount === 1 ? 'work item' : 'work items'}. Open one and look at its AI-Fit and Task Poker panels. `}
                    <Link href={searchHref(intro.demoJql)} openNewTab>
                      Show demo work items
                    </Link>
                  </Text>
                ) : (
                  <Text>
                    {`Ten work items labelled demo-adl: ready for an agent, ready with gaps, capped by risk, not ready and blocked, plus clear fits for the Tests and Docs lanes. They are created in ${projectKey} as you and scored in the background.`}
                  </Text>
                )}
                {!intro.canCreateDemo && !hasDemo && (
                  <Text size="small" color="color.text.subtle">
                    Only project admins can create them.
                  </Text>
                )}
              </Stack>
            </Box>
            {intro.canCreateDemo && !hasDemo && (
              <Button appearance="primary" onClick={() => void create()} isDisabled={busy}>
                {`Create 10 demo work items in ${projectKey}`}
              </Button>
            )}
          </Inline>
        </Group>

        {result && (
          <SectionMessage appearance={result.ok ? 'success' : 'error'}>
            <Text>{result.text}</Text>
          </SectionMessage>
        )}
      </Stack>
    </Box>
  );
};
