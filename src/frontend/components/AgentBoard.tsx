// The Agent work tab: who acts next on agent and hybrid work. Read-only: nothing here changes Jira.
import React, { useState } from 'react';
import { Box, Button, DynamicTable, Heading, Inline, Link, Lozenge, SectionMessage, Stack, Text, xcss } from '@forge/react';
import { COLUMN_LABEL, UNVERIFIED_TAG, waitingDays, waitingText, type Card, type Column } from '../../board/domain';
import { trackRecordText, type LaneRecord } from '../../outcome/lanes';
import type { ProjectView } from '../../project/resolvers';
import { TableScroll, tileBase } from './layout';

type Board = ProjectView['board'];
type LozengeAppearance = 'default' | 'inprogress' | 'moved' | 'new' | 'removed' | 'success';

const STATE_APPEARANCE: Record<Column, LozengeAppearance> = {
  attention: 'removed',
  rework: 'moved',
  review: 'inprogress',
  ready: 'new',
  dispatched: 'inprogress',
  landed: 'success',
};

const tile = xcss({ ...tileBase, backgroundColor: 'color.background.neutral', width: '160px' });
const frame = xcss({ width: '100%', maxWidth: '100%', minWidth: '0' });

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const Tile = ({ label, value, detail }: { label: string; value: number; detail: string }) => (
  <Box xcss={tile}>
    <Stack space="space.050">
      <Text size="small" color="color.text.subtle">
        {label}
      </Text>
      <Heading size="medium">{String(value)}</Heading>
      <Text size="small" color="color.text.subtle">
        {detail}
      </Text>
    </Stack>
  </Box>
);

/**
 * Only the warnings (tags with `explain`). Their reasons are long, so they open under a "Why" button: a button,
 * unlike a tooltip, can be reached from the keyboard. The run and review state is already in the Next step cell,
 * and unverified data has one banner for the whole tab.
 */
const Tags = ({ c }: { c: Card }) => {
  const [open, setOpen] = useState(false);
  const tags = c.tags.filter((t) => t.explain && t.label !== UNVERIFIED_TAG);
  if (!tags.length) return null;
  const why = tags.filter((t) => t.tooltip);
  return (
    <Stack space="space.050">
      <Inline space="space.050" alignBlock="center" shouldWrap>
        {tags.map((t) => (
          <Lozenge key={t.label} appearance={t.appearance}>
            {t.label}
          </Lozenge>
        ))}
        {why.length > 0 && (
          <Button appearance="subtle" spacing="compact" onClick={() => setOpen(!open)}>
            {open ? 'Hide why' : 'Why'}
          </Button>
        )}
      </Inline>
      {open &&
        why.map((t) => (
          <Text key={`why-${t.label}`} as="span" size="small" color="color.text.subtle">
            {`${t.label.replace(/\?$/, '')}: ${t.tooltip}`}
          </Text>
        ))}
    </Stack>
  );
};

const ItemCell = ({ c }: { c: Card }) => (
  <Stack space="space.075">
    <Stack space="space.025">
      <Link href={`/browse/${c.key}`}>{c.key}</Link>
      <Text as="span">{c.summary}</Text>
    </Stack>
    <Tags c={c} />
  </Stack>
);

/** Always in the same order: the state, the next step, then why. */
const NextCell = ({ c }: { c: Card }) => (
  <Stack space="space.050" alignInline="start">
    <Lozenge appearance={STATE_APPEARANCE[c.column]}>{COLUMN_LABEL[c.column]}</Lozenge>
    {c.next && <Text as="span">{c.next}</Text>}
    <Text as="span" size="small" color="color.text.subtle">
      {c.reason}
    </Text>
  </Stack>
);

const laneName = (b: Board, key: string) => b.lanes.find((l) => l.key === key)?.name ?? key;

