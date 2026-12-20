import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Tooltip,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { ProjectRow, ProjectView } from '../project/resolvers';
import { QUICK_WIN_MAX_GAPS, type Group } from '../rovo/format';
import { BAND_APPEARANCE, BAND_LABEL, domainList } from '../aifit/copy';
import { outcomeLine, reworkSourceText } from '../outcome/domain';
import type { LaneRecord } from '../outcome/lanes';
import { AgentBoard } from './components/AgentBoard';

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

const GROUPS: { key: Group | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'ready', label: 'Ready for an agent' },
  { key: 'quickWin', label: 'Quick wins' },
  { key: 'needsWork', label: 'Needs refinement' },
  { key: 'keepHuman', label: 'Keep human' },
  { key: 'inDelivery', label: 'In delivery' },
  { key: 'unscored', label: 'Not scored' },
];

const OPTION = { human: 'Human', agent: 'Agent', hybrid: 'Hybrid' } as const;
const TIER = { small: 'S', medium: 'M', large: 'L' } as const;

const LANE_HOLD: Record<string, string> = { unknown: 'Unknown lane', changed: 'Lane changed', blocked: 'Blocked' };

const DecisionCell = ({
  d,
  lane,
  risk,
  run,
}: {
  d: ProjectRow['decision'];
  lane: ProjectRow['laneState'];
  risk: string | null;
  run: ProjectRow['lastRun'];
}) => {
  if (!d) return <Text color="color.text.subtle">—</Text>;
  if (d.status !== 'decided') return <Lozenge appearance="inprogress">Voting</Lozenge>;
  const laneName = lane?.name ?? d.lane ?? null;
  const label =
    d.option === 'human' ? 'Human' : `${OPTION[d.option]}${laneName ? ` · ${laneName}` : ''} · ${d.modelTier ? TIER[d.modelTier] : '?'}`;
  const hold = lane && LANE_HOLD[lane.status];
  // Reasons are shown as text too: a tooltip alone can't be reached from the keyboard.
  const why = hold ? lane?.reason : risk;
  return (
    <Stack space="space.050">
      <Inline space="space.050" alignBlock="center" shouldWrap>
          <Lozenge appearance={d.option === 'human' ? 'default' : hold ? 'moved' : 'success'}>{label}</Lozenge>
        {hold && lane?.reason ? (
          <Tooltip content={lane.reason}>
            <Lozenge appearance="removed">{hold}</Lozenge>
          </Tooltip>
        ) : (
          <Text size="small" color="color.text.subtle">{`${d.consensusPct}% consensus`}</Text>
        )}
        {!hold && risk && (
          <Tooltip content={risk}>
            <Lozenge appearance="moved">Risky</Lozenge>
          </Tooltip>
        )}
        {run && (
          <Tooltip content="Last agent run, as the agent reported it (not verified).">
            <Lozenge appearance={run.appearance}>{`Run: ${run.label}`}</Lozenge>
          </Tooltip>
        )}
        {run?.review && (
          <Tooltip content={run.review.text}>
            <Lozenge appearance={run.review.appearance}>{run.review.label}</Lozenge>
          </Tooltip>
        )}
      </Inline>
      {why && (
        <Text size="small" color="color.text.subtle">
          {why}
        </Text>
      )}
    </Stack>
  );
};

const ScoreCell = ({ r }: { r: ProjectRow }) => {
  if (r.empty) {
    return (
      <Tooltip content="No description and no acceptance criteria. It is not scored, and the average leaves it out.">
        <Lozenge>No description</Lozenge>
      </Tooltip>
    );
  }
  if (r.score === null || !r.band) return <Text color="color.text.subtle">—</Text>;
  return (
    <Inline space="space.050" alignBlock="center">
      <Lozenge appearance={BAND_APPEARANCE[r.band]} isBold>
        {String(r.score)}
      </Lozenge>
      {r.stale && (
        <Tooltip content="Scored with an older rubric. Opening the work item, or Re-score outdated above, updates it.">
          <Lozenge>Outdated</Lozenge>
        </Tooltip>
      )}
      {r.bandCapped && (
        <Tooltip content={r.capDomains.length ? `Band capped by risk: touches ${domainList(r.capDomains)}, human review required` : 'Band capped by risk: human review required'}>
          <Lozenge appearance="removed">Risk</Lozenge>
        </Tooltip>
      )}
    </Inline>
  );
};

