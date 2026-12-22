// The Work items tab: triage before hand-off. What to fix, what the team decided, and the one next step.
// The rows arrive sorted by the server (closest to a decision first); handed-off work lives on Agent work.
import React, { useState } from 'react';
import { Box, Button, DynamicTable, Heading, Inline, Link, Lozenge, Pressable, Stack, Text, Tooltip, xcss } from '@forge/react';
import type { ProjectRow, ProjectView } from '../../project/resolvers';
import { QUICK_WIN_MAX_GAPS, type Group } from '../../rovo/format';
import { BAND_APPEARANCE, BAND_LABEL, domainList } from '../../aifit/copy';
import { outcomeLine, reworkSourceText } from '../../outcome/domain';
import { TableScroll, tileBase } from './layout';

type Filter = Exclude<Group, 'inDelivery'> | 'all';

/** Left to right: from "not scored" to "ready", then the work the team keeps for a person. */
const FUNNEL: { key: Exclude<Filter, 'all'>; label: string; hint: string }[] = [
  { key: 'unscored', label: 'Not scored', hint: 'No AI-Fit score yet' },
  { key: 'needsWork', label: 'Needs refinement', hint: 'Gaps or a blocker' },
  { key: 'quickWin', label: 'Quick wins', hint: `≤ ${QUICK_WIN_MAX_GAPS} gaps from ready` },
  { key: 'ready', label: 'Ready for an agent', hint: 'Decide or hand off' },
  { key: 'keepHuman', label: 'Human-led', hint: 'Decided human or capped by risk' },
];

const EMPTY: Record<Filter, string> = {
  all: 'No open work items to triage. Handed-off work is on Agent work.',
  unscored: 'Every listed work item has an AI-Fit score.',
  needsWork: 'Nothing needs refinement.',
  quickWin: 'No quick wins right now.',
  ready: 'Nothing is ready for an agent yet. Quick wins are the closest.',
  keepHuman: 'Nothing is kept for a person.',
};

const tile = xcss({
  ...tileBase,
  backgroundColor: 'color.background.neutral',
  borderStyle: 'solid',
  borderWidth: 'border.width.selected',
  borderColor: 'color.border.disabled',
  ':hover': { backgroundColor: 'color.background.neutral.hovered' },
});
const tileSelected = xcss({
  ...tileBase,
  backgroundColor: 'color.background.selected',
  borderStyle: 'solid',
  borderWidth: 'border.width.selected',
  borderColor: 'color.border.selected',
  ':hover': { backgroundColor: 'color.background.selected.hovered' },
});

/**
 * The table renders about 15px wider than the board whatever the column widths (seen live; the cause is inside
 * UI Kit's table), so the last column's right edge is cut off. Its content keeps clear of that strip.
 */
const lastColumn = xcss({ paddingInlineEnd: 'space.200' });

/** Room for a label on two lines, so the counts line up when one label wraps and another doesn't. */
const tileLabel = xcss({ minHeight: '32px' });
/** A Pressable is a button, which centres its content vertically; filled, the counts line up across a row. */
const tileFill = xcss({ height: '100%' });

const OPTION = { human: 'Human', agent: 'Agent', hybrid: 'Hybrid' } as const;
const TIER = { small: 'S', medium: 'M', large: 'L' } as const;
const LANE_HOLD: Record<string, string> = { unknown: 'Unknown lane', changed: 'Lane changed', blocked: 'Blocked' };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const ScoreCell = ({ r }: { r: ProjectRow }) => {
  if (r.empty) {
    return (
      <Tooltip content="No description and no acceptance criteria. It is not scored, and the average leaves it out.">
        {/* Text, not a lozenge: a lozenge never wraps and made the narrow AI-Fit column wider than its share. */}
        <Text as="span" size="small" color="color.text.subtle">
          No description
        </Text>
      </Tooltip>
    );
  }
  if (r.score === null || !r.band) return <Text color="color.text.subtle">—</Text>;
  return (
    <Inline space="space.050" alignBlock="center" shouldWrap>
      <Tooltip content={BAND_LABEL[r.band]}>
        <Lozenge appearance={BAND_APPEARANCE[r.band]} isBold>
          {String(r.score)}
        </Lozenge>
      </Tooltip>
      {r.stale && (
        <Tooltip content="Scored with an older rubric. Opening the work item, or Re-score outdated above, updates it.">
          <Lozenge>Outdated</Lozenge>
        </Tooltip>
      )}
      {r.bandCapped && (
        <Tooltip content={r.capDomains.length ? `Capped by risk: touches ${domainList(r.capDomains)}, a person reviews it` : 'Capped by risk: a person reviews it'}>
          <Lozenge appearance="removed">Capped by risk</Lozenge>
        </Tooltip>
      )}
    </Inline>
  );
};