// Widths in percent, so the date column does not wrap.
const HEAD = (step: string, last: string) => ({
  cells: [
    // Next step right after the work item: on a narrow screen it stays in view without scrolling.
    { key: 'item', content: 'Work item', width: 34 },
    { key: 'next', content: step, width: 40 },
    { key: 'lane', content: 'Lane', width: 12 },
    { key: 'wait', content: last, width: 14 },
  ],
});

const rows = (cards: Card[], b: Board, now: number) =>
  cards.map((c) => ({
    key: c.id,
    cells: [
      { key: 'item', content: <ItemCell c={c} /> },
      { key: 'next', content: <NextCell c={c} /> },
      { key: 'lane', content: <Text size="small">{laneName(b, c.lane)}</Text> },
      {
        key: 'wait',
        content: (
          <Text size="small" color="color.text.subtle">
            {c.column === 'landed' ? (c.since ? c.since.slice(0, 10) : '—') : waitingText(waitingDays(c.since, now))}
          </Text>
        ),
      },
    ],
  }));

const LANE_HEAD = {
  cells: [
    { key: 'lane', content: 'Lane' },
    { key: 'person', content: 'Waiting on you' },
    { key: 'agent', content: 'With the agent' },
    { key: 'done', content: 'Landed' },
    { key: 'record', content: 'Track record' },
  ],
};

