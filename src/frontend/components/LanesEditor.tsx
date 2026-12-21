import React from 'react';
import {
  Box,
  Button,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  Lozenge,
  Select,
  Stack,
  Text,
  TextArea,
  Textfield,
  xcss,
} from '@forge/react';
import {
  IMPLEMENTER_NAME,
  isAutonomous,
  KIND_NAME,
  LANE_KINDS,
  LANE_IMPLEMENTERS,
  LANE_MODES,
  MAX_LANES,
  MAX_SCOPE,
  MODE_NAME,
} from '../../aifit/engine/lanes';
import type { Lane } from '../../aifit/engine/types';

const card = xcss({
  borderColor: 'color.border',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderRadius: 'border.radius.100',
  padding: 'space.150',
});
const field = xcss({ width: '220px' });

const IMPLEMENTERS = LANE_IMPLEMENTERS.map((v) => ({ label: IMPLEMENTER_NAME[v], value: v }));
const MODES = LANE_MODES.map((v) => ({ label: MODE_NAME[v], value: v }));
const KINDS = LANE_KINDS.map((v) => ({ label: KIND_NAME[v], value: v }));

const NEW_LANE: Lane = {
  key: '',
  name: '',
  implementer: 'claude-code',
  model: '',
  mode: 'plan-first',
  gates: ['Human code review'],
  scope: [],
  kind: 'any',
};

type Props = {
  lanes: Lane[];
  /** Keys already saved: they cannot be renamed, because decisions refer to them. */
  savedKeys: string[];
  error: { field?: string; message: string } | null;
  onChange: (lanes: Lane[]) => void;
};