/** The gap worth the most points, then how many more and where the score lands after all of them. */
const FixCell = ({ r }: { r: ProjectRow }) => {
  // Gaps only matter for delegation: work kept for a person has nothing to fix here.
  if (r.score === null || r.group === 'keepHuman') return <Text as="span" color="color.text.subtle">—</Text>;
  if (!r.topGap) return <Text as="span" color="color.text.subtle">Nothing to fix</Text>;
  // Only "+3 more" and the score with "after" stay together: longer unbreakable runs widen the column and
  // push the table past the board's edge.
  const after = `${r.projectedScore}\u00a0after ${r.topGap.more ? 'all fixes' : 'the fix'}`;
  const rest = r.topGap.more ? `+${r.topGap.more}\u00a0more · ` : '';
  return (
    <Stack space="space.025">
      <Text as="span">{r.topGap.title}</Text>
      <Text as="span" size="small" color="color.text.subtle">{`${rest}${after}`}</Text>
    </Stack>
  );
};

/** One decision label and at most one warning; the reason sits under the next step. */
const DecisionCell = ({ r }: { r: ProjectRow }) => {
  const d = r.decision;
  if (!d) return <Text as="span" color="color.text.subtle">—</Text>;
  if (d.status !== 'decided') return <Lozenge appearance="inprogress">Voting</Lozenge>;
  const hold = r.laneState ? LANE_HOLD[r.laneState.status] : undefined;
  // The lozenge holds the option only, so it never truncates; the lane, model and reviewer go under it as text.
  const lane = r.laneState?.name ?? d.lane ?? null;
  const details =
    d.option === 'human'
      ? []
      : [lane, d.modelTier ? `Model ${TIER[d.modelTier]}` : null, d.reviewer ? (d.reviewer === 'agent' ? 'AI review' : 'Human review') : null].filter(
          (x): x is string => !!x,
        );
  return (
    <Box xcss={lastColumn}>
      <Stack space="space.050">
        <Inline space="space.050" alignBlock="center" shouldWrap>
          <Tooltip content={`${d.consensusPct}% consensus in Task Poker`}>
            <Lozenge appearance={d.option === 'human' ? 'default' : hold ? 'moved' : 'success'}>{OPTION[d.option]}</Lozenge>
          </Tooltip>
          {hold ? <Lozenge appearance="removed">{hold}</Lozenge> : r.riskWarning ? <Lozenge appearance="moved">Risky</Lozenge> : null}
        </Inline>
        {details.length > 0 && (
          <Text as="span" size="small" color="color.text.subtle">
            {details.join(' · ')}
          </Text>
        )}
      </Stack>
    </Box>
  );
};

/** The next step, and why when a lane or a risk shapes it (as text: a tooltip can't be reached from the keyboard). */
const NextCell = ({ r }: { r: ProjectRow }) => {
  const hold = r.laneState && LANE_HOLD[r.laneState.status] ? r.laneState.reason : null;
  const why = hold ?? r.riskWarning;
  return (
    <Stack space="space.050">
      <Text as="span">{r.next}</Text>
      {why && (
        <Text as="span" size="small" color="color.text.subtle">
          {why}
        </Text>
      )}
    </Stack>
  );
};