const GapsCell = ({ r }: { r: ProjectRow }) => {
  if (r.score === null) return <Text color="color.text.subtle">—</Text>;
  if (r.gapCount === 0) return <Text color="color.text.subtle">None</Text>;
  return (
    <Inline space="space.050" alignBlock="center">
      {/* Red only when the item is far from ready; one or two gaps are routine. */}
      <Badge appearance={r.gapCount > QUICK_WIN_MAX_GAPS ? 'important' : 'default'}>{r.gapCount}</Badge>
      <Text size="small" color="color.text.subtle">{`→ ${r.projectedScore}`}</Text>
    </Inline>
  );
};

const laneRowName = (r: LaneRecord) => (r.key === null ? 'No lane (decided before lanes)' : r.removed ? `${r.key} (removed)` : (r.name ?? r.key));

/** Agent and hybrid deliveries by lane, counted in the lane's current mode. */
const ByLane = ({ rows }: { rows: LaneRecord[] }) => (
  <Stack space="space.050">
    <Text size="small" color="color.text.subtle">
      Agent and hybrid work by lane
    </Text>
    {rows
      .filter((r) => r.current.delivered + r.earlierMode.delivered > 0)
      .map((r) => (
        <Inline key={r.key ?? '-'} space="space.100" alignBlock="center">
          <Lozenge>{laneRowName(r)}</Lozenge>
          <Text>
            {outcomeLine(r.current) +
              (r.earlierMode.delivered ? ` · +${r.earlierMode.delivered} before its mode changed` : '')}
          </Text>
        </Inline>
      ))}
  </Stack>
);

const Outcomes = ({ o }: { o: ProjectView['outcomes'] }) => {
  if (!o) return null;
  return (
    <Stack space="space.100">
      <Heading size="small">Delivery outcomes</Heading>
      <Text size="small" color="color.text.subtle">
        Closes the loop: what happened after the Task Poker decision. Delivered = moved to Done. Rework = reopened after Done, or changes requested in review (counted once per item).
      </Text>
      {o.delivered === 0 ? (
        <Text color="color.text.subtle">
          No decided work item has been delivered yet. Move one with a Task Poker decision to Done to start tracking.
        </Text>
      ) : (
        <Inline space="space.400" shouldWrap>
          <Stack space="space.050">
            <Text size="small" color="color.text.subtle">
              By delegation
            </Text>
            {o.byOption.map((s) => (
              <Inline key={s.option} space="space.100" alignBlock="center">
                <Lozenge appearance={s.option === 'human' ? 'default' : 'success'}>{OPTION[s.option]}</Lozenge>
                <Text>{outcomeLine(s)}</Text>
              </Inline>
            ))}
          </Stack>
          {(o.byLane ?? []).some((r) => r.current.delivered + r.earlierMode.delivered > 0) && <ByLane rows={o.byLane} />}
          {o.byBand.length > 0 && (
            <Stack space="space.050">
              <Text size="small" color="color.text.subtle">
                Agent and hybrid work by AI-Fit at start
              </Text>
              {o.byBand.map((s) => (
                <Inline key={s.band} space="space.100" alignBlock="center">
                  <Lozenge appearance={BAND_APPEARANCE[s.band]}>{BAND_LABEL[s.band]}</Lozenge>
                  <Text>{outcomeLine(s)}</Text>
                </Inline>
              ))}
            </Stack>
          )}
        </Inline>
      )}
      {o.reworked > 0 && o.reworkSources && (
        <Text size="small" color="color.text.subtle">{`${o.reworked} reworked ${reworkSourceText(o.reworkSources)}`}</Text>
      )}
      {o.truncated && (
        <Text size="small" color="color.text.subtle">
          Based on the latest 100 delivered items.
        </Text>
      )}
    </Stack>
  );
};