export const LanesEditor = ({ lanes, savedKeys, error, onChange }: Props) => {
  const update = (i: number, patch: Partial<Lane>) => onChange(lanes.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const remove = (i: number) => onChange(lanes.filter((_, j) => j !== i));
  const errFor = (i: number) =>
    error?.field?.startsWith(`lanes.${i}.`) ? <ErrorMessage>{error.message}</ErrorMessage> : null;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="small">Agent lanes</Heading>
        <Text as="span" color="color.text.subtle">{`${lanes.length} / ${MAX_LANES}`}</Text>
      </Inline>
      <Text>
        A lane is how agent work is delegated: which tool implements it, in what mode, and which checks it must pass before a
        human lands it. Task Poker offers these lanes for agent and hybrid decisions.
      </Text>
      <Text color="color.text.subtle">
        Removing a lane or changing its mode marks the decisions that use it as needing a new decision: they are not handed to
        an agent until the team re-decides.
      </Text>
      {lanes.length === 0 && (
        <Text color="color.text.subtle">No lanes. Agent and hybrid decisions will have no lane to choose until you add one.</Text>
      )}
      {lanes.map((lane, i) => {
        const saved = savedKeys.includes(lane.key);
        const id = (f: string) => `lane-${i}-${f}`;
        return (
          <Box key={i} xcss={card}>
            <Stack space="space.150">
              <Inline spread="space-between" alignBlock="center">
                <Inline space="space.100" alignBlock="center">
                  <Heading size="xsmall">{lane.name || 'New lane'}</Heading>
                  {isAutonomous(lane) ? <Lozenge appearance="moved">Autonomous</Lozenge> : <Lozenge>Supervised</Lozenge>}
                </Inline>
                <Button appearance="subtle" onClick={() => remove(i)}>
                  Remove
                </Button>
              </Inline>
              <Inline space="space.200" shouldWrap alignBlock="start">
                <Box xcss={field}>
                  <Stack space="space.050">
                    <Label labelFor={id('key')}>Key</Label>
                    <Textfield
                      id={id('key')}
                      value={lane.key}
                      isDisabled={saved}
                      onChange={(e) => update(i, { key: String(e.target.value ?? '') })}
                    />
                    <HelperMessage>{saved ? 'Saved keys cannot change.' : 'For example tests. Cannot change after saving.'}</HelperMessage>
                  </Stack>
                </Box>
                <Box xcss={field}>
                  <Stack space="space.050">
                    <Label labelFor={id('name')}>Name</Label>
                    <Textfield id={id('name')} value={lane.name} onChange={(e) => update(i, { name: String(e.target.value ?? '') })} />
                  </Stack>
                </Box>
                <Box xcss={field}>
                  <Stack space="space.050">
                    <Label labelFor={id('impl')}>Implementer</Label>
                    <Select
                      inputId={id('impl')}
                      options={IMPLEMENTERS}
                      value={IMPLEMENTERS.find((o) => o.value === lane.implementer) ?? null}
                      onChange={(o: { value: Lane['implementer'] }) => update(i, { implementer: o.value })}
                    />
                  </Stack>
                </Box>
                <Box xcss={field}>
                  <Stack space="space.050">
                    <Label labelFor={id('mode')}>Mode</Label>
                    <Select
                      inputId={id('mode')}
                      options={MODES}
                      value={MODES.find((o) => o.value === lane.mode) ?? null}
                      onChange={(o: { value: Lane['mode'] }) => update(i, { mode: o.value })}
                    />
                    <HelperMessage>
                      {isAutonomous(lane)
                        ? 'Autonomous: the agent runs without step-by-step confirmation. A human still reviews and lands the work.'
                        : 'Supervised: a person confirms the agent’s steps while it works.'}
                    </HelperMessage>
                  </Stack>
                </Box>
                <Box xcss={field}>
                  <Stack space="space.050">
                    <Label labelFor={id('kind')}>Kind</Label>
                    <Select
                      inputId={id('kind')}
                      options={KINDS}
                      value={KINDS.find((o) => o.value === lane.kind) ?? null}
                      onChange={(o: { value: Lane['kind'] }) => update(i, { kind: o.value })}
                    />
                    <HelperMessage>
                      {lane.kind === 'any'
                        ? 'No file check: any work item can use this lane.'
                        : 'Task Poker warns when a work item names files outside this kind, and the run shows changed files outside it.'}
                    </HelperMessage>
                  </Stack>
                </Box>
                <Box xcss={field}>
                  <Stack space="space.050">
                    <Label labelFor={id('model')}>Model</Label>
                    <Textfield id={id('model')} value={lane.model} onChange={(e) => update(i, { model: String(e.target.value ?? '') })} />
                    <HelperMessage>Optional. Empty uses the implementer's default.</HelperMessage>
                  </Stack>
                </Box>
              </Inline>
              <Stack space="space.050">
                <Label labelFor={id('gates')}>Verification gates</Label>
                <TextArea
                  id={id('gates')}
                  value={lane.gates.join('\n')}
                  minimumRows={3}
                  onChange={(e) => update(i, { gates: String(e.target.value ?? '').split('\n') })}
                />
                <HelperMessage>One check per line. The agent's work must pass them before a human lands it.</HelperMessage>
              </Stack>
              <Stack space="space.050">
                <Label labelFor={id('scope')}>Scope</Label>
                <TextArea
                  id={id('scope')}
                  value={lane.scope.join('\n')}
                  minimumRows={2}
                  onChange={(e) => update(i, { scope: String(e.target.value ?? '').split('\n') })}
                />
                <HelperMessage>
                  {`Optional. What the agent may change in this lane, one boundary per line (up to ${MAX_SCOPE}). The agent brief lists them.`}
                </HelperMessage>
              </Stack>
              {errFor(i)}
            </Stack>
          </Box>
        );
      })}
      {error?.field === 'lanes' && <ErrorMessage>{error.message}</ErrorMessage>}
      <Inline>
        <Button
          iconBefore="add"
          onClick={() => onChange([...lanes, { ...NEW_LANE, gates: [...NEW_LANE.gates], scope: [] }])}
          isDisabled={lanes.length >= MAX_LANES}
        >
          Add lane
        </Button>
      </Inline>
    </Stack>
  );
};