const HEAD = {
  cells: [
    // Next step right after the work item: on a narrow screen it stays in view without scrolling.
    { key: 'item', content: 'Work item', isSortable: true, width: 28 },
    { key: 'next', content: 'Next step', width: 20 },
    { key: 'score', content: 'AI-Fit', isSortable: true, width: 10 },
    { key: 'fix', content: 'What to fix', isSortable: true, width: 24 },
    { key: 'decision', content: 'Decision', width: 18 },
  ],
};

const toTableRow = (r: ProjectRow) => ({
  key: r.id,
  cells: [
    {
      // Sort by the number, so KAN-2 comes before KAN-10 (the board shows one project).
      key: Number(r.key.split('-').pop()) || 0,
      content: (
        <Stack space="space.025">
          <Link href={`/browse/${r.key}`}>{r.key}</Link>
          <Text as="span">{r.summary.length > 90 ? `${r.summary.slice(0, 90)}…` : r.summary}</Text>
        </Stack>
      ),
    },
    { key: r.next, content: <NextCell r={r} /> },
    { key: r.score ?? -1, content: <ScoreCell r={r} /> },
    { key: r.projectedScore ?? -1, content: <FixCell r={r} /> },
    { key: r.decision?.option ?? '', content: <DecisionCell r={r} /> },
  ],
});

/** Collapsed by default: the heading, a one-line summary, and Show/Hide. */
const Section = ({ title, summary, children }: { title: string; summary?: string; children: React.ReactNode }) => {
  const [open, setOpen] = useState(false);
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Heading size="small">{title}</Heading>
        <Button appearance="subtle" onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </Button>
      </Inline>
      {!open && summary && (
        <Text size="small" color="color.text.subtle">
          {summary}
        </Text>
      )}
      {open && children}
    </Stack>
  );
};