export const AgentBoard = ({ board, byLane }: { board: Board; byLane: LaneRecord[] | null }) => {
  const [lane, setLane] = useState<string | null>(null);
  const [showLanded, setShowLanded] = useState(false);
  const now = Date.now();
  const only = (cards: Card[]) => (lane ? cards.filter((c) => c.lane === lane) : cards);
  const person = only(board.queue.person);
  const agent = only(board.queue.agent);
  const done = only(board.queue.done);
  const total = board.queue.person.length + board.queue.agent.length + board.queue.done.length;
  const count = (col: Column) => person.filter((c) => c.column === col).length;
  const breakdown = [
    [count('attention'), 'needs attention', 'need attention'],
    [count('rework'), 'to rework', 'to rework'],
    [count('review'), 'to review', 'to review'],
    [count('ready'), 'to hand off', 'to hand off'],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
    .join(' · ');
  const oldest = agent.reduce<number | null>((m, c) => {
    const d = waitingDays(c.since, now);
    return d === null ? m : Math.max(m ?? 0, d);
  }, null);
  const reworked = done.filter((c) => c.reworked).length;
  const s = board.skipped;

  return (
    <Box xcss={frame}>
      <Stack space="space.250">
        <Text size="small" color="color.text.subtle">
          Who acts next on work decided for an agent or both. Read-only: act in Task Poker, the run form or the work item.
        </Text>

        {board.dispatchUnavailable && (
          <SectionMessage appearance="warning">
            <Text>Dispatch markers are unavailable right now, so open work items are shown as needing attention. Refresh to try again.</Text>
          </SectionMessage>
        )}
        {board.unverified > 0 && (
          <SectionMessage appearance="warning">
            <Text>{`${plural(board.unverified, 'work item has', 'work items have')} run, review or hand-off data saved outside the app (or before verified storage). It is not trusted or counted. A Jira admin can adopt it in Agent Delivery Loop settings (Next).`}</Text>
          </SectionMessage>
        )}

        {total === 0 ? (
          <Text>No agent or hybrid work is decided yet. Run Task Poker on a work item to start.</Text>
        ) : (
          <>
            {board.lanes.length > 1 && (
              // Wraps instead of running off a narrow screen (a ButtonGroup does not wrap).
              <Inline space="space.050" shouldWrap>
                <Button isSelected={lane === null} onClick={() => setLane(null)}>
                  All lanes
                </Button>
                {board.lanes.map((l) => (
                  <Button key={l.key} isSelected={lane === l.key} onClick={() => setLane(l.key)}>
                    {`${l.name} (${l.total})`}
                  </Button>
                ))}
              </Inline>
            )}

            <Inline space="space.150" alignBlock="stretch" shouldWrap>
              <Tile label="Waiting on you" value={person.length} detail={breakdown || 'Nothing to do'} />
              <Tile
                label="With the agent"
                value={agent.length}
                detail={agent.length ? `Oldest hand-off: ${waitingText(oldest)}` : 'Nothing handed off'}
              />
              <Tile
                label={`Landed (last 14 days)`}
                value={done.length}
                detail={done.length ? `${reworked} reworked before landing` : 'Nothing landed yet'}
              />
            </Inline>

            <Stack space="space.100">
              <Heading size="small">Waiting on you</Heading>
              <TableScroll compact>
                <DynamicTable
                  head={HEAD('Next step', 'Waiting')}
                  rows={rows(person, board, now)}
                  rowsPerPage={10}
                  emptyView={<Text>Nothing is waiting on a person.</Text>}
                />
              </TableScroll>
            </Stack>

            <Stack space="space.100">
              <Heading size="small">With the agent</Heading>
              <TableScroll compact>
                <DynamicTable
                  head={HEAD('Next step', 'Handed off')}
                  rows={rows(agent, board, now)}
                  rowsPerPage={10}
                  emptyView={<Text>No work is with an agent. Hand off a work item from Waiting on you.</Text>}
                />
              </TableScroll>
            </Stack>

            {!lane && (
              <Stack space="space.100">
                <Heading size="small">Lanes</Heading>
                <TableScroll compact>
                <DynamicTable
                  head={LANE_HEAD}
                  rows={board.lanes.map((l) => {
                    const rec = byLane?.find((r) => r.key === l.key);
                    return {
                      key: l.key,
                      cells: [
                        {
                          key: 'lane',
                          content: (
                            <Button appearance="subtle" onClick={() => setLane(l.key)}>
                              {l.name}
                            </Button>
                          ),
                        },
                        { key: 'person', content: <Text>{String(l.actors.person)}</Text> },
                        { key: 'agent', content: <Text>{String(l.actors.agent)}</Text> },
                        { key: 'done', content: <Text>{String(l.actors.done)}</Text> },
                        {
                          key: 'record',
                          content: (
                            <Text size="small" color="color.text.subtle">
                              {byLane ? trackRecordText(rec) : 'Unavailable right now'}
                            </Text>
                          ),
                        },
                      ],
                    };
                  })}
                />
                </TableScroll>
                {board.emptyLanes.length > 0 && (
                  <Text size="small" color="color.text.subtle">{`No work in: ${board.emptyLanes.join(', ')}.`}</Text>
                )}
              </Stack>
            )}

            <Stack space="space.100">
              <Inline space="space.100" alignBlock="center">
                <Heading size="small">{`Landed (${done.length})`}</Heading>
                {done.length > 0 && (
                  <Button appearance="subtle" onClick={() => setShowLanded(!showLanded)}>
                    {showLanded ? 'Hide' : 'Show'}
                  </Button>
                )}
              </Inline>
              {showLanded && (
                <TableScroll compact>
                  <DynamicTable head={HEAD('How it landed', 'Done on')} rows={rows(done, board, now)} rowsPerPage={10} />
                </TableScroll>
              )}
            </Stack>
          </>
        )}

        <Stack space="space.050">
          {s.human > 0 && (
            <Text size="small" color="color.text.subtle">{`${plural(s.human, 'work item is', 'work items are')} decided for a human: see Work items.`}</Text>
          )}
          {s.voting > 0 && (
            <Text size="small" color="color.text.subtle">{`${plural(s.voting, 'work item is', 'work items are')} being re-decided in Task Poker.`}</Text>
          )}
          <Text size="small" color="color.text.subtle">
            {board.landedUnavailable
              ? 'Landed is unavailable right now: the search for Done work items failed.'
              : `Landed shows work items done in the last 14 days${board.landedTruncated ? ', from the 50 most recently updated Done items' : ''}. The other lists use the first 100 open work items in rank order.`}
          </Text>
        </Stack>
      </Stack>
    </Box>
  );
};