const head = {
  cells: [
    { key: 'item', content: 'Work item', isSortable: true },
    { key: 'score', content: 'AI-Fit', isSortable: true },
    { key: 'gaps', content: 'Gaps → projected', isSortable: true },
    { key: 'decision', content: 'Delegation', isSortable: true },
    { key: 'reviewer', content: 'Reviewer' },
    { key: 'status', content: 'Status', isSortable: true },
  ],
};

const toTableRow = (r: ProjectRow) => ({
  key: r.id,
  cells: [
    {
      // Sort by the number, so KAN-2 comes before KAN-10 (the board shows one project).
      key: Number(r.key.split('-').pop()) || 0,
      content: (
        <Stack space="space.0">
          <Link href={`/browse/${r.key}`}>{r.key}</Link>
          <Text size="small">{r.summary.length > 90 ? `${r.summary.slice(0, 90)}…` : r.summary}</Text>
        </Stack>
      ),
    },
    { key: r.score ?? -1, content: <ScoreCell r={r} /> },
    { key: r.gapCount, content: <GapsCell r={r} /> },
    { key: r.decision?.option ?? '', content: <DecisionCell d={r.decision} lane={r.laneState} risk={r.riskWarning ?? null} run={r.lastRun ?? null} /> },
    {
      key: r.decision?.reviewer ?? '',
      content:
        r.decision?.status === 'decided' && r.decision.reviewer ? (
          <Text>{r.decision.reviewer === 'agent' ? 'AI review' : 'Human review'}</Text>
        ) : (
          <Text color="color.text.subtle">—</Text>
        ),
    },
    { key: r.status, content: <Text size="small">{r.status}</Text> },
  ],
});