const Outcomes = ({ o }: { o: NonNullable<ProjectView['outcomes']> }) => (
  <Stack space="space.100">
    <Text size="small" color="color.text.subtle">
      What happened after the Task Poker decision. Delivered = moved to Done. Rework = reopened after Done, or changes requested in review (counted once per item). Lanes are on Agent work.
    </Text>
    <Inline space="space.400" shouldWrap>
      <Stack space="space.050">
        <Text size="small" color="color.text.subtle">
          By delegation
        </Text>
        {o.byOption.map((s) => (
          <Inline key={s.option} space="space.100" alignBlock="center">
            <Lozenge appearance={s.option === 'human' ? 'default' : 'success'}>{OPTION[s.option]}</Lozenge>
            <Text as="span">{outcomeLine(s)}</Text>
          </Inline>
        ))}
      </Stack>
      {o.byBand.length > 0 && (
        <Stack space="space.050">
          <Text size="small" color="color.text.subtle">
            Agent and hybrid work by AI-Fit at start
          </Text>
          {o.byBand.map((s) => (
            <Inline key={s.band} space="space.100" alignBlock="center">
              <Lozenge appearance={BAND_APPEARANCE[s.band]}>{BAND_LABEL[s.band]}</Lozenge>
              <Text as="span">{outcomeLine(s)}</Text>
            </Inline>
          ))}
        </Stack>
      )}
    </Inline>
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

/** Does the AI-Fit band predict rework? One line, for the collapsed section. */
const outcomeSummary = (o: NonNullable<ProjectView['outcomes']>) =>
  o.byBand.length ? o.byBand.map((s) => `${BAND_LABEL[s.band]}: ${outcomeLine(s)}`).join(' · ') : `${plural(o.delivered, 'item', 'items')} delivered`;

export const WorkItems = ({ view, busy, onOpenAgentWork }: { view: ProjectView; busy: boolean; onOpenAgentWork: () => void }) => {
  const [filter, setFilter] = useState<Filter>('all');
  // Handed-off work is followed on Agent work; this tab is triage before the hand-off.
  const open = view.rows.filter((r) => r.group !== 'inDelivery');
  const inDelivery = view.rows.length - open.length;
  const count = (g: Filter) => (g === 'all' ? open.length : open.filter((r) => r.group === g).length);
  const shown = filter === 'all' ? open : open.filter((r) => r.group === filter);
  const o = view.outcomes;
  const t = view.thresholds;

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="stretch" shouldWrap>
        {FUNNEL.map((g) => (
          <Pressable key={g.key} xcss={filter === g.key ? tileSelected : tile} onClick={() => setFilter(filter === g.key ? 'all' : g.key)}>
            <Box xcss={tileFill}>
            <Stack space="space.050" alignInline="start">
              <Box xcss={tileLabel}>
                <Text as="span" size="small" color={filter === g.key ? 'color.text.selected' : 'color.text.subtle'}>
                  {g.label}
                </Text>
              </Box>
              <Heading size="medium">{String(count(g.key))}</Heading>
              <Text as="span" size="small" color="color.text.subtle">
                {g.hint}
              </Text>
            </Stack>
            </Box>
          </Pressable>
        ))}
      </Inline>

      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text as="span" size="small" color="color.text.subtle">
          {filter === 'all'
            ? `Showing all ${plural(open.length, 'work item', 'work items')} to triage, closest to a decision first.`
            : `Showing ${FUNNEL.find((g) => g.key === filter)?.label ?? ''} (${count(filter)}).`}
        </Text>
        {filter !== 'all' && (
          <Button appearance="subtle" onClick={() => setFilter('all')}>
            Show all
          </Button>
        )}
        {inDelivery > 0 && (
          <Button appearance="subtle" iconAfter="arrow-right" onClick={onOpenAgentWork}>
            {`${inDelivery} in delivery: follow on Agent work`}
          </Button>
        )}
      </Inline>

      <TableScroll>
        <DynamicTable head={HEAD} rows={shown.map(toTableRow)} rowsPerPage={25} isLoading={busy} emptyView={<Text>{EMPTY[filter]}</Text>} />
      </TableScroll>

      {(view.truncated || view.skippedTypes.length > 0) && (
        <Stack space="space.050">
          {view.skippedTypes.length > 0 && (
            <Text size="small" color="color.text.subtle">
              {`Not listed: ${view.skippedTypes.map((s) => `${s.count} ${s.type}`).join(', ')}. AI-Fit doesn't score ${view.skippedTypes.length === 1 ? 'this work type' : 'these work types'}; a Jira admin can enable it in Agent Delivery Loop settings (Next).`}
            </Text>
          )}
          {view.truncated && (
            <Text size="small" color="color.text.subtle">
              Showing the first 100 open work items in rank order.
            </Text>
          )}
        </Stack>
      )}

      {o && (
        <Section title="How past delegations went" summary={o.delivered === 0 ? 'Nothing delivered yet.' : outcomeSummary(o)}>
          {o.delivered === 0 ? (
            <Text color="color.text.subtle">No decided work item has been delivered yet. Move one with a Task Poker decision to Done to start tracking.</Text>
          ) : (
            <Outcomes o={o} />
          )}
        </Section>
      )}

      <Section title="How groups and bands work">
        <Stack space="space.050">
          <Text size="small" color="color.text.subtle">
            {`AI-Fit bands: ${BAND_LABEL.agent} ≥ ${t.agent} · ${BAND_LABEL.hybrid} ${t.hybrid}–${t.agent - 1} · ${BAND_LABEL.human} < ${t.hybrid}. Risk = band capped by risk (payments, auth, personal data…): human review required.`}
          </Text>
          <Text size="small" color="color.text.subtle">
            {`Groups: Ready for an agent = decided for an agent and not handed off yet, or ${BAND_LABEL.agent} · Quick wins = ${BAND_LABEL.hybrid}, ${QUICK_WIN_MAX_GAPS} gaps or fewer from ${BAND_LABEL.agent} · Needs refinement = other ${BAND_LABEL.hybrid}, ${BAND_LABEL.human}, a blocker, or a lane that can't take it · Human-led = decided for a human, or capped by risk (a person leads or reviews). Handed-off work moves to Agent work.`}
          </Text>
          <Text size="small" color="color.text.subtle">
            Search in JQL with nextAiFitScore, nextAiFitBand, nextTpDecision, nextTpLane, nextTpReviewer, nextAdlDelivered, nextAdlRework and nextAdlRunStatus.
          </Text>
        </Stack>
      </Section>
    </Stack>
  );
};
