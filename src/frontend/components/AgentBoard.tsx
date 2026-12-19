// The Agent work tab: work items as a state machine, by lane. Read-only: nothing here changes Jira.
import React from "react";
import {
  Box,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  Tooltip,
  xcss,
} from "@forge/react";
import {
  COLUMN_LABEL,
  COLUMNS,
  visibleColumns,
  type Card,
  type Column,
} from "../../board/domain";
import type { ProjectView } from "../../project/resolvers";

const COLUMN_APPEARANCE: Record<
  Column,
  "default" | "inprogress" | "moved" | "success" | "removed"
> = {
  ready: "default",
  dispatched: "inprogress",
  review: "moved",
  landed: "success",
  rework: "removed",
  attention: "removed",
};

const columnBox = xcss({ width: "240px", minWidth: "240px" });
const cardBox = xcss({
  borderColor: "color.border",
  borderStyle: "solid",
  borderWidth: "border.width",
  borderRadius: "border.radius",
  padding: "space.100",
  backgroundColor: "elevation.surface.raised",
});
// The board scrolls inside its own box, so the Jira page never scrolls sideways.
const frame = xcss({
  width: "100%",
  maxWidth: "100%",
  minWidth: "0",
  overflow: "hidden",
});
const scroll = xcss({ overflowX: "auto", width: "100%", maxWidth: "100%" });

const CardView = ({ c }: { c: Card }) => (
  <Box xcss={cardBox}>
    <Stack space="space.050">
      <Inline space="space.050" alignBlock="center" shouldWrap>
        <Link href={`/browse/${c.key}`}>{c.key}</Link>
        <Text size="small" color="color.text.subtle">
          {c.label}
        </Text>
      </Inline>
      <Text size="small">{c.summary}</Text>
      <Text size="small" color="color.text.subtle">
        {c.reason}
      </Text>
      {c.tags.length > 0 && (
        <Inline space="space.050" shouldWrap>
          {c.tags.map((t) =>
            t.tooltip ? (
              <Tooltip key={t.label} content={t.tooltip}>
                <Lozenge appearance={t.appearance}>{t.label}</Lozenge>
              </Tooltip>
            ) : (
              <Lozenge key={t.label} appearance={t.appearance}>
                {t.label}
              </Lozenge>
            ),
          )}
        </Inline>
      )}
      {c.tags
        .filter((t) => t.explain && t.tooltip)
        .map((t) => (
          <Text key={`why-${t.label}`} size="small" color="color.text.subtle">
            {`${t.label.replace(/\?$/, "")}: ${t.tooltip}`}
          </Text>
        ))}
    </Stack>
  </Box>
);

export const AgentBoard = ({ board }: { board: ProjectView["board"] }) => {
  const total = COLUMNS.reduce((n, c) => n + board.counts[c], 0);
  const s = board.skipped;
  // The column that needs a person, named up front: it can sit off-screen on a narrow board.
  const attention = board.lanes.flatMap((l) =>
    l.cells.attention.cards.map((c) => c.key),
  );
  const attentionMore = board.counts.attention - attention.length;
  // Empty columns take space and say nothing; the counts above still list all six.
  const columns = visibleColumns(board.counts);
  const hidden = COLUMNS.filter((c) => !columns.includes(c)).map(
    (c) => COLUMN_LABEL[c],
  );
  return (
    <Box xcss={frame}>
      <Stack space="space.200">
        <Text size="small" color="color.text.subtle">
          Read-only view. Columns come from the decision, lane rules, agent
          runs, reviews and the Jira status. Change them in Task Poker, the run
          form or the work item.
        </Text>
        <Inline space="space.150" shouldWrap>
          {COLUMNS.map((c) => (
            <Inline key={c} space="space.050" alignBlock="center">
              <Lozenge appearance={COLUMN_APPEARANCE[c]}>
                {COLUMN_LABEL[c]}
              </Lozenge>
              <Text weight="medium">{String(board.counts[c])}</Text>
            </Inline>
          ))}
        </Inline>
        {board.dispatchUnavailable && (
          <SectionMessage appearance="warning">
            <Text>
              Dispatch markers are unavailable right now, so open cards are
              shown as needing attention. Refresh to try again.
            </Text>
          </SectionMessage>
        )}
        {board.counts.attention > 0 && (
          <SectionMessage appearance="warning">
            <Text>{`Needs attention: ${attention.join(", ")}${attentionMore > 0 ? ` and ${attentionMore} more` : ""}. Each card says what a person needs to do.`}</Text>
          </SectionMessage>
        )}
        {total === 0 && (
          <Text>
            No agent or hybrid work is decided yet. Run Task Poker on a work
            item to start.
          </Text>
        )}
        {board.lanes.map((lane) => (
          <Stack key={lane.key} space="space.100">
            <Heading size="xsmall">{`${lane.name} (${lane.total})`}</Heading>
            <Box xcss={scroll}>
              <Inline space="space.100" alignBlock="start">
                {columns.map((c) => {
                  const cell = lane.cells[c];
                  return (
                    <Box key={c} xcss={columnBox}>
                      <Stack space="space.075">
                        <Text
                          size="small"
                          weight="medium"
                          color="color.text.subtle"
                        >
                          {`${COLUMN_LABEL[c]} (${cell.cards.length + cell.more})`}
                        </Text>
                        {cell.cards.map((card) => (
                          <CardView key={card.id} c={card} />
                        ))}
                        {cell.more > 0 && (
                          <Text
                            size="small"
                            color="color.text.subtle"
                          >{`+${cell.more} more`}</Text>
                        )}
                      </Stack>
                    </Box>
                  );
                })}
              </Inline>
            </Box>
          </Stack>
        ))}
        {hidden.length > 0 && (
          <Text
            size="small"
            color="color.text.subtle"
          >{`Hidden because they are empty: ${hidden.join(", ")}.`}</Text>
        )}
        {board.emptyLanes.length > 0 && (
          <Text
            size="small"
            color="color.text.subtle"
          >{`Empty lanes: ${board.emptyLanes.join(", ")}`}</Text>
        )}
        {s.human > 0 && (
          <Text
            size="small"
            color="color.text.subtle"
          >{`${s.human} work ${s.human === 1 ? "item is" : "items are"} decided for a human: see Work items.`}</Text>
        )}
        {s.voting > 0 && (
          <Text
            size="small"
            color="color.text.subtle"
          >{`${s.voting} work ${s.voting === 1 ? "item is" : "items are"} being re-decided in Task Poker.`}</Text>
        )}
        <Text size="small" color="color.text.subtle">
          {board.landedUnavailable
            ? "Landed is unavailable right now: the search for Done work items failed."
            : `Landed shows work items done in the last 14 days${board.landedTruncated ? ", from the 50 most recently updated Done items" : ""}. Other columns use the first 100 open work items in rank order.`}
        </Text>
      </Stack>
    </Box>
  );
};