const App = () => {
  const [res, setRes] = useState<Envelope<ProjectView> | null>(null);
  const [filter, setFilter] = useState<Group | 'all'>('all');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setRes((await invoke('project.list')) as Envelope<ProjectView>);
    } catch {
      setRes({ ok: false, error: { code: 'INTERNAL', message: "Couldn't load work items. Retry." } });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const scoreMissing = async () => {
    setBusy(true);
    try {
      const r = (await invoke('project.scoreMissing')) as Envelope<{ queued: number }>;
      setNotice(r.ok ? `Scoring ${r.data.queued} work item(s) in the background. Refresh in a few seconds.` : r.error.message);
    } catch {
      setNotice("Couldn't start scoring. Retry.");
    } finally {
      setBusy(false);
    }
  };

  if (!res) return <Spinner label="Loading work items" />;
  if (!res.ok) {
    return (
      <SectionMessage appearance="error" title="Couldn't load work items">
        <Text>{res.error.message}</Text>
        <Button onClick={() => void load()}>Retry</Button>
      </SectionMessage>
    );
  }

  const { rows, truncated } = res.data;
  const count = (g: Group | 'all') => (g === 'all' ? rows.length : rows.filter((r) => r.group === g).length);
  const shown = filter === 'all' ? rows : rows.filter((r) => r.group === filter);
  const unscored = count('unscored');
  const stale = rows.filter((r) => r.stale).length;
  const toScore = unscored + stale;
  const scored = rows.filter((r) => r.score !== null);
  const avg = scored.length ? Math.round(scored.reduce((a, r) => a + (r.score ?? 0), 0) / scored.length) : null;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        {/* Jira already shows the page title above, so no second heading here. */}
        <Text color="color.text.subtle">
          Which open work items are ready to hand to an AI agent, what to fix first, and what the team decided in Task Poker.
        </Text>
        <Inline space="space.100">
          {toScore > 0 && (
            <Button onClick={() => void scoreMissing()} isDisabled={busy}>
              {unscored === 0 ? `Re-score ${stale} outdated` : stale === 0 ? `Score ${unscored} unscored` : `Score ${toScore} unscored or outdated`}
            </Button>
          )}
          <Button appearance="subtle" iconBefore="refresh" onClick={() => void load()} isDisabled={busy}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      <Tabs id="board-tabs">
        <TabList>
          <Tab>Work items</Tab>
          <Tab>Agent work</Tab>
        </TabList>
        <TabPanel>
          <Stack space="space.200">
              <Inline space="space.300" shouldWrap>
                <Stack space="space.0">
                  <Text size="small" color="color.text.subtle">
                    Ready for an agent
                  </Text>
                  <Heading size="large">{String(count('ready'))}</Heading>
                </Stack>
                <Stack space="space.0">
                  <Text size="small" color="color.text.subtle">
                    Quick wins
                  </Text>
                  <Heading size="large">{String(count('quickWin'))}</Heading>
                </Stack>
                <Stack space="space.0">
                  <Text size="small" color="color.text.subtle">
                    Keep human
                  </Text>
                  <Heading size="large">{String(count('keepHuman'))}</Heading>
                </Stack>
                <Stack space="space.0">
                  <Text size="small" color="color.text.subtle">
                    Average AI-Fit
                  </Text>
                  <Heading size="large">{avg === null ? '—' : String(avg)}</Heading>
                </Stack>
              </Inline>

              <Outcomes o={res.data.outcomes} />

              {notice && (
                <SectionMessage appearance="information">
                  <Text>{notice}</Text>
                </SectionMessage>
              )}

              <Box xcss={xcss({ overflowX: 'auto' })}>
                <ButtonGroup label="Filter by group">
                  {GROUPS.map((g) => (
                    <Button key={g.key} isSelected={filter === g.key} onClick={() => setFilter(g.key)}>
                      {`${g.label} (${count(g.key)})`}
                    </Button>
                  ))}
                </ButtonGroup>
              </Box>

              <DynamicTable
                head={head}
                rows={shown.map(toTableRow)}
                rowsPerPage={20}
                isLoading={busy}
                emptyView={<Text>{filter === 'all' ? 'No open work items in this project.' : 'No work items in this group.'}</Text>}
              />
              {truncated && (
                <Text size="small" color="color.text.subtle">
                  Showing the first 100 open work items in rank order.
                </Text>
              )}
              <Stack space="space.050">
                <Text size="small" color="color.text.subtle">
                  {`AI-Fit bands: ${BAND_LABEL.agent} ≥ ${res.data.thresholds.agent} · ${BAND_LABEL.hybrid} ${res.data.thresholds.hybrid}–${res.data.thresholds.agent - 1} · ${BAND_LABEL.human} < ${res.data.thresholds.hybrid}. Risk = band capped by risk (payments, auth, personal data…): human review required.`}
                </Text>
                <Text size="small" color="color.text.subtle">
                  {`Groups: Ready for an agent = decided for an agent and not handed off yet, or ${BAND_LABEL.agent} · Quick wins = ${BAND_LABEL.hybrid}, ${QUICK_WIN_MAX_GAPS} gaps or fewer from ${BAND_LABEL.agent} · Needs refinement = other ${BAND_LABEL.hybrid}, ${BAND_LABEL.human}, or a lane that can't take it · Keep human = decided for a human, or Risk · In delivery = handed off: follow it on Agent work.`}
                </Text>
                <Text size="small" color="color.text.subtle">
                  Search in JQL with nextAiFitScore, nextAiFitBand, nextTpDecision, nextTpLane, nextTpReviewer, nextAdlDelivered, nextAdlRework and nextAdlRunStatus.
                </Text>
              </Stack>
          </Stack>
        </TabPanel>
        <TabPanel>
          <AgentBoard board={res.data.board} byLane={res.data.outcomes?.byLane ?? null} />
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
